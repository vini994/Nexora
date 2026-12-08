import prettier from 'prettier';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const requireApi = createRequire(resolve('apps/api/package.json'));
process.env.NODE_ENV = 'test';
process.env.STORAGE_DRIVER = 'memory';
process.env.SWAGGER_ENABLED = 'false';
delete process.env.KAFKA_BROKERS;
const { NestFactory } = requireApi('@nestjs/core');
const { AppModule } = requireApi('./dist/app.module.js');
const { configureApiApp } = requireApi('./dist/app.setup.js');
const { createPublicOpenApi } = requireApi('./dist/openapi/public-openapi.js');
const { APP_ENV_TOKEN } = requireApi('@nexora/config');

const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
let spec;
try {
  configureApiApp(app, app.get(APP_ENV_TOKEN));
  spec = createPublicOpenApi(app);
} finally {
  await app.close();
}

function schemaType(schema = {}) {
  if (schema.$ref) return `Schemas[${JSON.stringify(schema.$ref.split('/').at(-1))}]`;
  let value;
  if (schema.enum) value = schema.enum.map((item) => JSON.stringify(item)).join(' | ') || 'never';
  else if (schema.anyOf || schema.oneOf)
    value = (schema.anyOf ?? schema.oneOf).map(schemaType).join(' | ');
  else if (schema.allOf) value = schema.allOf.map((item) => `(${schemaType(item)})`).join(' & ');
  else if (schema.type === 'array') value = `Array<${schemaType(schema.items)}>`;
  else if (schema.type === 'string') value = 'string';
  else if (schema.type === 'integer' || schema.type === 'number') value = 'number';
  else if (schema.type === 'boolean') value = 'boolean';
  else if (schema.type === 'null') value = 'null';
  else if (schema.type === 'object' || schema.properties) {
    const required = new Set(schema.required ?? []);
    const fields = Object.entries(schema.properties ?? {}).map(
      ([key, prop]) =>
        `${JSON.stringify(key)}${required.has(key) ? '' : '?'}: ${schemaType(prop)};`,
    );
    if (schema.additionalProperties === true) fields.push('[key: string]: unknown;');
    else if (schema.additionalProperties)
      fields.push(`[key: string]: ${schemaType(schema.additionalProperties)};`);
    value = fields.length ? `{ ${fields.join(' ')} }` : 'Record<string, never>';
  } else value = 'unknown';
  return schema.nullable && value !== 'null' ? `${value} | null` : value;
}

const schemaList = [];
for (const [name, schema] of Object.entries(spec.components.schemas).sort(([a], [b]) =>
  a.localeCompare(b),
)) {
  schemaList.push(`  ${JSON.stringify(name)}: ${schemaType(schema)};`);
}

const operations = [];
const routeData = {};
const methods = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];
for (const [path, item] of Object.entries(spec.paths).sort(([a], [b]) => a.localeCompare(b))) {
  for (const method of methods) {
    const operation = item[method];
    if (!operation) continue;
    const id = operation.operationId;
    if (!id) throw new Error(`Operation ID missing for ${method} ${path}`);
    const response = Object.entries(operation.responses).find(([status]) => status.startsWith('2'));
    if (!response) throw new Error(`Missing success contract for ${id}`);
    const body = operation.requestBody?.content?.['application/json']?.schema;
    const result = response[1].content?.['application/json']?.schema;
    if (response[0] !== '204' && !result) throw new Error(`Missing response schema for ${id}`);
    if (routeData[id] && routeData[id].path.startsWith('/v1/')) continue;
    const existing = operations.findIndex((entry) => entry.id === id);
    if (existing !== -1) operations.splice(existing, 1);
    const fields = [];
    for (const group of ['path', 'query', 'header']) {
      const params = (operation.parameters ?? []).filter((param) => param.in === group);
      if (!params.length) continue;
      const name = group === 'header' ? 'headers' : group;
      if (id === 'AuthController_refresh' && group === 'header') continue; // The browser adds Origin.
      const conditional = params.every((param) => !param.required);
      fields.push(
        `${name}${conditional ? '?' : ''}: { ${params
          .map(
            (param) =>
              `${JSON.stringify(param.name)}${param.required ? '' : '?'}: ${schemaType(param.schema)};`,
          )
          .join(' ')} };`,
      );
    }
    if (body) fields.push(`body${operation.requestBody.required ? '' : '?'}: ${schemaType(body)};`);
    operations.push({
      id,
      type: `  ${JSON.stringify(id)}: { input: ${fields.length ? `{ ${fields.join(' ')} }` : 'Record<string, never>'}; output: ${result ? schemaType(result) : 'void'} };`,
    });
    routeData[id] = {
      path,
      method: method.toUpperCase(),
      auth: operation.security?.some((entry) => Object.hasOwn(entry, 'bearer'))
        ? 'bearer'
        : 'public',
      cookie: [
        'AuthController_login',
        'AuthController_register',
        'AuthController_refresh',
      ].includes(id),
    };
  }
}

const raw = [
  '// Generated from the server OpenAPI document by pnpm openapi:generate.',
  'export interface Schemas {',
  ...schemaList,
  '}',
  'export interface Operations {',
  ...operations.map((entry) => entry.type),
  '}',
  `export const routes = ${JSON.stringify(routeData, null, 2)} as const;`,
  '',
].join('\n');

const filename = resolve('packages/api-client/src/operations.generated.ts');
const output = await prettier.format(raw, {
  ...(await prettier.resolveConfig(filename)),
  filepath: filename,
});
if (process.argv.includes('--check')) {
  if (readFileSync(filename, 'utf8').replaceAll('\r\n', '\n') !== output) {
    process.stderr.write('Browser client drifted. Run pnpm openapi:generate.\n');
    process.exitCode = 1;
  }
} else writeFileSync(filename, output);
