import type { IncomingMessage, ServerResponse } from 'node:http';
import { type INestApplication, VersioningType } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { createValidationPipe } from '@nexora/common';
import type { AppEnv } from '@nexora/config';
import helmet from 'helmet';

interface RequestWithRawBody extends IncomingMessage {
  rawBody?: Buffer;
}

export function configureApiApp(app: INestApplication, env: AppEnv): void {
  app.use(helmet());

  const expressApp = app as NestExpressApplication;
  if (typeof expressApp.useBodyParser === 'function') {
    expressApp.useBodyParser('json', {
      limit: env.BODY_LIMIT,
      verify: (req: IncomingMessage, _res: ServerResponse, buf: Buffer) => {
        (req as RequestWithRawBody).rawBody = buf;
      },
    });
    expressApp.useBodyParser('urlencoded', { limit: env.BODY_LIMIT, extended: true });
  }

  app.enableCors({
    origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()),
    credentials: true,
  });

  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
    prefix: 'v',
  });

  app.useGlobalPipes(createValidationPipe());

  if (env.SWAGGER_ENABLED) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Nexora API')
      .setDescription('Production-grade AI Operating System for Teams')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
  }
}
