import { DocumentProcessorService } from '../../apps/worker/src/services/document-processor.service';

describe('DocumentProcessorService', () => {
  let processor: DocumentProcessorService;

  beforeEach(() => {
    processor = new DocumentProcessorService();
  });

  describe('extractText', () => {
    it('should extract plain UTF-8 text from text formats', () => {
      const buffer = Buffer.from('Hello world! This is markdown # Title', 'utf-8');
      const text = processor.extractText(buffer, 'text/markdown');
      expect(text).toBe('Hello world! This is markdown # Title');
    });

    it('should extract text from JSON files', () => {
      const json = JSON.stringify({ key: 'value', count: 42 });
      const buffer = Buffer.from(json, 'utf-8');
      const text = processor.extractText(buffer, 'application/json');
      expect(text).toBe(json);
    });

    it('should return empty string for empty buffers', () => {
      const buffer = Buffer.alloc(0);
      expect(processor.extractText(buffer, 'text/plain')).toBe('');
    });

    it('should extract text from PDF streams', () => {
      const fakePdf = Buffer.from(
        '%PDF-1.4\nBT /F1 12 Tf (Document Title) Tj ET\n(Paragraph content) Tj',
        'binary',
      );
      const text = processor.extractText(fakePdf, 'application/pdf');
      expect(text).toContain('Document Title');
      expect(text).toContain('Paragraph content');
    });

    it('should extract text from docx xml buffers', () => {
      const fakeDocx = Buffer.from('<w:p><w:r><w:t>Hello DOCX Document</w:t></w:r></w:p>', 'utf-8');
      const text = processor.extractText(
        fakeDocx,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      );
      expect(text).toContain('Hello DOCX Document');
      expect(text).not.toContain('<w:p>');
    });
  });

  describe('normalizeText', () => {
    it('should convert Windows CRLF to standard LF and collapse redundant whitespace', () => {
      const raw = 'Line 1\r\n\r\n\r\n\r\nLine 2   with   spaces\r\n';
      const normalized = processor.normalizeText(raw);
      expect(normalized).toBe('Line 1\n\nLine 2 with spaces');
    });

    it('should strip non-printable ASCII control characters but keep newlines', () => {
      const raw = 'Normal text \x00\x01\x02\x07 with control chars \n Second line';
      const normalized = processor.normalizeText(raw);
      expect(normalized).toBe('Normal text with control chars \n Second line');
    });

    it('should handle empty or null strings', () => {
      expect(processor.normalizeText('')).toBe('');
    });
  });

  describe('chunkText', () => {
    it('should return a single chunk if text is smaller than chunk size', () => {
      const text = 'Short text document.';
      const chunks = processor.chunkText(text, { chunkSize: 500, overlap: 50 });
      expect(chunks).toHaveLength(1);
      const firstChunk = chunks[0]!;
      expect(firstChunk.chunkIndex).toBe(0);
      expect(firstChunk.content).toBe(text);
      expect(firstChunk.tokenCount).toBeGreaterThan(0);
      expect(firstChunk.metadata.charLength).toBe(text.length);
    });

    it('should split larger text into multiple overlapping chunks', () => {
      const sentences = Array.from(
        { length: 30 },
        (_, i) => `Sentence number ${i} describes the architectural requirements.`,
      );
      const fullText = sentences.join(' ');

      const chunks = processor.chunkText(fullText, { chunkSize: 200, overlap: 40 });
      expect(chunks.length).toBeGreaterThan(1);

      // Verify continuous indexing
      chunks.forEach((chunk, index) => {
        expect(chunk.chunkIndex).toBe(index);
        expect(chunk.content.length).toBeGreaterThan(0);
        expect(chunk.tokenCount).toBeGreaterThan(0);
      });
    });

    it('should return empty array for empty text', () => {
      expect(processor.chunkText('', { chunkSize: 200 })).toEqual([]);
    });
  });

  describe('generateEmbeddingFoundation', () => {
    it('should produce a normalized 1536-dimensional unit vector', () => {
      const vector = processor.generateEmbeddingFoundation('Sample query for semantic search');
      expect(vector).toHaveLength(1536);

      // Verify L2 norm is approximately 1.0
      const normSquared = vector.reduce((sum, v) => sum + v * v, 0);
      expect(Math.sqrt(normSquared)).toBeCloseTo(1.0, 1);
    });

    it('should produce deterministic output for identical input', () => {
      const v1 = processor.generateEmbeddingFoundation('Consistent deterministic vector');
      const v2 = processor.generateEmbeddingFoundation('Consistent deterministic vector');
      expect(v1).toEqual(v2);
    });

    it('should produce different vectors for different inputs', () => {
      const v1 = processor.generateEmbeddingFoundation('Document A');
      const v2 = processor.generateEmbeddingFoundation('Document B');
      expect(v1).not.toEqual(v2);
    });
  });
});
