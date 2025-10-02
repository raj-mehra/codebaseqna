# API Documentation

Complete API reference for the Codebase Q&A Agent.

## Base URL

```
http://localhost:3000
```

## Authentication

Currently, the API is open (no authentication).

## Rate Limiting

- **Limit**: 100 requests per minute per IP
- **Response Header**: `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`

## Response Format

All responses follow this structure:

```json
{
  "success": true,
  "data": { ... },
  "error": "Error message (if success is false)"
}
```

---

## Endpoints

### Health Check

Check if the service is running.

**Endpoint**: `GET /health`

**Response**:

```json
{
  "status": "ok",
  "timestamp": "2024-01-15T10:30:00.000Z"
}
```

---

## Repository Management

### List Repositories

Get all indexed repositories.

**Endpoint**: `GET /api/repositories`

**Response**:

```json
{
  "success": true,
  "data": [
    {
      "id": "uuid",
      "name": "backend",
      "url": "https://github.com/org/backend.git",
      "provider": "github",
      "status": "completed",
      "last_indexed_at": "2024-01-15T10:00:00Z",
      "last_commit_hash": "abc123...",
      "total_chunks": 1523,
      "created_at": "2024-01-10T08:00:00Z",
      "updated_at": "2024-01-15T10:00:00Z"
    }
  ],
  "count": 1
}
```

### Get Repository

Get details of a specific repository.

**Endpoint**: `GET /api/repositories/:name`

**Parameters**:
- `name` (path) - Repository name

**Response**:

```json
{
  "success": true,
  "data": {
    "id": "uuid",
    "name": "backend",
    "url": "https://github.com/org/backend.git",
    "provider": "github",
    "status": "completed",
    "last_indexed_at": "2024-01-15T10:00:00Z",
    "total_chunks": 1523
  }
}
```

**Error Responses**:

- `404` - Repository not found

```json
{
  "success": false,
  "error": "Repository not found"
}
```

### List GitHub Repositories

Get all repositories from a GitHub organization (not yet indexed).

**Endpoint**: `GET /api/repositories/github/list`

**Query Parameters**:
- `org` (optional) - GitHub organization name (uses GITHUB_ORG from env if not provided)

**Response**:

```json
{
  "success": true,
  "data": [
    {
      "name": "backend",
      "fullName": "myorg/backend",
      "url": "https://github.com/myorg/backend",
      "cloneUrl": "https://github.com/myorg/backend.git",
      "defaultBranch": "main",
      "language": "TypeScript",
      "description": "Backend API service"
    }
  ],
  "count": 1
}
```

### Delete Repository

Delete a repository and all its code chunks.

**Endpoint**: `DELETE /api/repositories/:name`

**Parameters**:
- `name` (path) - Repository name

**Response**:

```json
{
  "success": true,
  "message": "Repository backend and all its chunks deleted successfully"
}
```

---

## Indexing

### Index Single Repository

Start indexing a single repository.

**Endpoint**: `POST /api/index/repository`

**Request Body**:

```json
{
  "repo_url": "https://github.com/owner/repo.git",
  "repo_name": "repo"
}
```

**Response**:

```json
{
  "success": true,
  "message": "Repository indexing started",
  "data": {
    "repo_name": "repo",
    "status": "queued"
  }
}
```

**Notes**:
- Indexing happens asynchronously in the background
- Use the progress endpoint to track status

### Index Multiple Repositories

Index multiple repositories at once.

**Endpoint**: `POST /api/index/repositories`

**Request Body**:

```json
{
  "repos": [
    {
      "name": "backend",
      "url": "https://github.com/org/backend.git"
    },
    {
      "name": "frontend",
      "url": "https://github.com/org/frontend.git"
    }
  ]
}
```

**Response**:

```json
{
  "success": true,
  "message": "2 repositories queued for indexing",
  "data": {
    "count": 2,
    "status": "queued"
  }
}
```

### Index Organization

Index all repositories from a GitHub organization.

**Endpoint**: `POST /api/index/organization`

**Request Body**:

```json
{
  "org": "myorg" 
}
```

**Response**:

```json
{
  "success": true,
  "message": "Organization indexing started",
  "data": {
    "status": "queued"
  }
}
```

### Re-index Repository

Re-index a repository if it has changed (checks commit hash).

**Endpoint**: `POST /api/index/repository/:name/reindex`

**Parameters**:
- `name` (path) - Repository name

**Response**:

```json
{
  "success": true,
  "message": "Re-indexing check started",
  "data": {
    "repo_name": "backend",
    "status": "checking"
  }
}
```

### Get Indexing Progress (Single)

Get indexing progress for a specific repository.

**Endpoint**: `GET /api/index/progress/:name`

**Parameters**:
- `name` (path) - Repository name

**Response**:

```json
{
  "success": true,
  "data": {
    "repoName": "backend",
    "status": "embedding",
    "progress": 65,
    "totalFiles": 150,
    "processedFiles": 120,
    "totalChunks": 1200
  }
}
```

**Status Values**:
- `pending` - Queued, not started
- `cloning` - Cloning repository
- `parsing` - Parsing code files
- `embedding` - Generating embeddings
- `storing` - Storing in database
- `completed` - Successfully indexed
- `failed` - Indexing failed

### Get All Indexing Progress

Get indexing progress for all repositories.

**Endpoint**: `GET /api/index/progress`

**Response**:

```json
{
  "success": true,
  "data": [
    {
      "repoName": "backend",
      "status": "completed",
      "progress": 100,
      "totalFiles": 150,
      "processedFiles": 150,
      "totalChunks": 1200
    },
    {
      "repoName": "frontend",
      "status": "embedding",
      "progress": 45,
      "totalFiles": 80,
      "processedFiles": 80,
      "totalChunks": 450
    }
  ],
  "count": 2
}
```

