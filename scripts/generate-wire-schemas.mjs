import prettier from 'prettier';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';

const root = process.cwd();
const configName = resolve(root, 'tsconfig.json');
const config = ts.readConfigFile(configName, ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
const controllers = readdirSync(resolve(root, 'apps/api/src'), { recursive: true })
  .filter((name) => name.endsWith('.controller.ts'))
  .map((name) => name.replaceAll('\\', '/'))
  .sort()
  .map((name) => resolve(root, 'apps/api/src', name));
const program = ts.createProgram(controllers, parsed.options);
const checker = program.getTypeChecker();
const components = {};
const operations = {};
const refs = new Map();

function decorators(node) {
  return ts.getDecorators(node) ?? [];
}

function decorator(node, name) {
  return decorators(node)
    .map((dec) => dec.expression)
    .find((expr) => ts.isCallExpression(expr) && expr.expression.getText() === name);
}

function literals(type) {
  return type.isStringLiteral()
    ? { type: 'string', enum: [type.value] }
    : type.isNumberLiteral()
      ? { type: 'number', enum: [type.value] }
      : type.flags & ts.TypeFlags.BooleanLiteral
        ? { type: 'boolean', enum: [checker.typeToString(type) === 'true'] }
        : null;
}

const missing = ts.TypeFlags.Undefined | ts.TypeFlags.Void | ts.TypeFlags.Never;
function schema(type, node) {
  if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return {};
  if (type.flags & ts.TypeFlags.Null) return { type: 'object', enum: [null], nullable: true };
  if (type.flags & missing) return {};
  const literal = literals(type);
  if (literal) return literal;
  if (type.flags & (ts.TypeFlags.String | ts.TypeFlags.TemplateLiteral)) return { type: 'string' };
  if (type.flags & ts.TypeFlags.Number) return { type: 'number' };
  if (type.flags & ts.TypeFlags.Boolean) return { type: 'boolean' };
  if (type.flags & ts.TypeFlags.BigInt) return { type: 'string', pattern: '^-?[0-9]+$' };
  if (type.flags & ts.TypeFlags.TypeParameter) {
    const constraint = checker.getBaseConstraintOfType(type);
    return constraint && constraint !== type ? schema(constraint, node) : {};
  }
  if (type.isUnion()) {
    const nullable = type.types.some((member) => member.flags & ts.TypeFlags.Null);
    const variants = type.types.filter((member) => !(member.flags & (missing | ts.TypeFlags.Null)));
    const values = variants.map(literals);
    let result;
    if (variants.length && values.every((value) => value && value.type === values[0].type)) {
      result = { type: values[0].type, enum: values.map((value) => value.enum[0]) };
      if (result.type === 'boolean' && result.enum.length === 2) delete result.enum;
    } else {
      const unique = [
        ...new Map(
          variants.map((member) => {
            const item = schema(member, node);
            return [JSON.stringify(item), item];
          }),
        ).values(),
      ];
      result = unique.length === 1 ? unique[0] : unique.length ? { anyOf: unique } : {};
    }
    if (!nullable) return result;
    if (result.type && !result.enum) return { ...result, nullable: true };
    return { anyOf: [result, { type: 'object', enum: [null], nullable: true }] };
  }
  const name = type.getSymbol()?.name;
  if (name === 'Date') return { type: 'string', format: 'date-time' };
  if (name === 'Decimal') return { type: 'string', pattern: '^-?[0-9]+(?:\\.[0-9]+)?$' };
  if (type.aliasSymbol?.name === 'JsonValue' || name === 'InputJsonValue') return {};
  if (checker.isArrayType(type) || checker.isTupleType(type)) {
    const args = checker.getTypeArguments(type);
    if (checker.isTupleType(type)) {
      return {
        type: 'array',
        items: args.length ? { anyOf: args.map((item) => schema(item, node)) } : {},
        minItems: args.length,
        maxItems: args.length,
      };
    }
    return { type: 'array', items: args[0] ? schema(args[0], node) : {} };
  }
  if (type.flags & ts.TypeFlags.Object || type.isIntersection()) {
    if (type.getCallSignatures().length) return {};
    const ref = refs.get(type);
    if (ref) return { $ref: `#/components/schemas/${ref}` };
    const id = `Wire${refs.size + 1}`;
    refs.set(type, id);
    const properties = {};
    const required = [];
    for (const prop of type.getProperties()) {
      if (prop.name.startsWith('__@')) continue;
      const member =
        checker.getTypeOfPropertyOfType(type, prop.name) ??
        checker.getTypeOfSymbolAtLocation(prop, node);
      if (member.getCallSignatures().length) continue;
      properties[prop.name] = schema(member, node);
      const declaration = prop.valueDeclaration;
      if (
        !(prop.flags & ts.SymbolFlags.Optional) &&
        !(
          member.isUnion() && member.types.some((variant) => variant.flags & ts.TypeFlags.Undefined)
        ) &&
        !(
          declaration &&
          ts.isPropertyDeclaration(declaration) &&
          (decorator(declaration, 'IsOptional') || declaration.initializer)
        )
      )
        required.push(prop.name);
    }
    const index =
      checker.getIndexTypeOfType(type, ts.IndexKind.String) ??
      checker.getIndexTypeOfType(type, ts.IndexKind.Number);
    components[id] = {
      type: 'object',
      ...(Object.keys(properties).length ? { properties } : {}),
      ...(required.length ? { required } : {}),
      additionalProperties: index ? schema(index, node) : false,
    };
    return { $ref: `#/components/schemas/${id}` };
  }
  return {};
}

function fieldParameters(node, kind, type, required) {
  const raw = decorator(node, kind);
  if (!raw) return [];
  const argument = raw.arguments[0];
  if (argument && ts.isStringLiteral(argument)) {
    const item = schema(type, node);
    if (raw.arguments.some((arg) => arg.getText() === 'ParseUUIDPipe')) item.format = 'uuid';
    if (raw.arguments.some((arg) => arg.getText() === 'ParseIntPipe')) item.type = 'integer';
    return [
      {
        name: argument.text,
        in: kind.toLowerCase().replace('param', 'path'),
        required:
          required &&
          !raw.arguments.some((arg) => arg.getText().startsWith('new DefaultValuePipe')),
        schema: item,
      },
    ];
  }
  return type.getProperties().map((prop) => {
    const decl = prop.valueDeclaration ?? prop.declarations?.[0];
    const member =
      checker.getTypeOfPropertyOfType(type, prop.name) ??
      checker.getTypeOfSymbolAtLocation(prop, node);
    const item = schema(member, node);
    if (decl && decorator(decl, 'IsUUID')) item.format = 'uuid';
    if (decl && decorator(decl, 'IsInt')) item.type = 'integer';
    return {
      name: prop.name,
      in: kind.toLowerCase().replace('param', 'path'),
      required:
        required &&
        !(prop.flags & ts.SymbolFlags.Optional) &&
        !(decl && (decorator(decl, 'IsOptional') || decl.initializer)),
      schema: item,
    };
  });
}

for (const filename of controllers) {
  const source = program.getSourceFile(filename);
  source.forEachChild((classNode) => {
    if (!ts.isClassDeclaration(classNode) || !classNode.name || !decorator(classNode, 'Controller'))
      return;
    for (const method of classNode.members) {
      if (
        !ts.isMethodDeclaration(method) ||
        !['Get', 'Post', 'Put', 'Patch', 'Delete', 'Head', 'Options'].some((verb) =>
          decorator(method, verb),
        )
      )
        continue;
      const sig = checker.getSignatureFromDeclaration(method);
      const type = checker.getAwaitedType(checker.getReturnTypeOfSignature(sig));
      const body = method.parameters.find((param) => decorator(param, 'Body'));
      operations[`${classNode.name.text}_${method.name.getText()}`] = {
        ...(type && !(type.flags & missing) ? { response: schema(type, method) } : {}),
        ...(body ? { body: schema(checker.getTypeAtLocation(body), body) } : {}),
        parameters: method.parameters.flatMap((param) => [
          ...fieldParameters(param, 'Query', checker.getTypeAtLocation(param), true),
          ...fieldParameters(param, 'Param', checker.getTypeAtLocation(param), true),
        ]),
        public: Boolean(decorator(method, 'Public') || decorator(classNode, 'Public')),
      };
    }
  });
}

const filename = resolve(root, 'apps/api/src/openapi/wire-schemas.generated.json');
const output = await prettier.format(JSON.stringify({ operations, components }), {
  ...(await prettier.resolveConfig(filename)),
  filepath: filename,
});
if (process.argv.includes('--check')) {
  if (readFileSync(filename, 'utf8').replaceAll('\r\n', '\n') !== output) {
    process.stderr.write('OpenAPI wire schemas drifted. Run pnpm openapi:generate.\n');
    process.exitCode = 1;
  }
} else writeFileSync(filename, output);
