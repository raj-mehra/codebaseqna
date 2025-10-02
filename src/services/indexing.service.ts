import PQueue from 'p-queue';
import { config } from '../config';
import { logger } from '../utils/logger';
import { githubService } from './github.service';
import { parserService } from './parser.service';
import { embeddingService } from './embedding.service';
import { supabaseService, CodeChunk } from '../database/supabase.client';
import path from 'path';

export interface IndexingProgress {
  repoName: string;
  status: 'pending' | 'cloning' | 'parsing' | 'embedding' | 'storing' | 'completed' | 'failed';
  progress: number;
  totalFiles?: number;
  processedFiles?: number;
  totalChunks?: number;
  error?: string;
}

export class IndexingService {
  private queue: PQueue;
  private progressMap: Map<string, IndexingProgress>;

  constructor() {
    this.queue = new PQueue({ concurrency: config.maxConcurrentRepos });
    this.progressMap = new Map();
  }

  /**
   * Index a single repository with production-ready error handling
   */
  async indexRepository(repoUrl: string, repoName: string): Promise<void> {
    let currentStep = 'initialization';
    
    try {
      this.updateProgress(repoName, {
        repoName,
        status: 'pending',
        progress: 0,
      });

      logger.info(`Starting indexing for repository: ${repoName}`);

      // Step 1: Update repository status in database
      currentStep = 'database_setup';
      await this.executeWithRetry(
        () => supabaseService.upsertRepository({
          name: repoName,
          url: repoUrl,
          provider: 'github',
          status: 'indexing',
        }),
        'Failed to update repository status in database'
      );

      // Step 2: Clone repository
      currentStep = 'cloning';
      this.updateProgress(repoName, { status: 'cloning', progress: 10 });
      
      const repoPath = await this.executeWithRetry(
        () => githubService.cloneRepository(repoUrl, repoName),
        'Failed to clone repository'
      );
      
      const commitHash = await this.executeWithRetry(
        () => githubService.getLatestCommitHash(repoPath),
        'Failed to get commit hash'
      );

      // Step 3: Get all code files
      currentStep = 'file_discovery';
      this.updateProgress(repoName, { status: 'parsing', progress: 20 });
      
      const codeFiles = await this.executeWithRetry(
        () => parserService.getCodeFiles(repoPath),
        'Failed to discover code files'
      );
      
      logger.info(`Found ${codeFiles.length} code files in ${repoName}`);

      if (codeFiles.length === 0) {
        throw new Error('No code files found in repository');
      }

      this.updateProgress(repoName, {
        totalFiles: codeFiles.length,
        processedFiles: 0,
      });

      // Step 4: Parse files and extract chunks
      currentStep = 'parsing';
      const allChunks: Array<CodeChunk & { textForEmbedding: string }> = [];
      let processedFiles = 0;
      let parseErrors = 0;

      for (const filePath of codeFiles) {
        try {
          const relativePath = path.relative(repoPath, filePath);
          const language = parserService.detectLanguage(filePath) || 'unknown';
          
          const chunks = await parserService.parseFile(filePath);

          for (const chunk of chunks) {
            // Validate chunk before processing
            if (!chunk.content || chunk.content.trim().length === 0) {
              logger.warn(`Skipping empty chunk in ${relativePath}`);
              continue;
            }

            const textForEmbedding = embeddingService.prepareTextForEmbedding({
              content: chunk.content,
              metadata: chunk.metadata,
              chunkType: chunk.chunkType,
              filePath: relativePath,
            });

            allChunks.push({
              repo_name: repoName,
              repo_url: repoUrl,
              file_path: relativePath,
              language,
              chunk_type: chunk.chunkType,
              content: chunk.content,
              start_line: chunk.startLine,
              end_line: chunk.endLine,
              metadata: {
                ...chunk.metadata,
                commit_hash: commitHash,
              },
              indexed_at: new Date().toISOString(),
              textForEmbedding,
            });
          }

          processedFiles++;
          const progress = 20 + Math.floor((processedFiles / codeFiles.length) * 30);
          this.updateProgress(repoName, {
            processedFiles,
            progress,
          });
        } catch (error) {
          parseErrors++;
          logger.error(`Failed to parse file: ${filePath}`, error);
          
          // If too many files fail to parse, stop the indexing
          if (parseErrors > codeFiles.length * 0.1) { // More than 10% failure rate
            throw new Error(`Too many files failed to parse (${parseErrors}/${codeFiles.length}). Stopping indexing.`);
          }
        }
      }

      logger.info(`Extracted ${allChunks.length} code chunks from ${repoName} (${parseErrors} parse errors)`);

      if (allChunks.length === 0) {
        throw new Error('No valid code chunks extracted from repository');
      }

      // Step 5: Generate embeddings
      currentStep = 'embedding';
      this.updateProgress(repoName, {
        status: 'embedding',
        progress: 50,
        totalChunks: allChunks.length,
      });

      const textsForEmbedding = allChunks.map((chunk) => chunk.textForEmbedding);
      
      // Try to generate embeddings with multiple strategies
      let embeddings: number[][];
      try {
        embeddings = await this.executeWithRetry(
          () => this.generateEmbeddingsWithRetry(textsForEmbedding),
          'Failed to generate embeddings'
        );
      } catch (error) {
        logger.error('Primary embedding generation failed, trying fallback strategy:', error);
        
        // Fallback: Try with smaller batches and sequential processing
        embeddings = await this.generateEmbeddingsFallback(textsForEmbedding);
      }

      // Validate embeddings
      if (embeddings.length !== allChunks.length) {
        throw new Error(`Embedding count mismatch: expected ${allChunks.length}, got ${embeddings.length}`);
      }
      
      // Validate that no embeddings are empty
      const emptyEmbeddings = embeddings.filter(emb => !emb || emb.length === 0);
      if (emptyEmbeddings.length > 0) {
        throw new Error(`Found ${emptyEmbeddings.length} empty embeddings. Indexing cannot continue.`);
      }

      // Attach embeddings to chunks
      allChunks.forEach((chunk, index) => {
        chunk.embedding = embeddings[index];
        // Remove temporary field
        delete (chunk as any).textForEmbedding;
      });

      // Step 6: Database operations
      currentStep = 'database_cleanup';
      this.updateProgress(repoName, {
        status: 'storing',
        progress: 80,
      });

      // Delete old chunks for this repo (if re-indexing)
      await this.executeWithRetry(
        () => supabaseService.deleteRepositoryChunks(repoName),
        'Failed to delete old repository chunks'
      );

      // Step 7: Store chunks
      currentStep = 'storing';
      const storageResult = await this.storeChunks(allChunks, repoName);
      
      if (!storageResult.success) {
        throw new Error(`Failed to store chunks: ${storageResult.error}`);
      }

      // Step 8: Update repository metadata
      currentStep = 'finalization';
      await this.executeWithRetry(
        () => supabaseService.upsertRepository({
          name: repoName,
          url: repoUrl,
          provider: 'github',
          status: 'completed',
          last_indexed_at: new Date().toISOString(),
          last_commit_hash: commitHash,
          total_chunks: allChunks.length,
        }),
        'Failed to update repository metadata'
      );

      this.updateProgress(repoName, {
        status: 'completed',
        progress: 100,
      });

      logger.info(`Successfully indexed repository: ${repoName} (${allChunks.length} chunks)`);
    } catch (error) {
      logger.error(`Failed to index repository: ${repoName} at step: ${currentStep}`, error);

      const errorMessage = error instanceof Error ? error.message : 'Unknown error';

      // Update repository status to failed
      try {
        await supabaseService.upsertRepository({
          name: repoName,
          url: repoUrl,
          provider: 'github',
          status: 'failed',
          error_message: `${currentStep}: ${errorMessage}`,
        });
      } catch (updateError) {
        logger.error('Failed to update repository status to failed', updateError);
      }

      this.updateProgress(repoName, {
        status: 'failed',
        error: `${currentStep}: ${errorMessage}`,
      });

      throw error;
    }
  }

