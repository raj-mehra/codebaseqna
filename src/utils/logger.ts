import pino from 'pino';
import { config } from '../config';

const isProduction = config.nodeEnv === 'production';

export const logger = pino({
  level: config.logLevel,
  transport: isProduction ? undefined : {
    target: 'pino-pretty',
    options: {
      colorize: true,
      translateTime: 'HH:MM:ss Z',
      ignore: 'pid,hostname',
    },
  },
  serializers: {
    err: pino.stdSerializers.err,
  },
});


