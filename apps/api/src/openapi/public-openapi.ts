import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import type {
  ParameterObject,
  SchemaObject,
  ReferenceObject,
} from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import {
  EditProjectPlanSchema,
  PlanVersionRequestSchema,
  SubmitProductBriefSchema,
} from '@nexora/contracts';
import { z } from 'zod';
import generated from './wire-schemas.generated.json';

type Schema = SchemaObject | ReferenceObject;
interface OperationWire {
  response?: Schema;
  body?: Schema;
  parameters: ParameterObject[];
  public: boolean;
}

const planningBodies = new Map<string, z.ZodType>([
  ['PlanningController_submit', SubmitProductBriefSchema],
  ['PlanningController_edit', EditProjectPlanSchema],
  ['PlanningController_regenerate', PlanVersionRequestSchema],
  ['PlanningController_approve', PlanVersionRequestSchema],
  ['PlanningController_apply', PlanVersionRequestSchema],
]);

const error: SchemaObject = {
  type: 'object',
  required: ['error', 'meta'],
  properties: {
    error: {
      type: 'object',
      required: ['code', 'message'],
      properties: {
        code: { type: 'string' },
        message: { type: 'string' },
        details: {},
        validation: {
          type: 'array',
          items: {
            type: 'object',
            required: ['field', 'constraints'],
            properties: {
              field: { type: 'string' },
              constraints: { type: 'array', items: { type: 'string' } },
            },
          },
        },
      },
    },
    meta: {
      type: 'object',
      required: ['requestId', 'timestamp', 'path', 'statusCode'],
      properties: {
        requestId: { type: 'string' },
        timestamp: { type: 'string', format: 'date-time' },
        path: { type: 'string' },
        statusCode: { type: 'integer' },
      },
    },
  },
};

export function createPublicOpenApi(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Nexora API')
    .setDescription(
      'Tenant and project authorization applies to protected routes. Dates are ISO-8601 UTC unless otherwise specified.',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .addCookieAuth(
      'nexora_refresh',
      {
        type: 'apiKey',
        description:
          'Uses __Secure-nexora_refresh in staging and production with an allowlisted Origin.',
      },
      'browserRefresh',
    )
    .build();
  const document = SwaggerModule.createDocument(app, config, {
    operationIdFactory: (controller, method) => `${controller}_${method}`,
  });
  document.components ??= {};
  document.components.schemas = {
    ...document.components.schemas,
    ...(generated.components as Record<string, SchemaObject>),
    ApiErrorResponse: error,
  };
  const manifest = generated.operations as Record<string, OperationWire>;
  for (const [route, methods] of Object.entries(document.paths)) {
    for (const operation of [
      methods.get,
      methods.post,
      methods.put,
      methods.patch,
      methods.delete,
      methods.head,
      methods.options,
    ]) {
      if (!operation) continue;
      const currentId = operation.operationId ?? '';
      const normalized = currentId.replace(/\[\d+\]$/, '');
      const wire = manifest[normalized];
      if (currentId !== normalized)
        operation.operationId = route.startsWith('/v1') ? normalized : `${normalized}_unversioned`;
      if (!wire)
        throw new Error(
          `No OpenAPI wire contract for ${operation.operationId ?? 'unknown operation'}`,
        );
      operation.security = wire.public ? [] : [{ bearer: [] }];
      if (operation.operationId === 'AuthController_refresh') {
        operation.security = [{ browserRefresh: [] }];
        operation.parameters ??= [];
        operation.parameters.push({
          name: 'Origin',
          in: 'header',
          required: true,
          schema: { type: 'string' },
        });
      }
      for (const inferred of wire.parameters) {
        operation.parameters ??= [];
        const existing = operation.parameters.find(
          (param) => 'name' in param && param.name === inferred.name && param.in === inferred.in,
        );
        if (!existing) operation.parameters.push(inferred);
        else if ('schema' in existing && inferred.schema) {
          const provided = existing.schema ?? {};
          const placeholder =
            ('$ref' in provided && provided.$ref.endsWith('/Object')) ||
            ('allOf' in provided &&
              provided.allOf?.some((part) => '$ref' in part && part.$ref.endsWith('/Object')));
          if (placeholder) existing.schema = inferred.schema;
          else existing.schema = { ...inferred.schema, ...provided };
          existing.required = inferred.required;
        }
      }
      operation.parameters = operation.parameters?.filter(
        (value, index, all) =>
          !('name' in value) ||
          all.findIndex(
            (item) =>
              'name' in item &&
              item.in === value.in &&
              item.name.toLowerCase() === value.name.toLowerCase(),
          ) === index,
      );
      if (wire.body) {
        const existing =
          operation.requestBody && !('$ref' in operation.requestBody)
            ? operation.requestBody.content['application/json']?.schema
            : undefined;
        const inferred =
          '$ref' in wire.body
            ? document.components.schemas?.[wire.body.$ref.split('/').at(-1) ?? '']
            : undefined;
        const existingName =
          existing && '$ref' in existing ? existing.$ref.split('/').at(-1) : undefined;
        if (existingName && inferred && !('$ref' in inferred)) {
          const provided = document.components.schemas?.[existingName];
          const fields = provided && !('$ref' in provided) ? (provided.properties ?? {}) : {};
          if (document.components.schemas)
            document.components.schemas[existingName] = {
              ...inferred,
              properties: Object.fromEntries(
                Object.entries(inferred.properties ?? {}).map(([key, field]) => [
                  key,
                  { ...field, ...fields[key] },
                ]),
              ),
            };
        }
        if (!operation.requestBody)
          operation.requestBody = {
            required: true,
            content: { 'application/json': { schema: wire.body } },
          };
      }
      const planning = planningBodies.get(normalized);
      if (planning)
        operation.requestBody = {
          required: true,
          content: {
            'application/json': {
              schema: z.toJSONSchema(planning, {
                target: 'openapi-3.0',
                io: 'input',
              }) as SchemaObject,
            },
          },
        };
      if (operation.operationId === 'BillingWebhookController_stripeWebhook')
        operation.requestBody = {
          required: true,
          content: {
            'application/json': { schema: { type: 'object', additionalProperties: true } },
          },
        };
      for (const [status, response] of Object.entries(operation.responses)) {
        if (!status.startsWith('2') || !response || '$ref' in response) continue;
        response.headers = {
          ...response.headers,
          'X-Request-Id': { description: 'Request correlation ID', schema: { type: 'string' } },
        };
        if (status !== '204' && wire.response)
          response.content = { ...response.content, 'application/json': { schema: wire.response } };
      }
      operation.responses.default = {
        description: 'API error',
        headers: { 'X-Request-Id': { schema: { type: 'string' } } },
        content: {
          'application/json': { schema: { $ref: '#/components/schemas/ApiErrorResponse' } },
        },
      };
    }
  }
  return document;
}
