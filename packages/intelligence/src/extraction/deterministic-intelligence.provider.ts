import { Injectable } from '@nestjs/common';
import {
  type MeetingIntelligenceExtraction,
  MeetingIntelligenceExtractionSchema,
} from '@nexora/contracts';
import type {
  MeetingIntelligenceOptions,
  MeetingIntelligenceProvider,
} from './intelligence.interface';

@Injectable()
export class DeterministicMeetingIntelligenceProvider implements MeetingIntelligenceProvider {
  readonly providerName = 'deterministic';

  async extractIntelligence(
    transcriptText: string,
    options?: MeetingIntelligenceOptions,
  ): Promise<MeetingIntelligenceExtraction> {
    if (process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test')
      throw new Error('Live meeting provider unavailable');

    const timeoutMs = options?.timeoutMs ?? 10000;

    // Simulate AI timeout
    if (transcriptText.includes('simulate-ai-timeout')) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(timeoutMs + 10, 200)));
      throw new Error(
        `MeetingIntelligenceProvider [${this.providerName}] extraction timed out after ${timeoutMs}ms`,
      );
    }

    // Simulate AI provider outage / crash
    if (transcriptText.includes('simulate-ai-failure')) {
      throw new Error(
        `MeetingIntelligenceProvider [${this.providerName}] upstream inference error (HTTP 500)`,
      );
    }

    // Simulate malformed AI output to test schema validation enforcement
    if (transcriptText.includes('simulate-malformed-ai')) {
      const invalidData = {
        summary: 12345, // invalid type
        decisions: [{ title: '' }], // empty title violates min(1)
        actionItems: [{ title: 9999 }], // invalid type
        risks: [{ severity: 'EXTREME' }], // invalid enum
      };
      // Validate schema - this WILL throw ZodError, proving schema enforcement before persistence
      return MeetingIntelligenceExtractionSchema.parse(invalidData);
    }

    // Realistic structured extraction based on transcript keywords or defaults
    const rawData = {
      summary:
        'Sprint architecture review focusing on PostgreSQL pgvector, Redis Pub/Sub, and transactional outbox.',
      decisions: [
        {
          title: 'Adopt PostgreSQL 16 with pgvector for unified search',
          description:
            'Team agreed to use pgvector for document and chunk vector similarity search.',
          context: 'Discussed by Bob and Alice during sprint architecture review.',
          confidence: 0.98,
        },
        {
          title: 'Use Redis Pub/Sub for realtime synchronization across instances',
          description:
            'Realtime WebSocket instances will synchronize via Redis Pub/Sub rather than storing presence in PostgreSQL.',
          context: 'Consensus reached during architecture review.',
          confidence: 0.95,
        },
      ],
      actionItems: [
        {
          title: 'Implement transactional outbox worker and link meeting action items to tasks',
          description:
            'Complete the Phase 8 meeting intelligence worker and task conversion endpoint.',
          ownerName: 'Bob (Staff Engineer)',
          deadline: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        },
        {
          title: 'Audit presence TTL and WebSocket authentication tokens',
          description: 'Verify token expiration and ephemeral presence state in Redis.',
          ownerName: 'Charlie (Security Lead)',
          deadline: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString(),
        },
      ],
      risks: [
        {
          title: 'Ephemeral presence state leakage if stored authoritatively in PostgreSQL',
          description:
            'Presence must strictly use Redis TTL heartbeats rather than persistent database tables.',
          severity: 'HIGH' as const,
          mitigation: 'Enforce Redis key expiration with heartbeat interval checks.',
        },
        {
          title: 'External transcription API latency spikes causing pipeline delays',
          description:
            'Audio transcription providers can experience elevated latency or rate limits.',
          severity: 'MEDIUM' as const,
          mitigation:
            'Implement asynchronous outbox processing, exponential backoff, and dead-letter queue routing.',
        },
      ],
    };

    // Strictly validate against Zod schema before returning for database persistence
    const validated = MeetingIntelligenceExtractionSchema.parse(rawData);
    return validated;
  }
}