  /**
   * Index multiple repositories
   */
  async indexRepositories(repos: Array<{ name: string; url: string }>): Promise<void> {
    logger.info(`Queueing ${repos.length} repositories for indexing`);

    const promises = repos.map((repo) =>
      this.queue.add(() => this.indexRepository(repo.url, repo.name))
    );

    await Promise.allSettled(promises);

    logger.info('Batch indexing completed');
  }

  /**
   * Index all repositories in GitHub organization
   */
  async indexOrganization(org?: string): Promise<void> {
    try {
      logger.info(`Indexing all repositories in organization: ${org || config.githubOrg}`);

      const repos = await githubService.listOrgRepositories(org);
      
      await this.indexRepositories(
        repos.map((repo) => ({
          name: repo.name,
          url: repo.cloneUrl,
        }))
      );

      logger.info('Organization indexing completed');
    } catch (error) {
      logger.error('Failed to index organization', error);
      throw error;
    }
  }

  /**
   * Re-index a repository if it has changed
   */
  async reindexIfChanged(repoName: string): Promise<boolean> {
    try {
      const repo = await supabaseService.getRepository(repoName);
      
      if (!repo) {
        logger.info(`Repository ${repoName} not found in database, full index required`);
        return false;
      }

      const repoPath = path.join(config.reposDir, repoName);
      const currentHash = await githubService.getLatestCommitHash(repoPath);

      if (currentHash === repo.last_commit_hash) {
        logger.info(`Repository ${repoName} is up to date`);
        return false;
      }

      logger.info(`Repository ${repoName} has changes, re-indexing...`);
      await this.indexRepository(repo.url, repoName);
      return true;
    } catch (error) {
      logger.error(`Failed to check if repository changed: ${repoName}`, error);
      throw error;
    }
  }

