import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { EmailSendResult } from '@nexora/contracts';
import type { EmailProvider } from './email-provider.interface';

@Injectable()
export class SmtpEmailProvider implements EmailProvider {
  readonly name = 'smtp';

  async sendEmail(): Promise<EmailSendResult> {
    throw new ServiceUnavailableException(
      'SMTP transport is unavailable. Configure the Resend provider.',
    );
  }
}