---

## Query

### Ask Question

Ask a natural language question about the codebase.

**Endpoint**: `POST /api/query`

**Request Body**:

```json
{
  "question": "Where is the user authentication logic?",
  "repo_filter": "backend",        // Optional
  "language_filter": "typescript",  // Optional
  "top_k": 10,                      // Optional, default: 10
  "temperature": 0.3                // Optional, default: 0.3
}
```

**Request Parameters**:
- `question` (required) - The question to ask
- `repo_filter` (optional) - Filter results to a specific repository
- `language_filter` (optional) - Filter results to a specific language
- `top_k` (optional) - Number of code chunks to retrieve (1-50)
- `temperature` (optional) - LLM temperature (0-2, lower = more focused)

**Response**:

```json
{
  "success": true,
  "data": {
    "answer": "The user authentication logic is located in `backend/auth/auth.service.ts:42-89`. The `AuthService` class handles login, token generation, and session management...",
    "sources": [
      {
        "repoName": "backend",
        "filePath": "auth/auth.service.ts",
        "startLine": 42,
        "endLine": 89,
        "content": "export class AuthService {\n  async login(credentials: LoginDto) {\n    // ... code ...\n  }\n}",
        "similarity": 0.89
      },
      {
        "repoName": "backend",
        "filePath": "auth/jwt.strategy.ts",
        "startLine": 15,
        "endLine": 35,
        "content": "export class JwtStrategy extends PassportStrategy(Strategy) {\n  // ... code ...\n}",
        "similarity": 0.82
      }
    ],
    "model": "gpt-4-turbo-preview",
    "tokensUsed": 1250
  }
}
```

**Error Responses**:

- `400` - Invalid request body

```json
{
  "success": false,
  "error": "Invalid request body",
  "details": [
    {
      "path": ["question"],
      "message": "Question is required"
    }
  ]
}
```

### Get Code Suggestions

Get AI-powered suggestions for improving a code snippet.

**Endpoint**: `POST /api/query/suggestions`

**Request Body**:

```json
{
  "code": "function calculateTotal(items) { return items.reduce((a,b) => a + b.price, 0) }",
  "language": "javascript"
}
```

**Request Parameters**:
- `code` (required) - The code snippet to review
- `language` (required) - Programming language

**Response**:

```json
{
  "success": true,
  "data": {
    "suggestions": "Here are some suggestions to improve this code:\n\n1. Add type safety with TypeScript\n2. Handle edge cases (empty array, missing price)\n3. Add JSDoc documentation\n4. Consider using a more descriptive variable name than 'a' and 'b'\n\nImproved version:\n\n```typescript\n/**\n * Calculates the total price of all items\n * @param items Array of items with price property\n * @returns Total price, or 0 if array is empty\n */\nfunction calculateTotal(items: Array<{ price: number }>): number {\n  if (!items || items.length === 0) return 0;\n  return items.reduce((total, item) => total + (item.price || 0), 0);\n}\n```"
  }
}
```

---

## Error Codes

| Status Code | Description |
|-------------|-------------|
| 200 | Success |
| 400 | Bad Request - Invalid parameters |
| 404 | Not Found - Resource doesn't exist |
| 429 | Too Many Requests - Rate limit exceeded |
| 500 | Internal Server Error |

---

## Example Usage

### cURL Examples

**Index a repository:**

```bash
curl -X POST http://localhost:3000/api/index/repository \
  -H "Content-Type: application/json" \
  -d '{
    "repo_url": "https://github.com/facebook/react.git",
    "repo_name": "react"
  }'
```

**Ask a question:**

```bash
curl -X POST http://localhost:3000/api/query \
  -H "Content-Type: application/json" \
  -d '{
    "question": "How does React handle state updates?",
    "repo_filter": "react",
    "top_k": 5
  }'
```

**Check progress:**

```bash
curl http://localhost:3000/api/index/progress/react
```

### JavaScript/TypeScript Examples

```typescript
// Index repository
const indexResponse = await fetch('http://localhost:3000/api/index/repository', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    repo_url: 'https://github.com/facebook/react.git',
    repo_name: 'react'
  })
});

// Ask question
const queryResponse = await fetch('http://localhost:3000/api/query', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    question: 'How does React handle state updates?',
    repo_filter: 'react'
  })
});

const result = await queryResponse.json();
console.log(result.data.answer);
```

### Python Examples

```python
import requests

# Index repository
response = requests.post(
    'http://localhost:3000/api/index/repository',
    json={
        'repo_url': 'https://github.com/facebook/react.git',
        'repo_name': 'react'
    }
)

# Ask question
response = requests.post(
    'http://localhost:3000/api/query',
    json={
        'question': 'How does React handle state updates?',
        'repo_filter': 'react'
    }
)

result = response.json()
print(result['data']['answer'])
```

---

## Webhooks (Future Feature)

Planned support for webhooks to notify on indexing completion:

```json
POST /api/webhooks/register
{
  "url": "https://your-app.com/webhook",
  "events": ["indexing.completed", "indexing.failed"]
}
```

---

## SDK (Future Feature)

Official SDKs planned for:
- TypeScript/JavaScript
- Python
- Go

Example usage:

```typescript
import { CodebaseQA } from '@codebaseqa/client';

const client = new CodebaseQA('http://localhost:3000');

await client.index.repository({
  url: 'https://github.com/owner/repo.git',
  name: 'repo'
});

const result = await client.query.ask('How does authentication work?');
console.log(result.answer);
```


