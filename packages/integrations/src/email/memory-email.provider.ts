import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { EmailMessage, EmailSendResult } from '@nexora/contracts';
import type { EmailProvider } from './email-provider.interface';

@Injectable()
export class MemoryEmailProvider implements EmailProvider {
  readonly name = 'memory';
  private readonly sentMessages: (EmailMessage & { messageId: string; timestamp: string })[] = [];
  private failureQueue: Error[] = [];

  async sendEmail(message: EmailMessage): Promise<EmailSendResult> {
    if (this.failureQueue.length > 0) {
      const errorToThrow = this.failureQueue.shift()!;
      throw errorToThrow;
    }

    const messageId = `msg-mem-${randomUUID()}`;
    const timestamp = new Date().toISOString();

    this.sentMessages.push({
      ...message,
      messageId,
      timestamp,
    });

    return {
      messageId,
      delivered: true,
      timestamp,
    };
  }

  simulateFailureNext(error: Error = new Error('Simulated email transport failure')): void {
    this.failureQueue.push(error);
  }

  getSentMessages(): readonly (EmailMessage & { messageId: string; timestamp: string })[] {
    return [...this.sentMessages];
  }

  getMessagesForRecipient(
    recipient: string,
  ): (EmailMessage & { messageId: string; timestamp: string })[] {
    return this.sentMessages.filter((m) => m.to.toLowerCase() === recipient.toLowerCase());
  }

  clear(): void {
    this.sentMessages.length = 0;
    this.failureQueue.length = 0;
  }
}
