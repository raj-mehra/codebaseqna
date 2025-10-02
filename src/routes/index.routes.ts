import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { indexingService } from '../services/indexing.service';

const indexRepoSchema = z.object({
  repo_url: z.string().url('Invalid repository URL'),
  repo_name: z.string().min(1, 'Repository name is required'),
});

const indexOrgSchema = z.object({
  org: z.string().optional(),
});

const indexMultipleSchema = z.object({
  repos: z.array(
    z.object({
      name: z.string().min(1),
      url: z.string().url(),
    })
  ).min(1, 'At least one repository is required'),
});

export default async function indexRoutes(fastify: FastifyInstance) {
  /**
   * Index a single repository
   */
  fastify.post('/repository', async (request, reply) => {
    try {
      const body = indexRepoSchema.parse(request.body);
      indexingService.indexRepository(body.repo_url, body.repo_name).catch((error) => {
        fastify.log.error('Background indexing failed', error);
      });

      return {
        success: true,
        message: 'Repository indexing started',
        data: {
          repo_name: body.repo_name,
          status: 'queued',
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
        error: 'Failed to start indexing',
      });
    }
  });

  /**
   * Index multiple repositories
   */
  fastify.post('/repositories', async (request, reply) => {
    try {
      const body = indexMultipleSchema.parse(request.body);
      
      // Start indexing in background
      indexingService.indexRepositories(body.repos).catch((error) => {
        fastify.log.error('Background batch indexing failed', error);
      });

      return {
        success: true,
        message: `${body.repos.length} repositories queued for indexing`,
        data: {
          count: body.repos.length,
          status: 'queued',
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
        error: 'Failed to start batch indexing',
      });
    }
  });

  /**
   * Index entire GitHub organization
   */
  fastify.post('/organization', async (request, reply) => {
    try {
      const body = indexOrgSchema.parse(request.body);
      
      // Start indexing in background
      indexingService.indexOrganization(body.org).catch((error) => {
        fastify.log.error('Background organization indexing failed', error);
      });

      return {
        success: true,
        message: 'Organization indexing started',
        data: {
          status: 'queued',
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
        error: 'Failed to start organization indexing',
      });
    }
  });

  /**
   * Re-index a repository if it has changes
   */
  fastify.post('/repository/:name/reindex', async (request, reply) => {
    try {
      const { name } = request.params as { name: string };
      
      // Start re-indexing in background
      indexingService.reindexIfChanged(name).catch((error) => {
        fastify.log.error('Background re-indexing failed', error);
      });

      return {
        success: true,
        message: 'Re-indexing check started',
        data: {
          repo_name: name,
          status: 'checking',
        },
      };
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Failed to start re-indexing',
      });
    }
  });

  /**
   * Get indexing progress for a repository
   */
  fastify.get('/progress/:name', async (request, reply) => {
    try {
      const { name } = request.params as { name: string };
      
      const progress = indexingService.getProgress(name);
      
      if (!progress) {
        return reply.status(404).send({
          success: false,
          error: 'No indexing progress found for this repository',
        });
      }

      return {
        success: true,
        data: progress,
      };
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Failed to get indexing progress',
      });
    }
  });

  /**
   * Get all indexing progress
   */
  fastify.get('/progress', async (request, reply) => {
    try {
      const progress = indexingService.getAllProgress();
      
      return {
        success: true,
        data: progress,
        count: progress.length,
      };
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Failed to get indexing progress',
      });
    }
  });
}


