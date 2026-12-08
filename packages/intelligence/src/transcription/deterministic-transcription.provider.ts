import { Injectable } from '@nestjs/common';
import type { TranscriptionResult, TranscriptSegmentData } from '@nexora/contracts';
import type { TranscriptionOptions, TranscriptionProvider } from './transcription.interface';

@Injectable()
export class DeterministicTranscriptionProvider implements TranscriptionProvider {
  readonly providerName = 'deterministic';

  async transcribe(
    recordingUrl: string,
    options?: TranscriptionOptions,
  ): Promise<TranscriptionResult> {
    if (process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test')
      throw new Error('Live meeting provider unavailable');

    const timeoutMs = options?.timeoutMs ?? 10000;

    // Simulate timeout testing scenario
    if (recordingUrl.includes('simulate-timeout')) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(timeoutMs + 10, 200)));
      throw new Error(
        `TranscriptionProvider [${this.providerName}] timed out after ${timeoutMs}ms`,
      );
    }

    // Simulate provider failure scenario
    if (recordingUrl.includes('simulate-failure')) {
      throw new Error(
        `TranscriptionProvider [${this.providerName}] remote service unavailable (HTTP 502)`,
      );
    }

    // Generate realistic multi-speaker segments with timestamps
    const segments: TranscriptSegmentData[] = [
      {
        segmentIndex: 0,
        speaker: 'Alice (Product Lead)',
        startTime: 0.0,
        endTime: 4.5,
        text: 'Welcome everyone to the sprint architecture review. Today we need to decide on our database migration and cache invalidation strategy.',
        confidence: 0.98,
      },
      {
        segmentIndex: 1,
        speaker: 'Bob (Staff Engineer)',
        startTime: 5.0,
        endTime: 10.2,
        text: 'Agreed. We decided to use PostgreSQL 16 with pgvector for unified search, and Redis Pub/Sub for realtime synchronization across instances.',
        confidence: 0.96,
      },
      {
        segmentIndex: 2,
        speaker: 'Charlie (Security Lead)',
        startTime: 10.8,
        endTime: 16.0,
        text: 'One major risk is token leakage if presence is stored in persistent storage. We must ensure presence remains ephemeral in Redis with TTLs.',
        confidence: 0.94,
      },
      {
        segmentIndex: 3,
        speaker: 'Alice (Product Lead)',
        startTime: 16.5,
        endTime: 22.0,
        text: 'Action item for Bob: implement the transactional outbox worker and link meeting action items to tasks by next Friday.',
        confidence: 0.97,
      },
      {
        segmentIndex: 4,
        speaker: 'Bob (Staff Engineer)',
        startTime: 22.5,
        endTime: 27.5,
        text: 'I will take that. I will also write comprehensive integration tests covering duplicate events and provider failure recovery.',
        confidence: 0.95,
      },
    ];

    const rawText = segments.map((s) => `${s.speaker}: ${s.text}`).join('\n\n');
    const wordCount = rawText.split(/\s+/).filter(Boolean).length;
    const durationSeconds = Math.ceil(segments[segments.length - 1]?.endTime ?? 30);

    return {
      rawText,
      language: options?.language ?? 'en',
      durationSeconds,
      wordCount,
      segments,
    };
  }
}
