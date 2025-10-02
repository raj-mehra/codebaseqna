import { encoding_for_model } from 'tiktoken';
import { config } from '../config';
import { logger } from './logger';

export class TokenUtils {
  private encoder: any;

  constructor() {
    try {
      this.encoder = encoding_for_model(config.llmModel as any);
      logger.info('Token encoder initialized');
    } catch (error) {
      logger.warn('Failed to initialize token encoder for model, using cl100k_base', error);
      // Fallback to cl100k_base encoding (used by GPT-4)
      this.encoder = encoding_for_model('gpt-4' as any);
    }
  }

  /**
   * Count tokens in a text string
   */
  countTokens(text: string): number {
    try {
      return this.encoder.encode(text).length;
    } catch (error) {
      logger.error('Failed to count tokens', error);
      return Math.ceil(text.length / 4);
    }
  }

  /**
   * Truncate text to fit within token limit
   */
  truncateToTokenLimit(text: string, maxTokens: number): string {
    const tokens = this.encoder.encode(text);
    
    if (tokens.length <= maxTokens) {
      return text;
    }

    // Truncate to maxTokens and decode back to text
    const truncatedTokens = tokens.slice(0, maxTokens);
    return this.encoder.decode(truncatedTokens);
  }

  /**
   * Split text into chunks that fit within token limit
   */
  splitIntoChunks(text: string, maxTokensPerChunk: number): string[] {
    const tokens = this.encoder.encode(text);
    const chunks: string[] = [];

    for (let i = 0; i < tokens.length; i += maxTokensPerChunk) {
      const chunkTokens = tokens.slice(i, i + maxTokensPerChunk);
      const chunkText = this.encoder.decode(chunkTokens);
      chunks.push(chunkText);
    }

    return chunks;
  }

  /**
   * Calculate context size for LLM with safety margin
   */
  calculateMaxContextTokens(): number {
    // GPT-4 has 8192 context limit, but we need to reserve space for:
    // - System prompt (~200 tokens)
    // - User question (~100 tokens)
    // - Response tokens (~1500 tokens)
    // - Safety margin (~500 tokens)
    const totalLimit = 8192;
    const reservedTokens = 200 + 100 + 1500 + 500; // 2300 tokens reserved
    return totalLimit - reservedTokens; // ~5900 tokens for context
  }

  /**
   * Validate if text fits within token limit
   */
  validateTokenLimit(text: string, maxTokens: number): { fits: boolean; tokenCount: number } {
    const tokenCount = this.countTokens(text);
    return {
      fits: tokenCount <= maxTokens,
      tokenCount
    };
  }
}

export const tokenUtils = new TokenUtils();
