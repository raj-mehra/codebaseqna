import OpenAI from 'openai';
import { config } from '../config';
import { logger } from '../utils/logger';
import { tokenUtils } from '../utils/token.utils';

export class EmbeddingService {
  private openai: OpenAI;

  constructor() {
    this.openai = new OpenAI({
      apiKey: config.openaiApiKey,
    });

    logger.info('OpenAI client initialized');
  }

  /**
   * Generate embeddings for a single text
   */
  async generateEmbedding(text: string): Promise<number[]> {
    try {
      const tokenCount = tokenUtils.countTokens(text);
      if (tokenCount > 8192) {
        logger.warn(`Text too large for embedding: ${tokenCount} tokens, truncating`);
        text = tokenUtils.truncateToTokenLimit(text, 8192);
      }

      const response = await this.openai.embeddings.create({
        model: config.embeddingModel,
        input: text,
      });

      return response.data[0].embedding;
    } catch (error) {
      logger.error('Failed to generate embedding', error);
      if (error instanceof Error) {
        if (error.message.includes('rate_limit_exceeded')) {
          throw new Error('Rate limit exceeded. Please try again in a few minutes.');
        } else if (error.message.includes('insufficient_quota')) {
          throw new Error('API quota exceeded. Please check your OpenAI account.');
        } else if (error.message.includes('invalid_api_key')) {
          throw new Error('Invalid API key. Please check your OpenAI configuration.');
        }
      }
      
      throw error;
    }
  }

  /**
   * Generate embeddings for multiple texts in batch with parallel processing
   */
  async generateEmbeddingsBatch(texts: string[]): Promise<number[][]> {
    try {
      const processedTexts = texts.map((text, index) => {
        if (!text || text.trim().length === 0) {
          logger.warn(`Skipping empty text at index ${index}`);
          return null;
        }
        
        const cleanedText = text.trim();
        const tokenCount = tokenUtils.countTokens(cleanedText);
        
        if (tokenCount > 8192) {
          logger.warn(`Text too large for embedding: ${tokenCount} tokens, truncating`);
          return tokenUtils.truncateToTokenLimit(cleanedText, 8192);
        }
        
        return cleanedText;
      });

      const validTexts: string[] = [];
      const validIndices: number[] = [];
      
      processedTexts.forEach((text, index) => {
        if (text !== null) {
          validTexts.push(text);
          validIndices.push(index);
        }
      });

      logger.info(`Processing ${validTexts.length} valid texts out of ${texts.length} total`);

      // Process in parallel batches to respect rate limits
      const batchSize = 25;
      const concurrency = 2;
      const embeddings: number[][] = new Array(texts.length).fill([]);
      
      for (let i = 0; i < validTexts.length; i += batchSize * concurrency) {
        const batchPromises: Promise<{ embeddings: number[][], indices: number[] }>[] = [];
        
        // Create parallel batches
        for (let j = 0; j < concurrency && (i + j * batchSize) < validTexts.length; j++) {
          const batchStart = i + j * batchSize;
          const batchEnd = Math.min(batchStart + batchSize, validTexts.length);
          const batchTexts = validTexts.slice(batchStart, batchEnd);
          const batchIndices = validIndices.slice(batchStart, batchEnd);
          
          batchPromises.push(this.processBatchWithRetry(batchTexts, batchIndices));
        }
        
        // Wait for all parallel batches to complete
        const results = await Promise.allSettled(batchPromises);
        
        // Check for any failed batches
        const failedBatches: number[] = [];
        results.forEach((result, index) => {
          if (result.status === 'rejected') {
            failedBatches.push(index);
            logger.error(`Batch ${index + 1} failed:`, result.reason);
          }
        });
        
        if (failedBatches.length > 0) {
          throw new Error(`Failed to process ${failedBatches.length} batches: ${failedBatches.join(', ')}`);
        }

        results.forEach((result) => {
          if (result.status === 'fulfilled') {
            result.value.embeddings.forEach((embedding, idx) => {
              embeddings[result.value.indices[idx]] = embedding;
            });
          }
        });
        const processed = Math.min(i + batchSize * concurrency, validTexts.length);
        logger.info(`Generated embeddings for ${processed}/${validTexts.length} texts`);
      }

      return embeddings;
    } catch (error) {
      logger.error('Failed to generate embeddings batch', error);
      if (error instanceof Error) {
        if (error.message.includes('rate_limit_exceeded')) {
          throw new Error('Rate limit exceeded. Please try again in a few minutes.');
        } else if (error.message.includes('insufficient_quota')) {
          throw new Error('API quota exceeded. Please check your OpenAI account.');
        } else if (error.message.includes('invalid_api_key')) {
          throw new Error('Invalid API key. Please check your OpenAI configuration.');
        }
      }
      
      throw error;
    }
  }

  /**
   * Process a batch of texts with retry logic
   */
  private async processBatchWithRetry(texts: string[], indices: number[], maxRetries: number = 3): Promise<{ embeddings: number[][], indices: number[] }> {
    let lastError: Error | null = null;
    
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const response = await this.openai.embeddings.create({
          model: config.embeddingModel,
          input: texts,
        });

        const embeddings = response.data.map(item => item.embedding);
        
        return { embeddings, indices };
      } catch (error) {
        lastError = error as Error;
        logger.warn(`Batch processing attempt ${attempt} failed:`, error);
        if (error instanceof Error) {
          if (error.message.includes('rate_limit_exceeded')) {
            logger.warn('Rate limit exceeded, using longer backoff');
            const delay = Math.min(30000 * Math.pow(2, attempt - 1), 60000);
            if (attempt < maxRetries) {
              logger.info(`Rate limited, retrying in ${Math.round(delay / 1000)}s...`);
              await new Promise(resolve => setTimeout(resolve, delay));
              continue;
            }
          } else if (error.message.includes('timeout') || error.message.includes('network')) {
            logger.warn('Network/timeout error, using moderate backoff');
            const delay = Math.min(5000 * Math.pow(2, attempt - 1), 60000);
            if (attempt < maxRetries) {
              logger.info(`Network error, retrying in ${Math.round(delay / 1000)}s...`);
              await new Promise(resolve => setTimeout(resolve, delay));
              continue;
            }
          }
        }
        
        if (attempt < maxRetries) {
          const delay = Math.min(2000 * Math.pow(2, attempt - 1) + Math.random() * 1000, 10000);
          logger.info(`Retrying batch in ${Math.round(delay)}ms...`);
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }
    }
    logger.error('All batch processing attempts failed', lastError);
    throw new Error(`Failed to process batch after ${maxRetries} attempts: ${lastError?.message || 'Unknown error'}`);
  }

  /**
   * Prepare text for embedding (includes context)
   */
  prepareTextForEmbedding(chunk: {
    content: string;
    metadata: {
      name?: string;
      signature?: string;
      docstring?: string;
    };
    chunkType: string;
    filePath: string;
  }): string {
    const parts: string[] = [];
    parts.push(`File: ${chunk.filePath}`);
    parts.push(`Type: ${chunk.chunkType}`);
    if (chunk.metadata.name) {
      parts.push(`Name: ${chunk.metadata.name}`);
    }
    if (chunk.metadata.signature) {
      parts.push(`Signature: ${chunk.metadata.signature}`);
    }
    if (chunk.metadata.docstring) {
      parts.push(`Documentation: ${chunk.metadata.docstring}`);
    }
    parts.push(`\nCode:\n${chunk.content}`);

    return parts.join('\n');
  }
}

export const embeddingService = new EmbeddingService();


