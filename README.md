# Codebase Q&A

An AI-powered semantic search and KB system for your entire GitHub organization. Built with Fastify, TypeScript, Supabase (pgvector), and OpenAI.

## Features

- 🔍 **Semantic Code Search**: Find code by meaning, not just keywords
- 🤖 **Natural Language Q&A**: Ask questions in plain English about your codebase
- 🏢 **Organization-Wide**: Index and search across all repos in your GitHub org
- 🌳 **Smart Parsing**: Uses Tree-sitter for language-aware code chunking (functions, classes, methods)
- 📊 **Vector Storage**: Leverages Supabase pgvector for efficient similarity search
- 🚀 **Fast & Scalable**: Built on Fastify with concurrent processing
- 🔄 **Incremental Updates**: Re-index only changed files
- 🎯 **Multiple Languages**: Supports JavaScript, TypeScript, and Go (You can enhance this with additional languages)

## Architecture

```
┌─────────────┐
│   GitHub    │
└──────┬──────┘
       │
       ▼
┌─────────────────────────────────────────┐
│         Codebase Q&A                   │
│  ┌────────────────────────────────┐    │
│  │  1. Clone Repos (simple-git)   │    │
│  └────────────┬───────────────────┘    │
│               ▼                         │
│  ┌────────────────────────────────┐    │
│  │  2. Parse Code (tree-sitter)   │    │
│  │     - Functions                 │    │
│  │     - Classes                   │    │
│  │     - Methods                   │    │
│  └────────────┬───────────────────┘    │
│               ▼                         │
│  ┌────────────────────────────────┐    │
│  │  3. Generate Embeddings        │    │
│  │     (OpenAI text-embedding)    │    │
│  └────────────┬───────────────────┘    │
│               ▼                         │
│  ┌────────────────────────────────┐    │
│  │  4. Store Vectors (Supabase)   │    │
│  │     + Metadata                  │    │
│  └────────────────────────────────┘    │
└─────────────────────────────────────────┘
                │
                ▼
┌─────────────────────────────────────────┐
│         Query Flow                       │
│  ┌────────────────────────────────┐    │
│  │  1. User Question              │    │
│  └────────────┬───────────────────┘    │
│               ▼                         │
│  ┌────────────────────────────────┐    │
│  │  2. Embed Question             │    │
│  └────────────┬───────────────────┘    │
│               ▼                         │
│  ┌────────────────────────────────┐    │
│  │  3. Vector Similarity Search   │    │
│  │     (pgvector cosine)          │    │
│  └────────────┬───────────────────┘    │
│               ▼                         │
│  ┌────────────────────────────────┐    │
│  │  4. LLM Context + Answer       │    │
│  │     (GPT-5)                    │    │
│  └────────────────────────────────┘    │
└─────────────────────────────────────────┘
```

## Quick Start

### Prerequisites

- Node.js 20
- npm or yarn
- Supabase account (free tier works)
- OpenAI API key
- GitHub Personal Access Token

### Installation

1. **Clone the repository**

```bash
git clone <repo-url>
cd codebaseqna
```

2. **Install dependencies**

```bash
npm install
```

3. **Set up environment variables**

Copy `.env.example` to `.env` and fill in your credentials:

```bash
cp .env.example .env
```

Edit `.env`:

```env
# Server
PORT=3000
NODE_ENV=development

# Supabase (get from https://app.supabase.com)
SUPABASE_URL=your_supabase_project_url
SUPABASE_ANON_KEY=your_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key

# OpenAI
OPENAI_API_KEY=your_openai_api_key

# GitHub
GITHUB_TOKEN=your_github_pat
GITHUB_ORG=your_org_name
```

4. **Set up Supabase database**

Run the SQL script in `supabase/schema.sql` in your Supabase SQL editor to create the necessary tables and functions.

5. **Start the server**

```bash
# Development
npm run dev

# Production
npm run build
npm start
```

