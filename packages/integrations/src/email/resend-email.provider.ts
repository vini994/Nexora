import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import type { EmailMessage, EmailSendResult } from '@nexora/contracts';
import type { EmailProvider } from './email-provider.interface';

@Injectable()
export class ResendEmailProvider implements EmailProvider {
  readonly name = 'resend';

  constructor(@Inject(APP_ENV_TOKEN) private readonly env: AppEnv) {}

  async sendEmail(message: EmailMessage): Promise<EmailSendResult> {
    if (!this.env.IDENTITY_EMAIL_API_KEY || !this.env.IDENTITY_EMAIL_FROM)
      throw new ServiceUnavailableException('Email transport is not configured');
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: {
        Authorization: 'Bearer ' + this.env.IDENTITY_EMAIL_API_KEY,
        'Content-Type': 'application/json',
        ...(message.idempotencyKey ? { 'Idempotency-Key': message.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: this.env.IDENTITY_EMAIL_FROM,
        to: [message.to],
        subject: message.subject,
        text: message.text,
        html: message.html || undefined,
      }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new ServiceUnavailableException('Email provider rejected the request');
    }
    const result: unknown = await response.json();
    if (
      !result ||
      typeof result !== 'object' ||
      !('id' in result) ||
      typeof result.id !== 'string' ||
      !result.id
    )
      throw new ServiceUnavailableException('Email provider did not return a message ID');
    return { messageId: result.id, delivered: true, timestamp: new Date().toISOString() };
  }
}
