import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { APP_ENV_TOKEN, type AppEnv, validateEnv } from '@nexora/config';
import { initTelemetry, StructuredLoggerService } from '@nexora/observability';
import { RedisService } from '@nexora/redis';
import { RealtimeModule } from './realtime.module';
import { RedisIoAdapter } from './redis-io.adapter';

async function bootstrap(): Promise<void> {
  const preEnv = validateEnv();
  const telemetry = await initTelemetry({
    serviceName: 'nexora-realtime',
    enabled: preEnv.OTEL_ENABLED,
    otlpEndpoint: preEnv.OTEL_EXPORTER_OTLP_ENDPOINT,
  });

  const app = await NestFactory.create(RealtimeModule, {
    bufferLogs: true,
  });

  const logger = app.get(StructuredLoggerService);
  const env = app.get<AppEnv>(APP_ENV_TOKEN);
  app.useLogger(logger);
  app.enableShutdownHooks();

  // Socket.io Redis adapter for cross-instance scaling
  if (env.REDIS_URL) {
    try {
      const redisService = app.get(RedisService);
      const redisIoAdapter = new RedisIoAdapter(app, redisService);
      await redisIoAdapter.connectToRedis();
      app.useWebSocketAdapter(redisIoAdapter);
      logger.log('Socket.io Redis adapter connected and enabled', 'Bootstrap');
    } catch (err) {
      logger.warn(
        `Failed to bind Socket.io Redis adapter, fallback to in-memory: ${err instanceof Error ? err.message : String(err)}`,
        'Bootstrap',
      );
    }
  }

  const shutdown = async (signal: string): Promise<void> => {
    logger.log(`Received ${signal}, starting graceful realtime shutdown`, 'Bootstrap');
    const timer = setTimeout(() => {
      logger.error('Realtime graceful shutdown timed out, forcing exit', undefined, 'Bootstrap');
      process.exit(1);
    }, env.SHUTDOWN_GRACE_MS);
    timer.unref();

    await app.close();
    await telemetry.shutdown();
    clearTimeout(timer);
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen(env.REALTIME_PORT);
  logger.log(`Nexora Realtime listening on port ${env.REALTIME_PORT}`, 'Bootstrap');
}

void bootstrap();