The server will start on `http://localhost:3000`

## API Documentation

### Health Check

```bash
GET /health
```

### Repository Management

#### List Indexed Repositories

```bash
GET /api/repositories
```

#### Get Repository Details

```bash
GET /api/repositories/:name
```

#### List GitHub Organization Repos

```bash
GET /api/repositories/github/list?org=your-org
```

#### Delete Repository

```bash
DELETE /api/repositories/:name
```

### Indexing

#### Index Single Repository

```bash
POST /api/index/repository
Content-Type: application/json

{
  "repo_url": "https://github.com/owner/repo.git",
  "repo_name": "repo"
}
```

#### Index Multiple Repositories

```bash
POST /api/index/repositories
Content-Type: application/json

{
  "repos": [
    {
      "name": "repo1",
      "url": "https://github.com/owner/repo1.git"
    },
    {
      "name": "repo2",
      "url": "https://github.com/owner/repo2.git"
    }
  ]
}
```

#### Index Entire Organization

```bash
POST /api/index/organization
Content-Type: application/json

{
  "org": "your-org-name"  # Optional, uses GITHUB_ORG from env if not provided
}
```

#### Re-index Repository

```bash
POST /api/index/repository/:name/reindex
```

#### Get Indexing Progress

```bash
# Single repository
GET /api/index/progress/:name

# All repositories
GET /api/index/progress
```

### Querying

#### Ask a Question

```bash
POST /api/query
Content-Type: application/json

{
  "question": "Where is the user authentication logic?",
  "repo_filter": "backend",      # Optional
  "language_filter": "typescript", # Optional
  "top_k": 20,                    # Optional, default: 20
  "temperature": 0.4              # Optional, default: 0.4
}
```

Response:

```json
{
  "success": true,
  "data": {
    "answer": "The user authentication logic is primarily in `backend/auth/auth.service.ts:42-89`...",
    "sources": [
      {
        "repoName": "backend",
        "filePath": "auth/auth.service.ts",
        "startLine": 42,
        "endLine": 89,
        "content": "class AuthService {...}",
        "similarity": 0.89
      }
    ],
    "model": "gpt-5",
    "tokensUsed": 1250
  }
}
```

#### Get Code Suggestions

```bash
POST /api/query/suggestions
Content-Type: application/json

{
  "code": "function calculateTotal(items) { return items.reduce((a,b) => a + b.price, 0) }",
  "language": "javascript"
}
```

## Configuration

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | Server port | `3000` |
| `NODE_ENV` | Environment | `development` |
| `SUPABASE_URL` | Supabase project URL | Required |
| `SUPABASE_SERVICE_ROLE_KEY` | Service role key | Required |
| `OPENAI_API_KEY` | OpenAI API key | Required |
| `GITHUB_TOKEN` | GitHub PAT | Optional |
| `GITHUB_ORG` | Default GitHub org | Optional |
| `REPOS_DIR` | Local repo storage | `./repos` |
| `MAX_CONCURRENT_REPOS` | Parallel indexing | `3` |
| `CHUNK_SIZE` | Characters per chunk | `1500` |
| `MAX_FILE_SIZE_KB` | Max file to index | `500` |
| `EMBEDDING_MODEL` | OpenAI embedding model | `text-embedding-3-small` |
| `LLM_MODEL` | OpenAI chat model | `gpt-5` |

### Supported Languages

- JavaScript (.js, .jsx)
- TypeScript (.ts, .tsx)
- Go (.go)

More languages can be added by extending the `ParserService`.

## Database Schema

The system uses two main tables in Supabase:

### `code_chunks`

Stores indexed code with embeddings:

```sql
- id (UUID)
- repo_name (TEXT)
- repo_url (TEXT)
- file_path (TEXT)
- language (TEXT)
- chunk_type (TEXT) -- 'function', 'class', 'method', 'file', 'block'
- content (TEXT)
- start_line (INTEGER)
- end_line (INTEGER)
- metadata (JSONB) -- name, signature, docstring, commit_hash
- embedding (VECTOR(1536)) -- OpenAI embedding
- indexed_at (TIMESTAMP)
```

