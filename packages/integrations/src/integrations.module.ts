import { Module } from '@nestjs/common';
import { DatabaseModule } from '@nexora/database';
import { ObservabilityModule } from '@nexora/observability';
import { AutomationRuleEngine } from './automation/automation-rule.engine';
import { IntegrationCryptoService } from './crypto/integration-crypto.service';
import { ConsoleEmailProvider } from './email/console-email.provider';
import { EMAIL_PROVIDER_TOKEN } from './email/email-provider.interface';
import { EmailProviderRegistry } from './email/email-provider.registry';
import { MemoryEmailProvider } from './email/memory-email.provider';
import { ResendEmailProvider } from './email/resend-email.provider';
import { SmtpEmailProvider } from './email/smtp-email.provider';
import { OAuthStateService } from './oauth/oauth-state.service';
import { CalendarIntegrationProvider } from './providers/calendar/calendar-integration.provider';
import { GitHubIntegrationProvider } from './providers/github/github-integration.provider';
import { IntegrationProviderRegistry } from './services/integration-provider.registry';

@Module({
  imports: [DatabaseModule, ObservabilityModule],
  providers: [
    AutomationRuleEngine,
    IntegrationCryptoService,
    OAuthStateService,
    GitHubIntegrationProvider,
    CalendarIntegrationProvider,
    IntegrationProviderRegistry,
    // Email Providers
    ConsoleEmailProvider,
    MemoryEmailProvider,
    SmtpEmailProvider,
    ResendEmailProvider,
    EmailProviderRegistry,
    {
      provide: EMAIL_PROVIDER_TOKEN,
      useFactory: (registry: EmailProviderRegistry) => registry.getProvider(),
      inject: [EmailProviderRegistry],
    },
  ],
  exports: [
    AutomationRuleEngine,
    IntegrationCryptoService,
    OAuthStateService,
    GitHubIntegrationProvider,
    CalendarIntegrationProvider,
    IntegrationProviderRegistry,
    // Email Providers
    ConsoleEmailProvider,
    MemoryEmailProvider,
    SmtpEmailProvider,
    ResendEmailProvider,
    EmailProviderRegistry,
    EMAIL_PROVIDER_TOKEN,
  ],
})
export class IntegrationsModule {}
