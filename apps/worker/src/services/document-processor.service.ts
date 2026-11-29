import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';

export interface TextChunk {
  chunkIndex: number;
  content: string;
  tokenCount: number;
  metadata: {
    startIndex: number;
    endIndex: number;
    charLength: number;
    tokenCount: number;
  };
}

@Injectable()
export class DocumentProcessorService {
  /**
   * Extract raw text from buffer based on MIME type.
   */
  extractText(buffer: Buffer, mimeType: string): string {
    if (!buffer || buffer.length === 0) {
      return '';
    }

    switch (mimeType) {
      case 'text/plain':
      case 'text/markdown':
      case 'text/csv':
      case 'application/json':
        return buffer.toString('utf-8');

      case 'application/pdf':
        return this.extractFromPdf(buffer);

      case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
        return this.extractFromDocx(buffer);

      default:
        return buffer.toString('utf-8');
    }
  }

  /**
   * Normalize text by removing control characters, standardizing newlines,
   * and collapsing redundant whitespace.
   */
  normalizeText(raw: string): string {
    if (!raw) return '';

    const sanitized = Array.from(raw)
      .filter((char) => {
        const code = char.charCodeAt(0);
        return code === 9 || code === 10 || code === 13 || (code >= 32 && code !== 127);
      })
      .join('');

    return (
      sanitized
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        // Collapse 3+ newlines into 2
        .replace(/\n{3,}/g, '\n\n')
        // Collapse spaces/tabs on lines
        .replace(/[ \t]+/g, ' ')
        .trim()
    );
  }

  /**
   * Chunk text with target length and sliding overlap.
   */
  chunkText(text: string, options: { chunkSize?: number; overlap?: number } = {}): TextChunk[] {
    const chunkSize = options.chunkSize ?? 500;
    const overlap = options.overlap ?? 100;

    if (!text || text.length === 0) {
      return [];
    }

    if (text.length <= chunkSize) {
      const tokenCount = this.estimateTokens(text);
      return [
        {
          chunkIndex: 0,
          content: text,
          tokenCount,
          metadata: {
            startIndex: 0,
            endIndex: text.length,
            charLength: text.length,
            tokenCount,
          },
        },
      ];
    }

    const chunks: TextChunk[] = [];
    let startIndex = 0;
    let chunkIndex = 0;

    while (startIndex < text.length) {
      let endIndex = Math.min(startIndex + chunkSize, text.length);

      // If not at the end of the text, try to break at sentence or word boundary
      if (endIndex < text.length) {
        const slice = text.slice(startIndex, endIndex);
        const lastSentenceEnd = Math.max(
          slice.lastIndexOf('. '),
          slice.lastIndexOf('!\n'),
          slice.lastIndexOf('?\n'),
          slice.lastIndexOf('\n\n'),
        );

        if (lastSentenceEnd > chunkSize * 0.5) {
          endIndex = startIndex + lastSentenceEnd + 1;
        } else {
          const lastSpace = slice.lastIndexOf(' ');
          if (lastSpace > chunkSize * 0.6) {
            endIndex = startIndex + lastSpace;
          }
        }
      }

      const chunkContent = text.slice(startIndex, endIndex).trim();
      if (chunkContent.length > 0) {
        const tokenCount = this.estimateTokens(chunkContent);
        chunks.push({
          chunkIndex,
          content: chunkContent,
          tokenCount,
          metadata: {
            startIndex,
            endIndex,
            charLength: chunkContent.length,
            tokenCount,
          },
        });
        chunkIndex++;
      }

      if (endIndex >= text.length) {
        break;
      }

      // Step forward by (chunkSize - overlap), ensuring positive progress
      startIndex = Math.max(startIndex + 1, endIndex - overlap);
    }

    return chunks;
  }

  /**
   * Generate an embedding vector foundation (1536-dimensional unit vector).
   * Generates a deterministic unit vector based on content hash.
   */
  generateEmbeddingFoundation(content: string, dimensions = 1536): number[] {
    const hash = createHash('sha256').update(content).digest();
    const vector = new Array<number>(dimensions);

    let sumSquares = 0;
    for (let i = 0; i < dimensions; i++) {
      const byte = hash[i % hash.length] ?? 0;
      const seed = Math.sin(i * 1337.0 + byte);
      vector[i] = seed;
      sumSquares += seed * seed;
    }

    // Normalize to unit length (L2 norm)
    const norm = Math.sqrt(sumSquares) || 1;
    for (let i = 0; i < dimensions; i++) {
      vector[i] = Number(((vector[i] ?? 0) / norm).toFixed(6));
    }

    return vector;
  }

  /**
   * Fast token count approximation (~4 chars per token).
   */
  estimateTokens(text: string): number {
    if (!text) return 0;
    return Math.max(1, Math.ceil(text.length / 4));
  }

  private extractFromPdf(buffer: Buffer): string {
    const raw = buffer.toString('binary');
    // Extract plain strings inside parentheses e.g. (Hello World) Tj
    const textMatches: string[] = [];
    const textRegex = /\(([^)]+)\)\s*(?:Tj|TJ|'|")/g;
    let match: RegExpExecArray | null;

    while ((match = textRegex.exec(raw)) !== null) {
      if (match[1]) {
        textMatches.push(match[1]);
      }
    }

    if (textMatches.length > 0) {
      return textMatches.join(' ');
    }

    // Fallback: extract printable ASCII sequences >= 4 chars
    const asciiMatches = raw.match(/[\x20-\x7E]{4,}/g);
    if (asciiMatches && asciiMatches.length > 0) {
      return asciiMatches.join(' ');
    }

    return buffer.toString('utf-8');
  }

  private extractFromDocx(buffer: Buffer): string {
    const raw = buffer.toString('utf-8');
    // Strip XML tags if present
    const stripped = raw.replace(/<[^>]+>/g, ' ');
    const printable = stripped.match(/[\x20-\x7E\t\n]{2,}/g);
    if (printable && printable.length > 0) {
      return printable.join(' ');
    }
    return raw;
  }
}
