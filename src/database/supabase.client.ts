import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { config } from '../config';
import { logger } from '../utils/logger';

export interface CodeChunk {
  id?: string;
  repo_name: string;
  repo_url: string;
  file_path: string;
  language: string;
  chunk_type: 'function' | 'class' | 'method' | 'file' | 'block';
  content: string;
  start_line: number;
  end_line: number;
  metadata: {
    name?: string;
    signature?: string;
    docstring?: string;
    commit_hash?: string;
    imports?: string[];
  };
  embedding?: number[];
  indexed_at: string;
}

class SupabaseService {
  private client: SupabaseClient;
  private serviceClient: SupabaseClient;

  constructor() {
    this.client = createClient(
      config.supabaseUrl,
      config.supabaseAnonKey
    );

    this.serviceClient = createClient(
      config.supabaseUrl,
      config.supabaseServiceRoleKey
    );

    logger.info('Supabase client initialized');
  }

  /**
   * Initialize database schema and enable pgvector
   */
  async initializeSchema() {
    try {
      const schema = `
        -- Enable pgvector extension
        CREATE EXTENSION IF NOT EXISTS vector;

        -- Create code_chunks table
        CREATE TABLE IF NOT EXISTS code_chunks (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          repo_name TEXT NOT NULL,
          repo_url TEXT NOT NULL,
          file_path TEXT NOT NULL,
          language TEXT NOT NULL,
          chunk_type TEXT NOT NULL,
          content TEXT NOT NULL,
          start_line INTEGER NOT NULL,
          end_line INTEGER NOT NULL,
          metadata JSONB DEFAULT '{}'::jsonb,
          embedding vector(1536),
          indexed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        -- Create indexes for better performance
        CREATE INDEX IF NOT EXISTS idx_repo_name ON code_chunks(repo_name);
        CREATE INDEX IF NOT EXISTS idx_file_path ON code_chunks(file_path);
        CREATE INDEX IF NOT EXISTS idx_language ON code_chunks(language);
        CREATE INDEX IF NOT EXISTS idx_chunk_type ON code_chunks(chunk_type);
        
        -- Create vector similarity search index (HNSW for fast approximate search)
        CREATE INDEX IF NOT EXISTS idx_embedding ON code_chunks 
        USING hnsw (embedding vector_cosine_ops);

        -- Create function for similarity search
        CREATE OR REPLACE FUNCTION match_code_chunks(
          query_embedding vector(1536),
          match_threshold float DEFAULT 0.7,
          match_count int DEFAULT 10,
          filter_repo text DEFAULT NULL,
          filter_language text DEFAULT NULL
        )
        RETURNS TABLE (
          id UUID,
          repo_name TEXT,
          repo_url TEXT,
          file_path TEXT,
          language TEXT,
          chunk_type TEXT,
          content TEXT,
          start_line INTEGER,
          end_line INTEGER,
          metadata JSONB,
          similarity FLOAT
        )
        LANGUAGE plpgsql
        AS $$
        BEGIN
          RETURN QUERY
          SELECT
            code_chunks.id,
            code_chunks.repo_name,
            code_chunks.repo_url,
            code_chunks.file_path,
            code_chunks.language,
            code_chunks.chunk_type,
            code_chunks.content,
            code_chunks.start_line,
            code_chunks.end_line,
            code_chunks.metadata,
            1 - (code_chunks.embedding <=> query_embedding) AS similarity
          FROM code_chunks
          WHERE 
            (filter_repo IS NULL OR code_chunks.repo_name = filter_repo)
            AND (filter_language IS NULL OR code_chunks.language = filter_language)
            AND 1 - (code_chunks.embedding <=> query_embedding) > match_threshold
          ORDER BY code_chunks.embedding <=> query_embedding
          LIMIT match_count;
        END;
        $$;

        -- Create repositories tracking table
        CREATE TABLE IF NOT EXISTS repositories (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          name TEXT UNIQUE NOT NULL,
          url TEXT NOT NULL,
          provider TEXT NOT NULL DEFAULT 'github', -- 'github' only
          last_indexed_at TIMESTAMP WITH TIME ZONE,
          last_commit_hash TEXT,
          status TEXT DEFAULT 'pending', -- 'pending', 'indexing', 'completed', 'failed'
          error_message TEXT,
          total_chunks INTEGER DEFAULT 0,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_repo_status ON repositories(status);
      `;

      logger.info('Database schema reference logged. Run this SQL in Supabase dashboard.');
      return schema;
    } catch (error) {
      logger.error('Failed to initialize schema', error);
      throw error;
    }
  }

