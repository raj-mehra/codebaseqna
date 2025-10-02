import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const configSchema = z.object({
  // Server
  port: z.number().default(3000),
  nodeEnv: z.enum(['development', 'production', 'test']).default('development'),
  logLevel: z.string().default('info'),

  // Supabase
  supabaseUrl: z.string(),
  supabaseAnonKey: z.string(),
  supabaseServiceRoleKey: z.string(),

  // OpenAI
  openaiApiKey: z.string(),
  embeddingModel: z.string().default('text-embedding-3-small'),
  llmModel: z.string().default('gpt-5'),

  // GitHub
  githubToken: z.string().optional(),
  githubOrg: z.string().optional(),

  // Storage
  reposDir: z.string().default('./repos'),

  // Indexing
  maxConcurrentRepos: z.number().default(3),
  chunkSize: z.number().default(1500),
  chunkOverlap: z.number().default(200),
  maxFileSizeKb: z.number().default(5000), // 5MB default
  skipTestFiles: z.boolean().default(true), // Skip test files by default
});

export type Config = z.infer<typeof configSchema>;

function loadConfig(): Config {
  const rawConfig = {
    port: Number(process.env.PORT) || 3000,
    nodeEnv: process.env.NODE_ENV || 'development',
    logLevel: process.env.LOG_LEVEL || 'info',
    
    supabaseUrl: process.env.SUPABASE_URL || '',
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || '',
    supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    
    openaiApiKey: process.env.OPENAI_API_KEY || '',
    embeddingModel: process.env.EMBEDDING_MODEL || 'text-embedding-3-small',
    llmModel: process.env.LLM_MODEL || 'gpt-5',
    
    githubToken: process.env.GITHUB_TOKEN,
    githubOrg: process.env.GITHUB_ORG,
    
    reposDir: process.env.REPOS_DIR || './repos',
    
    maxConcurrentRepos: Number(process.env.MAX_CONCURRENT_REPOS) || 3,
    chunkSize: Number(process.env.CHUNK_SIZE) || 1500,
    chunkOverlap: Number(process.env.CHUNK_OVERLAP) || 200,
    maxFileSizeKb: Number(process.env.MAX_FILE_SIZE_KB) || 5000, // 5MB default
    skipTestFiles: process.env.SKIP_TEST_FILES !== 'false', // Default to true, set to 'false' to disable
  };

  return configSchema.parse(rawConfig);
}

export const config = loadConfig();


