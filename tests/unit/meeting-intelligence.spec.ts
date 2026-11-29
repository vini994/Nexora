import { type AppEnv } from '../../packages/config/src';
import { MeetingIntelligenceExtractionSchema, ZodError } from '../../packages/contracts/src';
import { DeterministicMeetingIntelligenceProvider } from '../../packages/intelligence/src/extraction/deterministic-intelligence.provider';
import { OpenAiMeetingIntelligenceProvider } from '../../packages/intelligence/src/extraction/openai-intelligence.provider';
import { StructuredLoggerService } from '../../packages/observability/src';

describe('MeetingIntelligenceProvider Unit Tests', () => {
  const logger = new StructuredLoggerService({ serviceName: 'test', level: 'silent' });

  describe('DeterministicMeetingIntelligenceProvider', () => {
    let provider: DeterministicMeetingIntelligenceProvider;

    beforeEach(() => {
      provider = new DeterministicMeetingIntelligenceProvider();
    });

    it('should extract decisions, action items, and risks validated by schema', async () => {
      const transcript =
        'Alice: We agreed to use pgvector. Bob: I will implement outbox events by Friday. Charlie: Ephemeral presence is a risk.';
      const result = await provider.extractIntelligence(transcript);

      expect(result).toBeDefined();
      expect(result.summary).toBeDefined();

      // Validate schema compliance directly
      const validated = MeetingIntelligenceExtractionSchema.parse(result);
      expect(validated).toEqual(result);

      // Verify Decisions
      expect(result.decisions.length).toBeGreaterThan(0);
      for (const dec of result.decisions) {
        expect(dec.title).toBeDefined();
        expect(dec.title.length).toBeGreaterThan(0);
        expect(dec.confidence).toBeGreaterThan(0);
      }

      // Verify Action Items with owners and deadlines
      expect(result.actionItems.length).toBeGreaterThan(0);
      for (const item of result.actionItems) {
        expect(item.title).toBeDefined();
        expect(item.title.length).toBeGreaterThan(0);
        expect(item.ownerName).toBeDefined();
        expect(item.deadline).toBeDefined();
      }

      // Verify Risks with severity and mitigation
      expect(result.risks.length).toBeGreaterThan(0);
      for (const risk of result.risks) {
        expect(risk.title).toBeDefined();
        expect(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).toContain(risk.severity);
        expect(risk.mitigation).toBeDefined();
      }
    });

    it('should strictly reject malformed AI output via schema validation', async () => {
      await expect(
        provider.extractIntelligence('transcript text with simulate-malformed-ai flag'),
      ).rejects.toThrow(ZodError);
    });

    it('should handle AI timeout', async () => {
      await expect(
        provider.extractIntelligence('transcript text with simulate-ai-timeout flag', {
          timeoutMs: 50,
        }),
      ).rejects.toThrow(/timed out/i);
    });

    it('should handle AI upstream failure', async () => {
      await expect(
        provider.extractIntelligence('transcript text with simulate-ai-failure flag'),
      ).rejects.toThrow(/upstream inference error/i);
    });
  });

  describe('OpenAiMeetingIntelligenceProvider', () => {
    it('should fall back to schema-compliant extraction when LLM_API_KEY is unset', async () => {
      const provider = new OpenAiMeetingIntelligenceProvider(
        {
          LLM_API_KEY: undefined,
          LLM_MODEL: 'gpt-4o-mini',
        } as unknown as AppEnv,
        logger,
      );

      const result = await provider.extractIntelligence('Sample transcript for fallback testing');
      expect(result).toBeDefined();
      expect(result.decisions.length).toBe(1);
      expect(result.actionItems.length).toBe(1);
      expect(result.risks.length).toBe(1);

      // Validate against schema
      expect(() => MeetingIntelligenceExtractionSchema.parse(result)).not.toThrow();
    });
  });
});
