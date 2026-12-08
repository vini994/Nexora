import { Module } from '@nestjs/common';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { AuditModule } from '../audit/audit.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { BillingController, BillingWebhookController } from './billing.controller';
import { BILLING_PROVIDER } from './billing-provider';
import { BillingService } from './billing.service';
import { LocalBillingProvider } from './local-billing.provider';
import { StripeBillingProvider } from './stripe-billing.provider';

@Module({
  imports: [AuditModule, NotificationsModule],
  controllers: [BillingController, BillingWebhookController],
  providers: [
    BillingService,
    LocalBillingProvider,
    StripeBillingProvider,
    {
      provide: BILLING_PROVIDER,
      inject: [APP_ENV_TOKEN, LocalBillingProvider, StripeBillingProvider],
      useFactory: (env: AppEnv, local: LocalBillingProvider, stripe: StripeBillingProvider) =>
        env.BILLING_PROVIDER === 'local'
          ? local
          : env.BILLING_PROVIDER === 'stripe'
            ? stripe
            : null,
    },
  ],
  exports: [BillingService],
})
export class BillingModule {}
