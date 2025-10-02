import Fastify from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { config } from './config';
import { logger } from './utils/logger';
import repositoryRoutes from './routes/repository.routes';
import queryRoutes from './routes/query.routes';
import indexRoutes from './routes/index.routes';

async function buildServer() {
  const fastify = Fastify({
    logger: true,
    requestIdLogLabel: 'reqId',
    disableRequestLogging: false,
  });

  // Register plugins
  await fastify.register(cors, {
    origin: true,
  });

  await fastify.register(rateLimit, {
    max: 100,
    timeWindow: '1 minute',
  });

  // Health check
  fastify.get('/health', async (request, reply) => {
    try {
      // Check database connection
      const { supabaseService } = await import('./database/supabase.client');
      const { error } = await supabaseService.getClient().from('code_chunks').select('count').limit(1);
      
      if (error) {
        return reply.status(503).send({
          status: 'unhealthy',
          timestamp: new Date().toISOString(),
          error: 'Database connection failed',
        });
      }

      return {
        status: 'healthy',
        timestamp: new Date().toISOString(),
        version: process.env.npm_package_version || '1.0.0',
        environment: config.nodeEnv,
        supportedLanguages: ['javascript', 'typescript', 'go'],
      };
    } catch (error) {
      return reply.status(503).send({
        status: 'unhealthy',
        timestamp: new Date().toISOString(),
        error: 'Health check failed',
      });
    }
  });

  // Register routes
  await fastify.register(repositoryRoutes, { prefix: '/api/repositories' });
  await fastify.register(queryRoutes, { prefix: '/api/query' });
  await fastify.register(indexRoutes, { prefix: '/api/index' });

  return fastify;
}

async function start() {
  try {
    const fastify = await buildServer();
    
    await fastify.listen({
      port: config.port,
      host: '0.0.0.0',
    });

    logger.info('Supported languages: JavaScript, TypeScript, Go');

    // Graceful shutdown
    const gracefulShutdown = async (signal: string) => {
      logger.info(`Received ${signal}, shutting down gracefully...`);
      try {
        await fastify.close();
        logger.info('Server closed successfully');
        process.exit(0);
      } catch (err) {
        logger.error('Error during shutdown:', err);
        process.exit(1);
      }
    };

    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => gracefulShutdown('SIGINT'));
    
  } catch (err) {
    logger.error('Failed to start server:', err);
    process.exit(1);
  }
}

start();


