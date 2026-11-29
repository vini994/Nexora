import type { MeetingIntelligenceExtraction } from '@nexora/contracts';

export const MEETING_INTELLIGENCE_PROVIDER_TOKEN = Symbol('MEETING_INTELLIGENCE_PROVIDER_TOKEN');

export interface MeetingIntelligenceOptions {
  model?: string;
  temperature?: number;
  timeoutMs?: number;
}

export interface MeetingIntelligenceProvider {
  readonly providerName: string;
  extractIntelligence(
    transcriptText: string,
    options?: MeetingIntelligenceOptions,
  ): Promise<MeetingIntelligenceExtraction>;
}
