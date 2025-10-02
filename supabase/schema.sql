-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Drop existing tables and functions if they exist
DROP FUNCTION IF EXISTS match_code_chunks CASCADE;
DROP FUNCTION IF EXISTS search_code_by_text CASCADE;
DROP VIEW IF EXISTS repository_stats CASCADE;
DROP TABLE IF EXISTS code_chunks CASCADE;
DROP TABLE IF EXISTS repositories CASCADE;

-- Create code_chunks table
CREATE TABLE code_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  repo_name TEXT NOT NULL,
  repo_url TEXT NOT NULL,
  file_path TEXT NOT NULL,
  language TEXT NOT NULL,
  chunk_type TEXT NOT NULL CHECK (chunk_type IN ('function', 'class', 'method', 'file', 'block')),
  content TEXT NOT NULL,
  start_line INTEGER NOT NULL,
  end_line INTEGER NOT NULL,
  metadata JSONB DEFAULT '{}'::jsonb,
  embedding vector(1536),
  indexed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create repositories table
CREATE TABLE repositories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT UNIQUE NOT NULL,
  url TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'github' CHECK (provider = 'github'),
  last_indexed_at TIMESTAMP WITH TIME ZONE,
  last_commit_hash TEXT,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'indexing', 'completed', 'failed')),
  error_message TEXT,
  total_chunks INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create indexes for performance
CREATE INDEX idx_code_chunks_repo_name ON code_chunks(repo_name);
CREATE INDEX idx_code_chunks_file_path ON code_chunks(file_path);
CREATE INDEX idx_code_chunks_language ON code_chunks(language);
CREATE INDEX idx_code_chunks_chunk_type ON code_chunks(chunk_type);
CREATE INDEX idx_code_chunks_indexed_at ON code_chunks(indexed_at DESC);
CREATE INDEX idx_repositories_status ON repositories(status);
CREATE INDEX idx_repositories_provider ON repositories(provider);
CREATE INDEX idx_repositories_created_at ON repositories(created_at DESC);

-- Create vector similarity search index
CREATE INDEX idx_code_chunks_embedding ON code_chunks 
USING hnsw (embedding vector_cosine_ops);

-- Create full-text search index
CREATE INDEX idx_code_chunks_content_gin ON code_chunks 
USING gin(to_tsvector('english', content));

CREATE INDEX idx_code_chunks_metadata_gin ON code_chunks 
USING gin(metadata);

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
    AND code_chunks.embedding IS NOT NULL
    AND 1 - (code_chunks.embedding <=> query_embedding) > match_threshold
  ORDER BY code_chunks.embedding <=> query_embedding
  LIMIT match_count;
END;
$$;

CREATE OR REPLACE FUNCTION search_code_by_text(
  filter text DEFAULT NULL,
  match_count int DEFAULT 10,
  query_embedding vector(1536) DEFAULT NULL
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
  IF query_embedding IS NOT NULL THEN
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
      (filter IS NULL OR code_chunks.repo_name ILIKE '%' || filter || '%' OR code_chunks.content ILIKE '%' || filter || '%')
      AND code_chunks.embedding IS NOT NULL
      AND 1 - (code_chunks.embedding <=> query_embedding) > 0.3
    ORDER BY code_chunks.embedding <=> query_embedding
    LIMIT match_count;
  ELSE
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
      CASE 
        WHEN filter IS NULL THEN 1.0
        ELSE ts_rank(to_tsvector('english', code_chunks.content), plainto_tsquery('english', filter))
      END AS similarity
    FROM code_chunks
    WHERE 
      (filter IS NULL OR 
       code_chunks.repo_name ILIKE '%' || filter || '%' OR 
       code_chunks.content ILIKE '%' || filter || '%' OR
       to_tsvector('english', code_chunks.content) @@ plainto_tsquery('english', filter))
    ORDER BY similarity DESC
    LIMIT match_count;
  END IF;
END;
$$;

-- Create repository statistics view
CREATE VIEW repository_stats AS
SELECT 
  r.id,
  r.name,
  r.url,
  r.provider,
  r.status,
  r.last_indexed_at,
  r.total_chunks,
  COUNT(DISTINCT c.file_path) as total_files,
  COUNT(DISTINCT c.language) as languages_count,
  r.created_at,
  r.updated_at
FROM repositories r
LEFT JOIN code_chunks c ON r.name = c.repo_name
GROUP BY r.id, r.name, r.url, r.provider, r.status, r.last_indexed_at, r.total_chunks, r.created_at, r.updated_at;

-- Create function to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Create triggers for updated_at
CREATE TRIGGER update_code_chunks_updated_at
  BEFORE UPDATE ON code_chunks
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_repositories_updated_at
  BEFORE UPDATE ON repositories
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- Grant permissions
GRANT ALL ON code_chunks TO service_role;
GRANT ALL ON repositories TO service_role;
GRANT ALL ON repository_stats TO service_role;
GRANT EXECUTE ON FUNCTION match_code_chunks TO service_role;
GRANT EXECUTE ON FUNCTION search_code_by_text TO service_role;

-- For authenticated users
GRANT SELECT ON code_chunks TO authenticated;
GRANT SELECT ON repositories TO authenticated;
GRANT SELECT ON repository_stats TO authenticated;
GRANT EXECUTE ON FUNCTION match_code_chunks TO authenticated;
GRANT EXECUTE ON FUNCTION search_code_by_text TO authenticated;

COMMENT ON TABLE code_chunks IS 'Stores indexed code chunks with vector embeddings for semantic search';
COMMENT ON TABLE repositories IS 'Tracks repository indexing status and metadata';
COMMENT ON FUNCTION match_code_chunks IS 'Main semantic search function used by the application';
COMMENT ON FUNCTION search_code_by_text IS 'n8n-compatible alias for match_code_chunks';
COMMENT ON VIEW repository_stats IS 'Provides statistics about indexed repositories';