### `repositories`

Tracks repository indexing status:

```sql
- id (UUID)
- name (TEXT, UNIQUE)
- url (TEXT)
- provider (TEXT) -- 'github'
- last_indexed_at (TIMESTAMP)
- last_commit_hash (TEXT)
- status (TEXT) -- 'pending', 'indexing', 'completed', 'failed'
- total_chunks (INTEGER)
```

## Use Cases

### 1. Onboarding New Developers

```bash
curl -X POST http://localhost:3000/api/query \
  -H "Content-Type: application/json" \
  -d '{
    "question": "How does the authentication system work?"
  }'
```

### 2. Finding Code Examples

```bash
curl -X POST http://localhost:3000/api/query \
  -H "Content-Type: application/json" \
  -d '{
    "question": "Show me examples of error handling with try-catch",
    "language_filter": "typescript"
  }'
```

### 3. Security Audits

```bash
curl -X POST http://localhost:3000/api/query \
  -H "Content-Type: application/json" \
  -d '{
    "question": "Where do we validate user input to prevent SQL injection?"
  }'
```

### 4. Refactoring Planning

```bash
curl -X POST http://localhost:3000/api/query \
  -H "Content-Type: application/json" \
  -d '{
    "question": "Find all places where the legacy PaymentService is used"
  }'
```

## Security Considerations

1. **Rate Limiting**: Built-in rate limiting (100 req/min by default)
2. **Private Repos**: GitHub token must have appropriate permissions
3. **Data Privacy**: All code and embeddings stay in your Supabase instance
4. **OpenAI**: If concerned about data privacy, consider using local LLMs (Ollama, etc.)

## Production Deployment

### Docker (Recommended)

Create a `Dockerfile`:

```dockerfile
FROM node:18-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --only=production

COPY . .
RUN npm run build

EXPOSE 3000

CMD ["node", "dist/index.js"]
```

Build and run:

```bash
docker build -t codebase-qna .
docker run -p 3000:3000 --env-file .env codebase-qna
```

## Advanced Features

### Incremental Indexing

The system automatically detects changes using git commit hashes:

```bash
POST /api/index/repository/my-repo/reindex
```

### Scheduled Re-indexing

Set up a cron job or GitHub Action to re-index nightly:

```yaml
# .github/workflows/reindex.yml
name: Nightly Re-index

on:
  schedule:
    - cron: '0 2 * * *'  # 2 AM daily

jobs:
  reindex:
    runs-on: ubuntu-latest
    steps:
      - name: Trigger re-index
        run: |
          curl -X POST ${{ secrets.URL }}/api/index/organization \
            -H "Content-Type: application/json"
```

## Contributing

Contributions are welcome! The project is built with TypeScript and uses:

- **Fastify** - Web framework
- **Tree-sitter** - Code parsing
- **Supabase** - Vector database
- **OpenAI** - Embeddings & LLM

### Development Setup

```bash
# Install dependencies
npm install

# Run in watch mode
npm run dev

# Lint code
npm run lint

# Format code
npm run format
```

## License

MIT

## Acknowledgments

- Tree-sitter for language-aware parsing
- Supabase for pgvector hosting
- OpenAI for embeddings and LLM
- Fastify team for the excellent framework

## Roadmap

- [x] GitHub support
- [ ] VS Code extension
- [ ] Slack/Discord bot integration
- [ ] CLI tool
- [ ] More language support (C++, C#, Ruby, PHP)
- [ ] Local LLM support (Ollama)
- [ ] Web UI dashboard
- [ ] Multi-tenant support
- [ ] Code diff tracking
- [ ] Auto-documentation generation

## Support

For issues and questions, please open a GitHub issue.


