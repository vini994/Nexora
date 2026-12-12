import { Injectable, NotFoundException } from '@nestjs/common';
import type { EmailProvider } from './email-provider.interface';
import { ConsoleEmailProvider } from './console-email.provider';
import { MemoryEmailProvider } from './memory-email.provider';
import { ResendEmailProvider } from './resend-email.provider';
import { SmtpEmailProvider } from './smtp-email.provider';

@Injectable()
export class EmailProviderRegistry {
  private readonly providers = new Map<string, EmailProvider>();
  private activeProviderName =
    process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test' ? 'memory' : 'resend';

  constructor(
    consoleProvider: ConsoleEmailProvider,
    memoryProvider: MemoryEmailProvider,
    smtpProvider: SmtpEmailProvider,
    resendProvider: ResendEmailProvider,
  ) {
    this.registerProvider(consoleProvider);
    this.registerProvider(memoryProvider);
    this.registerProvider(smtpProvider);
    this.registerProvider(resendProvider);

    // Default to memory or console based on environment
    const configured = process.env.EMAIL_PROVIDER?.toLowerCase();
    if (configured && this.providers.has(configured)) {
      this.activeProviderName = configured;
    }
  }

  registerProvider(provider: EmailProvider): void {
    this.providers.set(provider.name.toLowerCase(), provider);
  }

  getProvider(name?: string): EmailProvider {
    const target = (name ?? this.activeProviderName).toLowerCase();
    const provider = this.providers.get(target);
    if (
      (target === 'memory' || target === 'console') &&
      process.env.NODE_ENV !== 'test' &&
      process.env.NODE_ENV !== 'development'
    ) {
      throw new Error('Local email providers require development or test mode');
    }
    if (!provider) {
      throw new NotFoundException(`Email provider '${target}' is not registered`);
    }
    return provider;
  }

  setActiveProvider(name: string): void {
    const target = name.toLowerCase();
    if (!this.providers.has(target)) {
      throw new NotFoundException(`Cannot set active email provider: '${target}' not registered`);
    }
    this.activeProviderName = target;
  }

  getActiveProviderName(): string {
    return this.activeProviderName;
  }
}
