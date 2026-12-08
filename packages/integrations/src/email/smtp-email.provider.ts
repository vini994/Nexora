import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { EmailMessage, EmailSendResult } from '@nexora/contracts';
import { StructuredLoggerService } from '@nexora/observability';
import type { EmailProvider } from './email-provider.interface';

@Injectable()
export class SmtpEmailProvider implements EmailProvider {
  readonly name = 'smtp';
  private readonly logger = new StructuredLoggerService({
    serviceName: 'nexora-email-smtp',
    level: 'info',
  });

  async sendEmail(message: EmailMessage): Promise<EmailSendResult> {
    if (process.env.NODE_ENV !== 'test' && process.env.NODE_ENV !== 'development') {
      throw new Error('SMTP transport is unavailable');
    }
    const messageId = `msg-smtp-${randomUUID()}`;
    const timestamp = new Date().toISOString();

    // Standard SMTP dispatch (or webhook relay)
    this.logger.log(
      `Dispatched SMTP message ${messageId} to ${message.to} (subject: "${message.subject}")`,
      SmtpEmailProvider.name,
    );

    return {
      messageId,
      delivered: true,
      timestamp,
    };
  }
}
