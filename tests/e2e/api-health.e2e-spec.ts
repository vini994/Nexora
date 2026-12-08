import 'reflect-metadata';

process.env.NODE_ENV = 'test';
process.env.RATE_LIMIT_MAX = '5';
process.env.RATE_LIMIT_TTL_MS = '60000';
delete process.env.DATABASE_URL;
delete process.env.REDIS_URL;
delete process.env.KAFKA_BROKERS;

import { Body, Controller, Get, Post, SetMetadata } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { Public } from '@nexora/auth';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { IsInt, IsString, Min } from 'class-validator';
import request from 'supertest';
import { AppModule } from '../../apps/api/src/app.module';
import { configureApiApp } from '../../apps/api/src/app.setup';

class EchoValidationDto {
  @IsString()
  name!: string;

  @IsInt()
  @Min(1)
  count!: number;
}

@Public()
// Equivalent Swagger metadata for this test-only controller.
@SetMetadata('swagger/apiExcludeController', [true])
@Controller({ path: 'validation-test', version: '1' })
class ValidationTestController {
  @Post()
  echo(@Body() dto: EchoValidationDto): EchoValidationDto {
    return dto;
  }

  @Get('crash')
  crash(): void {
    throw new Error('secret database password leaked in error');
  }
}

describe('API Health, Validation, Versioning, Security & OpenAPI (E2E)', () => {
  let app: ReturnType<TestingModule['createNestApplication']>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ValidationTestController],
    }).compile();

    app = moduleRef.createNestApplication();
    const env = app.get<AppEnv>(APP_ENV_TOKEN);
    configureApiApp(app, env);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /health/live and /v1/health/live return 200 ok with security headers and x-request-id', async () => {
    const res = await request(app.getHttpServer())
      .get('/health/live')
      .set('x-request-id', 'smoke-req-123')
      .expect(200);

    expect(res.headers['x-request-id']).toBe('smoke-req-123');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.body.status).toBe('ok');
    expect(res.body.service).toBe('nexora-api');

    await request(app.getHttpServer()).get('/v1/health/live').expect(200);
  });

  it('GET /health/ready returns 200 ready when optional dependencies are unconfigured', async () => {
    const res = await request(app.getHttpServer()).get('/health/ready').expect(200);

    expect(res.body.status).toBe('ready');
    expect(res.body.checks.database.status).toBe('skipped');
    expect(res.body.checks.redis.status).toBe('skipped');
    expect(res.body.checks.kafka.status).toBe('skipped');
  });

  it('GET /docs-json serves OpenAPI specification documenting health endpoints', async () => {
    const res = await request(app.getHttpServer()).get('/docs-json').expect(200);
    expect(res.body.openapi).toBeDefined();
    expect(res.body.info.title).toBe('Nexora API');
    expect(res.body.paths['/v1/health/live']).toBeDefined();
    expect(res.body.paths['/v1/health/ready']).toBeDefined();
  });

  it('validates DTOs with whitelist, forbidNonWhitelisted, transform and standardized VALIDATION_ERROR', async () => {
    const invalidRes = await request(app.getHttpServer())
      .post('/v1/validation-test')
      .set('x-request-id', 'val-err-1')
      .send({ name: 'ok', count: 0, extraField: 'nope' })
      .expect(400);

    expect(invalidRes.body.error.code).toBe('VALIDATION_ERROR');
    expect(invalidRes.body.error.message).toBe('Invalid request');
    expect(Array.isArray(invalidRes.body.error.details)).toBe(true);
    expect(invalidRes.body.meta.requestId).toBe('val-err-1');
    expect(invalidRes.body.stack).toBeUndefined();

    const validRes = await request(app.getHttpServer())
      .post('/v1/validation-test')
      .send({ name: 'nexora', count: '3' })
      .expect(201);

    expect(validRes.body).toEqual({ name: 'nexora', count: 3 });
  });

  it('replaces unsafe or malformed x-request-id headers with a generated UUID', async () => {
    const res = await request(app.getHttpServer())
      .get('/health/live')
      .set('x-request-id', 'invalid id with spaces; DROP TABLE')
      .expect(200);

    expect(res.headers['x-request-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
  });

  it('returns standardized error envelope with requestId for unknown routes', async () => {
    const res = await request(app.getHttpServer())
      .get('/non-existent-route')
      .set('x-request-id', 'err-req-456')
      .expect(404);

    expect(res.body.error.code).toBe('HTTP_404');
    expect(res.body.meta.statusCode).toBe(404);
    expect(res.body.meta.requestId).toBe('err-req-456');
    expect(res.body.meta.path).toBe('/non-existent-route');
    expect(res.body.stack).toBeUndefined();
  });

  it('does not leak internal error messages or stack traces on unhandled 500 errors', async () => {
    const res = await request(app.getHttpServer())
      .get('/v1/validation-test/crash')
      .set('x-request-id', 'crash-req-789')
      .expect(500);

    expect(res.body.error.code).toBe('INTERNAL_SERVER_ERROR');
    expect(res.body.error.message).toBe('An unexpected error occurred');
    expect(JSON.stringify(res.body)).not.toContain('secret database password');
    expect(res.body.meta.requestId).toBe('crash-req-789');
    expect(res.body.stack).toBeUndefined();
  });

  it('enforces global rate limiting while exempting health probes', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 15; i++) {
      const res = await request(app.getHttpServer())
        .post('/v1/validation-test')
        .send({ name: 'rl', count: 1 });
      statuses.push(res.status);
      if (res.status === 429) {
        expect(res.body.error.code).toBe('HTTP_429');
        break;
      }
    }
    expect(statuses).toContain(429);

    // Health probes must still return 200 when rate limit is exhausted
    await request(app.getHttpServer()).get('/health/live').expect(200);
  });
});
