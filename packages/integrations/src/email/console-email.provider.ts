import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { EmailMessage, EmailSendResult } from '@nexora/contracts';
import { StructuredLoggerService } from '@nexora/observability';
import type { EmailProvider } from './email-provider.interface';

@Injectable()
export class ConsoleEmailProvider implements EmailProvider {
  readonly name = 'console';
  private readonly logger = new StructuredLoggerService({
    serviceName: 'nexora-email-console',
    level: 'info',
  });

  async sendEmail(message: EmailMessage): Promise<EmailSendResult> {
    const messageId = `msg-console-${randomUUID()}`;
    const timestamp = new Date().toISOString();

    this.logger.log(
      {
        messageId,
        to: message.to,
        subject: message.subject,
        tenantId: message.tenantId,
        timestamp,
      },
      ConsoleEmailProvider.name,
    );

    return {
      messageId,
      delivered: true,
      timestamp,
    };
  }
}
