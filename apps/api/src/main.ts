import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { APP_ENV_TOKEN, type AppEnv, validateEnv } from '@nexora/config';
import { initTelemetry, StructuredLoggerService } from '@nexora/observability';
import { AppModule } from './app.module';
import { configureApiApp } from './app.setup';

async function bootstrap(): Promise<void> {
  const preEnv = validateEnv();
  const telemetry = await initTelemetry({
    serviceName: 'nexora-api',
    enabled: preEnv.OTEL_ENABLED,
    otlpEndpoint: preEnv.OTEL_EXPORTER_OTLP_ENDPOINT,
  });

  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
  });

  const logger = app.get(StructuredLoggerService);
  const env = app.get<AppEnv>(APP_ENV_TOKEN);
  app.useLogger(logger);
  configureApiApp(app, env);
  app.enableShutdownHooks();

  const shutdown = async (signal: string): Promise<void> => {
    logger.log(`Received ${signal}, starting graceful shutdown`, 'Bootstrap');
    const timer = setTimeout(() => {
      logger.error('Graceful shutdown timed out, forcing exit', undefined, 'Bootstrap');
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

  await app.listen(env.API_PORT);
  logger.log(`Nexora API listening on port ${env.API_PORT}`, 'Bootstrap');
}

void bootstrap();
