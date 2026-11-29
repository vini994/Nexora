import { DeterministicEmbeddingProvider } from '../../packages/search/src/embedding/deterministic-embedding.provider';
import { OpenAIEmbeddingProvider } from '../../packages/search/src/embedding/openai-embedding.provider';

describe('Embedding Providers', () => {
  describe('DeterministicEmbeddingProvider', () => {
    let provider: DeterministicEmbeddingProvider;

    beforeEach(() => {
      provider = new DeterministicEmbeddingProvider(1536);
    });

    it('should generate unit-normalized 1536-dimensional vectors', async () => {
      const vector = await provider.generateEmbedding('hello world');
      expect(vector.length).toBe(1536);

      // Verify unit length (Euclidean norm ~ 1.0)
      const norm = Math.sqrt(vector.reduce((sum, val) => sum + val * val, 0));
      expect(norm).toBeCloseTo(1.0, 4);
    });

    it('should produce identical embeddings for identical text (deterministic)', async () => {
      const vector1 = await provider.generateEmbedding('Nexora enterprise AI OS');
      const vector2 = await provider.generateEmbedding('Nexora enterprise AI OS');

      expect(vector1).toEqual(vector2);
    });

    it('should produce distinct embeddings for distinct texts', async () => {
      const v1 = await provider.generateEmbedding('accounting report Q3');
      const v2 = await provider.generateEmbedding('engineering task sprint 4');

      // Cosine similarity should not be 1.0
      const dot = v1.reduce((sum, val, idx) => sum + val * (v2[idx] ?? 0), 0);
      expect(dot).toBeLessThan(0.99);
    });

    it('should process batch requests in chunks and track usage metrics', async () => {
      const texts = Array.from({ length: 25 }, (_, i) => `chunk ${i} text content`);

      const batchResults = await provider.generateEmbeddings(texts, {
        batchSize: 10,
      });

      expect(batchResults.length).toBe(25);
      expect(batchResults[0]?.length).toBe(1536);

      const usage = provider.getUsageStats();
      expect(usage.totalRequests).toBeGreaterThanOrEqual(1);
      expect(usage.totalTokens).toBeGreaterThan(0);
      expect(usage.dimensions).toBe(1536);
    });

    it('should handle empty string without crashing and yield a unit vector', async () => {
      const vector = await provider.generateEmbedding('');
      expect(vector.length).toBe(1536);
      const norm = Math.sqrt(vector.reduce((sum, val) => sum + val * val, 0));
      expect(norm).toBeCloseTo(1.0, 4);
    });

    it('should reset usage stats on demand', async () => {
      await provider.generateEmbedding('sample text');
      expect(provider.getUsageStats().totalRequests).toBeGreaterThanOrEqual(1);

      provider.resetUsageStats();
      expect(provider.getUsageStats().totalRequests).toBe(0);
      expect(provider.getUsageStats().totalTokens).toBe(0);
    });
  });

  describe('OpenAIEmbeddingProvider', () => {
    it('should gracefully fallback to deterministic provider when API key is unconfigured', async () => {
      const provider = new OpenAIEmbeddingProvider({
        apiKey: '',
        model: 'text-embedding-3-small',
        dimensions: 1536,
      });

      const vector = await provider.generateEmbedding('test fallback');
      expect(vector.length).toBe(1536);

      const norm = Math.sqrt(vector.reduce((sum, val) => sum + val * val, 0));
      expect(norm).toBeCloseTo(1.0, 4);
    });

    it('should expose model dimensions and provider stats', () => {
      const provider = new OpenAIEmbeddingProvider({
        apiKey: 'sk-mock-key',
        model: 'text-embedding-3-small',
        dimensions: 1536,
      });

      expect(provider.getDimensions()).toBe(1536);
      expect(provider.getUsageStats().provider).toBe('openai');
    });

    it('should handle batch embeddings using fallback when apiKey is missing', async () => {
      const provider = new OpenAIEmbeddingProvider({
        apiKey: '',
      });

      const batch = await provider.generateEmbeddings(['test 1', 'test 2']);
      expect(batch.length).toBe(2);
      expect(batch[0]?.length).toBe(1536);
      expect(batch[1]?.length).toBe(1536);
    });
  });
});
