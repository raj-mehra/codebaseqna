import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { supabaseService } from '../database/supabase.client';
import { githubService } from '../services/github.service';

const listReposQuerySchema = z.object({
  status: z.enum(['pending', 'indexing', 'completed', 'failed']).optional(),
});

export default async function repositoryRoutes(fastify: FastifyInstance) {
  /**
   * List all repositories
   */
  fastify.get('/', async (request, reply) => {
    try {
      const repos = await supabaseService.listRepositories();
      
      return {
        success: true,
        data: repos,
        count: repos?.length || 0,
      };
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Failed to list repositories',
      });
    }
  });

  /**
   * Get a specific repository
   */
  fastify.get('/:name', async (request, reply) => {
    try {
      const { name } = request.params as { name: string };
      
      const repo = await supabaseService.getRepository(name);
      
      if (!repo) {
        return reply.status(404).send({
          success: false,
          error: 'Repository not found',
        });
      }

      return {
        success: true,
        data: repo,
      };
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Failed to get repository',
      });
    }
  });

  /**
   * List repositories from GitHub organization
   */
  fastify.get('/github/list', async (request, reply) => {
    try {
      const { org } = request.query as { org?: string };
      
      const repos = await githubService.listOrgRepositories(org);
      
      return {
        success: true,
        data: repos,
        count: repos.length,
      };
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Failed to list GitHub repositories',
      });
    }
  });

  /**
   * Delete a repository (removes all chunks)
   */
  fastify.delete('/:name', async (request, reply) => {
    try {
      const { name } = request.params as { name: string };
      
      await supabaseService.deleteRepositoryChunks(name);
      
      return {
        success: true,
        message: `Repository ${name} and all its chunks deleted successfully`,
      };
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({
        success: false,
        error: 'Failed to delete repository',
      });
    }
  });
}


