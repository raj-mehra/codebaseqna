import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { queryService } from '../services/query.service';
import { supabaseService } from '../database/supabase.client';
import { embeddingService } from '../services/embedding.service';

const querySchema = z.object({
  question: z.string().min(1, 'Question is required'),
  repo_filter: z.string().optional(),
  language_filter: z.string().optional(),
  top_k: z.number().min(1).max(50).optional().default(10),
  temperature: z.number().min(0).max(2).optional().default(0.3),
});

const codeSuggestionSchema = z.object({
  code: z.string().min(1, 'Code is required'),
  language: z.string().min(1, 'Language is required'),
});

export default async function queryRoutes(fastify: FastifyInstance) {
  /**
   * Ask a question about the codebase
   */
  fastify.post('/', async (request, reply) => {
    try {
      const body = querySchema.parse(request.body);
      
      const result = await queryService.answerQuestion(body.question, {
        repoFilter: body.repo_filter,
        languageFilter: body.language_filter,
        topK: body.top_k,
        temperature: body.temperature,
      });

      return {
        success: true,
        data: result,
      };
    } catch (error) {
      if (error instanceof z.ZodError) {
        return reply.status(400).send({
          success: false,
          error: 'Invalid request body',
          details: error.errors,
        });
      }

      request.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Failed to process query',
      });
    }
  });

  /**
   * Get code suggestions for a snippet
   */
  fastify.post('/suggestions', async (request, reply) => {
    try {
      const body = codeSuggestionSchema.parse(request.body);
      
      const suggestions = await queryService.getCodeSuggestions(
        body.code,
        body.language
      );

      return {
        success: true,
        data: {
          suggestions,
        },
      };
    } catch (error) {
      if (error instanceof z.ZodError) {
        return reply.status(400).send({
          success: false,
          error: 'Invalid request body',
          details: error.errors,
        });
      }

      request.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Failed to get suggestions',
      });
    }
  });

  /**
   * Debug endpoint to test database connection and similarity search
   */
  fastify.get('/debug/:repoName', async (request, reply) => {
    try {
      const { repoName } = request.params as { repoName: string };
      const testEmbedding = await embeddingService.generateEmbedding("test query");
      const matches = await supabaseService.searchSimilarChunks(testEmbedding, {
        matchThreshold: 0.1,
        matchCount: 5,
        filterRepo: repoName,
      });

      return {
        success: true,
        data: {
          repoName,
          embeddingLength: testEmbedding.length,
          matchesFound: matches?.length || 0,
          matches: matches?.slice(0, 2) || [],
        },
      };
    } catch (error) {
      request.log.error(error as Error);
      return reply.status(500).send({
        success: false,
        error: 'Debug failed',
        details: error instanceof Error ? error.message : String(error),
      });
    }
  });
}


