import { Injectable, NotFoundException } from '@nestjs/common';
import type { IntegrationProviderType } from '@nexora/contracts';
import type { IntegrationProvider } from '../interfaces/integration-provider.interface';
import { CalendarIntegrationProvider } from '../providers/calendar/calendar-integration.provider';
import { GitHubIntegrationProvider } from '../providers/github/github-integration.provider';

@Injectable()
export class IntegrationProviderRegistry {
  private readonly providers = new Map<IntegrationProviderType, IntegrationProvider>();

  constructor(
    githubProvider: GitHubIntegrationProvider,
    calendarProvider: CalendarIntegrationProvider,
  ) {
    this.providers.set('GITHUB', githubProvider);
    this.providers.set('GOOGLE_CALENDAR', calendarProvider);
  }

  getProvider(providerType: IntegrationProviderType): IntegrationProvider {
    const provider = this.providers.get(providerType);
    if (!provider) {
      throw new NotFoundException(`Integration provider '${providerType}' is not supported`);
    }
    return provider;
  }

  hasProvider(providerType: string): boolean {
    return this.providers.has(providerType as IntegrationProviderType);
  }

  getAllProviders(): IntegrationProvider[] {
    return Array.from(this.providers.values());
  }
}