  /**
   * Get indexing progress for a repository
   */
  getProgress(repoName: string): IndexingProgress | undefined {
    return this.progressMap.get(repoName);
  }

  /**
   * Get all indexing progress
   */
  getAllProgress(): IndexingProgress[] {
    return Array.from(this.progressMap.values());
  }

  /**
   * Update progress for a repository
   */
  private updateProgress(repoName: string, update: Partial<IndexingProgress>) {
    const current = this.progressMap.get(repoName) || {
      repoName,
      status: 'pending',
      progress: 0,
    };

    this.progressMap.set(repoName, { ...current, ...update });
  }

  /**
   * Execute operation with retry logic
   */
  private async executeWithRetry<T>(
    operation: () => Promise<T>,
    errorMessage: string,
    maxRetries: number = 3
  ): Promise<T> {
    let lastError: Error | null = null;
    
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        return await operation();
      } catch (error) {
        lastError = error as Error;
        logger.warn(`${errorMessage} (attempt ${attempt}/${maxRetries}):`, error);
        
        if (attempt < maxRetries) {
          const delay = Math.min(1000 * Math.pow(2, attempt - 1), 10000);
          logger.info(`Retrying in ${delay}ms...`);
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }
    }
    
    throw new Error(`${errorMessage} after ${maxRetries} attempts: ${lastError?.message || 'Unknown error'}`);
  }

  /**
   * Store chunks
   */
  private async storeChunks(
    chunks: Array<CodeChunk & { textForEmbedding?: string }>,
    repoName: string
  ): Promise<{ success: boolean; error?: string; storedCount: number }> {
    const batchSize = 50;
    let successfullyStored = 0;
    let failedChunks: string[] = [];
    
    for (let i = 0; i < chunks.length; i += batchSize) {
      const batch = chunks.slice(i, i + batchSize);
      const batchNumber = Math.floor(i / batchSize) + 1;
      
      try {
        // Try batch insertion first
        await supabaseService.insertCodeChunks(batch);
        successfullyStored += batch.length;
        
        const progress = 80 + Math.floor((successfullyStored / chunks.length) * 20);
        this.updateProgress(repoName, { progress });
        
        logger.info(`Stored batch ${batchNumber}: ${batch.length} chunks (${successfullyStored}/${chunks.length} total)`);
      } catch (error) {
        logger.error(`Batch ${batchNumber} failed, storing chunks individually:`, error);
        
        // If batch fails, store each chunk individually
        let batchSuccessCount = 0;
        for (let j = 0; j < batch.length; j++) {
          const chunk = batch[j];
          try {
            await supabaseService.insertCodeChunks([chunk]);
            batchSuccessCount++;
            successfullyStored++;
          } catch (individualError) {
            logger.error(`Failed to store individual chunk ${i + j + 1}:`, individualError);
            failedChunks.push(`${chunk.file_path}:${chunk.start_line}-${chunk.end_line}`);
          }
        }
        
        const progress = 80 + Math.floor((successfullyStored / chunks.length) * 20);
        this.updateProgress(repoName, { progress });
        
        logger.info(`Stored ${batchSuccessCount}/${batch.length} chunks individually from failed batch ${batchNumber} (${successfullyStored}/${chunks.length} total)`);
      }
    }
    
    // Check if we have any failed chunks
    if (failedChunks.length > 0) {
      const errorMessage = `Failed to store ${failedChunks.length} chunks: ${failedChunks.slice(0, 5).join(', ')}${failedChunks.length > 5 ? '...' : ''}`;
      return { success: false, error: errorMessage, storedCount: successfullyStored };
    }
    
    logger.info(`Successfully stored all ${chunks.length} chunks`);
    return { success: true, storedCount: successfullyStored };
  }

  /**
   * Fallback embedding generation with sequential processing
   */
  private async generateEmbeddingsFallback(texts: string[]): Promise<number[][]> {
    logger.info(`Using fallback embedding strategy for ${texts.length} texts`);
    
    const embeddings: number[][] = [];
    const batchSize = 10; 
    const delayBetweenBatches = 2000; // 2 second delay between batches
    
    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize);
      
      try {
        logger.info(`Processing fallback batch ${Math.floor(i / batchSize) + 1}/${Math.ceil(texts.length / batchSize)}`);
        
        const batchEmbeddings = await embeddingService.generateEmbeddingsBatch(batch);
        embeddings.push(...batchEmbeddings);
        
        // Add delay between batches to avoid rate limits
        if (i + batchSize < texts.length) {
          await new Promise(resolve => setTimeout(resolve, delayBetweenBatches));
        }
      } catch (error) {
        logger.error(`Fallback batch failed:`, error);
        throw new Error(`Fallback embedding generation failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }
    }
    
    logger.info(`Fallback embedding generation completed: ${embeddings.length} embeddings`);
    return embeddings;
  }

  /**
   * Generate embeddings with retry for rate limits and API errors
   */
  private async generateEmbeddingsWithRetry(texts: string[], maxRetries: number = 5): Promise<number[][]> {
    let lastError: Error | null = null;
    
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        logger.info(`Generating embeddings for ${texts.length} texts (attempt ${attempt}/${maxRetries})`);
        const startTime = Date.now();
        
        const embeddings = await embeddingService.generateEmbeddingsBatch(texts);
        
        const duration = Date.now() - startTime;
        logger.info(`Generated ${embeddings.length} embeddings in ${Math.round(duration / 1000)}s`);
        
        return embeddings;
      } catch (error) {
        lastError = error as Error;
        logger.warn(`Embedding generation attempt ${attempt} failed:`, error);
        
        if (attempt < maxRetries) {
          // Calculate exponential backoff delay with jitter
          const baseDelay = Math.min(2000 * Math.pow(2, attempt - 1), 30000); // Max 30 seconds
          const jitter = Math.random() * 1000; // Add up to 1 second of jitter
          const delay = baseDelay + jitter;
          
          logger.info(`Retrying in ${Math.round(delay)}ms...`);
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }
    }
    
    // If all retries failed, update progress with error
    const errorMessage = lastError?.message || 'Unknown error';
    logger.error('All embedding generation attempts failed', lastError);
    throw new Error(`Failed to generate embeddings after ${maxRetries} attempts: ${errorMessage}`);
  }
}

export const indexingService = new IndexingService();


