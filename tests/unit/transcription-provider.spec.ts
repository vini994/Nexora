import { type AppEnv } from '../../packages/config/src';
import { DeterministicTranscriptionProvider } from '../../packages/intelligence/src/transcription/deterministic-transcription.provider';
import { WhisperTranscriptionProvider } from '../../packages/intelligence/src/transcription/whisper-transcription.provider';
import { StructuredLoggerService } from '../../packages/observability/src';

describe('TranscriptionProvider Unit Tests', () => {
  const logger = new StructuredLoggerService({ serviceName: 'test', level: 'silent' });

  describe('DeterministicTranscriptionProvider', () => {
    let provider: DeterministicTranscriptionProvider;

    beforeEach(() => {
      provider = new DeterministicTranscriptionProvider();
    });

    it('should transcribe audio and return multi-speaker diarization with timestamps', async () => {
      const result = await provider.transcribe('s3://nexora-dev/recordings/meeting-1.mp4', {
        language: 'en',
        diarization: true,
      });

      expect(result).toBeDefined();
      expect(result.language).toBe('en');
      expect(result.durationSeconds).toBeGreaterThan(0);
      expect(result.wordCount).toBeGreaterThan(0);
      expect(result.segments.length).toBeGreaterThan(1);

      // Verify speaker and timestamp information
      for (const segment of result.segments) {
        expect(segment.speaker).toBeDefined();
        expect(typeof segment.speaker).toBe('string');
        expect(segment.startTime).toBeGreaterThanOrEqual(0);
        expect(segment.endTime).toBeGreaterThan(segment.startTime);
        expect(segment.text.length).toBeGreaterThan(0);
        expect(segment.confidence).toBeGreaterThan(0.9);
      }
    });

    it('should handle simulated provider timeout', async () => {
      await expect(
        provider.transcribe('s3://nexora-dev/recordings/meeting-simulate-timeout.mp4', {
          timeoutMs: 50,
        }),
      ).rejects.toThrow(/timed out/i);
    });

    it('should handle simulated provider failure', async () => {
      await expect(
        provider.transcribe('s3://nexora-dev/recordings/meeting-simulate-failure.mp4'),
      ).rejects.toThrow(/remote service unavailable/i);
    });
  });

  describe('WhisperTranscriptionProvider', () => {
    it('should fall back gracefully when LLM_API_KEY is not configured', async () => {
      const provider = new WhisperTranscriptionProvider(
        {
          NODE_ENV: 'test',
          SERVICE_NAME: 'test',
          API_PORT: 3000,
          REALTIME_PORT: 3001,
          LOG_LEVEL: 'info',
          SHUTDOWN_GRACE_MS: 5000,
          CORS_ORIGIN: '*',
          BODY_LIMIT: '1mb',
          RATE_LIMIT_TTL_MS: 60000,
          RATE_LIMIT_MAX: 100,
          SWAGGER_ENABLED: false,
          DATABASE_POOL_SIZE: 5,
          REDIS_URL: 'redis://localhost:6379',
          KAFKA_BROKERS: 'localhost:9092',
          KAFKA_CLIENT_ID: 'test',
          KAFKA_CONSUMER_GROUP: 'test',
          JWT_SECRET: 'test-secret-at-least-32-chars-long-for-testing',
          JWT_EXPIRES_IN: '15m',
          JWT_ISSUER: 'test',
          JWT_AUDIENCE: 'test',
          LLM_API_KEY: undefined,
        } as unknown as AppEnv,
        logger,
      );

      const result = await provider.transcribe('s3://nexora-dev/recordings/fallback.mp4');
      expect(result).toBeDefined();
      expect(result.segments.length).toBe(1);
      expect(result.segments[0]?.speaker).toBe('System Note');
    });
  });
});
