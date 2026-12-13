import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { releaseDatabase } from '../../../scripts/release-environment.mjs';

const database = new URL(releaseDatabase(process.env.DATABASE_URL));
if (
  !database.pathname.startsWith('/nexora_release_phase28_demo_') ||
  process.env.NODE_ENV !== 'development' ||
  process.env.EMAIL_PROVIDER !== 'memory' ||
  !process.send
)
  throw new Error('Use the isolated Phase 28 browser test harness');

const requireApi = createRequire(resolve(process.env.NEXORA_TEST_ROOT, 'apps/api/package.json'));
const { NestFactory } = requireApi('@nestjs/core');
const { APP_ENV_TOKEN } = requireApi('@nexora/config');
const { EmailProviderRegistry } = requireApi('@nexora/integrations');
const { StructuredLoggerService } = requireApi('@nexora/observability');
const { AppModule } = requireApi('./dist/app.module.js');
const { configureApiApp } = requireApi('./dist/app.setup.js');
const app = await NestFactory.create(AppModule, { bufferLogs: true, abortOnError: false });
const env = app.get(APP_ENV_TOKEN);
app.useLogger(app.get(StructuredLoggerService));
configureApiApp(app, env);
const mail = app.get(EmailProviderRegistry).getProvider('memory');

process.on('message', (request) => {
  const subjects = new Map([
    ['invitation', 'NEXORA workspace invitation'],
    ['verification', 'Verify your NEXORA email'],
    ['recovery', 'Reset your NEXORA password'],
  ]);
  const subject = subjects.get(request?.type);
  if (!subject || !/^phase28(?:1|-(?:owner))-[a-z0-9]+@example\.test$/.test(request.email)) return;
  const messages = mail.getMessagesForRecipient(request.email);
  const message = messages.findLast((entry) => entry.subject === subject);
  const code = message?.text?.match(/Your one-time code: ([\w-]+)/)?.[1] ?? null;
  process.send({ requestId: request.requestId, code });
});
await app.listen(env.API_PORT, '127.0.0.1');