  /**
   * Insert code chunks in batch with detailed error logging
   */
  async insertCodeChunks(chunks: CodeChunk[]) {
    try {
      // Validate chunks before insertion
      const validChunks = chunks.filter(chunk => {
        if (!chunk.content || chunk.content.trim().length === 0) {
          logger.warn(`Skipping empty chunk: ${chunk.repo_name}/${chunk.file_path}`);
          return false;
        }
        return true;
      });

      if (validChunks.length === 0) {
        logger.warn('All chunks are empty, skipping insertion');
        return [];
      }

      const { data, error } = await this.serviceClient
        .from('code_chunks')
        .insert(validChunks)
        .select();

      if (error) {
        logger.error('Supabase insertion error:', {
          code: error.code,
          message: error.message,
          details: error.details,
          hint: error.hint,
          chunkCount: validChunks.length
        });
        throw error;
      }
      return data;
    } catch (error) {
      logger.error('Failed to insert code chunks', {
        error: error,
        chunkCount: chunks.length,
        sampleChunk: chunks[0] ? {
          repo_name: chunks[0].repo_name,
          file_path: chunks[0].file_path,
          content_length: chunks[0].content.length,
          chunk_type: chunks[0].chunk_type
        } : null
      });
      throw error;
    }
  }

  /**
   * Search for similar code chunks using vector similarity
   */
  async searchSimilarChunks(
    queryEmbedding: number[],
    options: {
      matchThreshold?: number;
      matchCount?: number;
      filterRepo?: string;
      filterLanguage?: string;
    } = {}
  ) {
    try {
      const { data, error } = await this.serviceClient.rpc('match_code_chunks', {
        query_embedding: queryEmbedding,
        match_threshold: options.matchThreshold || 0.7,
        match_count: options.matchCount || 10,
        filter_repo: options.filterRepo || null,
        filter_language: options.filterLanguage || null,
      });

      if (error) throw error;
      
      return data;
    } catch (error) {
      logger.error('Failed to search similar chunks', error);
      throw error;
    }
  }

  /**
   * Delete all chunks for a repository with better error handling
   */
  async deleteRepositoryChunks(repoName: string) {
    try {
      const { data: existingChunks, error: countError } = await this.serviceClient
        .from('code_chunks')
        .select('id')
        .eq('repo_name', repoName)
        .limit(1);

      if (countError) {
        logger.warn(`Failed to check existing chunks for ${repoName}:`, countError);
      }

      if (existingChunks && existingChunks.length === 0) {
        logger.info(`No existing chunks found for repository: ${repoName}`);
        return;
      }

      // Delete chunks
      const { error } = await this.serviceClient
        .from('code_chunks')
        .delete()
        .eq('repo_name', repoName);

      if (error) {
        logger.error('Supabase deletion error:', {
          code: error.code,
          message: error.message,
          details: error.details,
          hint: error.hint,
          repoName
        });
        throw error;
      }
      
      logger.info(`Deleted chunks for repository: ${repoName}`);
    } catch (error) {
      logger.error('Failed to delete repository chunks', {
        error: error,
        repoName
      });
      throw error;
    }
  }

  /**
   * Upsert repository metadata
   */
  async upsertRepository(repo: {
    name: string;
    url: string;
    provider: string;
    last_indexed_at?: string;
    last_commit_hash?: string;
    status: string;
    error_message?: string;
    total_chunks?: number;
  }) {
    try {
      const { data, error } = await this.serviceClient
        .from('repositories')
        .upsert(repo, { onConflict: 'name' })
        .select()
        .single();

      if (error) throw error;
      
      return data;
    } catch (error) {
      logger.error('Failed to upsert repository', error);
      throw error;
    }
  }

  /**
   * Get repository by name
   */
  async getRepository(name: string) {
    try {
      const { data, error } = await this.serviceClient
        .from('repositories')
        .select('*')
        .eq('name', name)
        .single();

      if (error && error.code !== 'PGRST116') throw error;
      
      return data;
    } catch (error) {
      logger.error('Failed to get repository', error);
      throw error;
    }
  }

  /**
   * List all repositories
   */
  async listRepositories() {
    try {
      const { data, error } = await this.serviceClient
        .from('repositories')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      
      return data;
    } catch (error) {
      logger.error('Failed to list repositories', error);
      throw error;
    }
  }

  getClient() {
    return this.client;
  }

  getServiceClient() {
    return this.serviceClient;
  }
}

export const supabaseService = new SupabaseService();


