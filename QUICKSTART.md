# ⚡ Quick Start Guide

Get up and running with the Codebase Q&A Agent in 5 minutes!

## Prerequisites

- ✅ Node.js 20 (Tree sitter limitations, Node 20+ support will be added in future)
- ✅ Supabase account (free tier works)
- ✅ OpenAI API key
- ✅ GitHub Personal Access Token (optional, for private repos)

## 1. Install Dependencies

```bash
npm install
```

Or use the automated setup script:

```bash
./scripts/setup.sh
```

## 2. Configure Environment

Copy `env.example` to `.env`:

```bash
cp env.example .env
```

Edit `.env` and add your credentials:

```env
# Required
SUPABASE_URL=https://xxxxx.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
OPENAI_API_KEY=sk-...

# Optional but recommended
GITHUB_TOKEN=ghp_...
GITHUB_ORG=your-org
```

### Getting API Keys

**Supabase** (Free):
1. Go to [supabase.com](https://supabase.com)
2. Create a new project
3. Get URL and Service Role Key from Settings → API

**OpenAI**:
1. Go to [platform.openai.com](https://platform.openai.com)
2. Create API key at API Keys section

**GitHub Token** (Free):
1. Go to GitHub Settings → Developer settings → Personal access tokens
2. Generate token with `repo` scope (or `public_repo` for public only)

## 3. Set Up Database

1. Open your Supabase project
2. Go to SQL Editor
3. Copy the contents of `supabase/schema.sql`
4. Run the SQL script

This creates:
- `code_chunks` table with vector embeddings
- `repositories` table for tracking
- Helper functions for semantic search

## 4. Start the Server

Development mode (with hot reload):

```bash
npm run dev
```

Production mode:

```bash
npm run build
npm start
```

Server starts at `http://localhost:3000`

## 5. Index Your First Repository

### Option A: Via API

```bash
curl -X POST http://localhost:3000/api/index/repository \
  -H "Content-Type: application/json" \
  -d '{
    "repo_url": "https://github.com/fastify/fastify.git",
    "repo_name": "fastify"
  }'
```

### Option B: Index Your Entire Organization

```bash
curl -X POST http://localhost:3000/api/index/organization \
  -H "Content-Type: application/json" \
  -d '{"org": "your-org-name"}'
```

## 6. Monitor Indexing Progress

```bash
# Check progress for a specific repo
curl http://localhost:3000/api/index/progress/fastify | jq

# Check all indexing progress
curl http://localhost:3000/api/index/progress | jq
```

Progress statuses:
- `pending` → `cloning` → `parsing` → `embedding` → `storing` → `completed`

## 7. Ask Questions!

### Via cURL

```bash
curl -X POST http://localhost:3000/api/query \
  -H "Content-Type: application/json" \
  -d '{
    "question": "How does Fastify handle routing?",
    "top_k": 5
  }' | jq
```

### Example Questions

Try asking:
- "Where is the user authentication logic?"
- "How do we handle database connections?"
- "Show me error handling patterns"
- "Where are API endpoints defined?"
- "How do we validate user input?"

## 8. Explore the API

### List Indexed Repositories

```bash
curl http://localhost:3000/api/repositories | jq
```

### Get Repository Details

```bash
curl http://localhost:3000/api/repositories/fastify | jq
```

### Advanced Query with Filters

```bash
curl -X POST http://localhost:3000/api/query \
  -H "Content-Type: application/json" \
  -d '{
    "question": "How does routing work?",
    "repo_filter": "fastify",
    "language_filter": "javascript",
    "top_k": 10,
    "temperature": 0.3
  }' | jq
```

## 🎉 You're Ready!

### What's Next?

1. **Index More Repos**: Add all your organization's repositories
2. **Set Up Automation**: Schedule nightly re-indexing with cron jobs
3. **Integrate**: Build a Slack bot or VS Code extension
4. **Customize**: Modify the code to fit your needs

### Common Commands

```bash
# Development
npm run dev              # Start with hot reload
npm run build            # Build TypeScript
npm start                # Run production build

# Code Quality
npm run lint             # Check for errors
npm run format           # Format with Prettier

# Docker
docker-compose up        # Run with Docker
```

### Troubleshooting

**"No relevant code found"**
→ Repository not indexed yet. Check indexing progress.

**"OpenAI API error"**
→ Check your API key and account credits.

**"Supabase connection failed"**
→ Verify URL and service role key in `.env`

**"GitHub clone failed"**
→ Check token permissions or repo URL

### Resources

- 📖 [Full Documentation](README.md)
- 🔌 [API Reference](API.md)
- 🗄️ [Database Schema](supabase/schema.sql)

### Example Workflow

```bash
# 1. Start server
npm run dev

# 2. Index your repos (in another terminal)
curl -X POST http://localhost:3000/api/index/organization \
  -H "Content-Type: application/json" \
  -d '{"org": "myorg"}'

# 3. Wait for indexing (5-10 min per repo)
watch -n 5 'curl -s http://localhost:3000/api/index/progress | jq'

# 4. Start asking questions!
./scripts/query-example.sh "Where is the login function?"
```

---

**Need Help?** Open an issue on GitHub or check the documentation!


