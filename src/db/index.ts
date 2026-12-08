import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';
import {
  DEFAULT_CONNECTION_TIMEOUT_MS,
  DEFAULT_IDLE_TIMEOUT_MS,
  parseSqlPoolMax,
  resolveSslConfig,
} from './connection-config.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export function buildPoolConfig(env: NodeJS.ProcessEnv = process.env) {
  const host = env.SQL_HOST?.trim();
  const user = env.SQL_USER?.trim();
  const password = env.SQL_PASSWORD;
  const database = env.SQL_DB_NAME?.trim();

  if (!host) {
    throw new Error('Database configuration error: SQL_HOST is required.');
  }
  if (!user) {
    throw new Error('Database configuration error: SQL_USER is required.');
  }
  if (!password) {
    throw new Error('Database configuration error: SQL_PASSWORD is required.');
  }
  if (!database) {
    throw new Error('Database configuration error: SQL_DB_NAME is required.');
  }

  const max = parseSqlPoolMax(env.SQL_POOL_MAX);
  const ssl = resolveSslConfig({
    host,
    sslModeRaw: env.SQL_SSL_MODE,
    sslCaPath: env.SQL_SSL_CA_PATH,
  });

  return {
    host,
    user,
    password,
    database,
    max,
    idleTimeoutMillis: DEFAULT_IDLE_TIMEOUT_MS,
    connectionTimeoutMillis: DEFAULT_CONNECTION_TIMEOUT_MS,
    ssl,
  };
}

export const createPool = () => {
  if (!global._postgresPool) {
    const config = buildPoolConfig(process.env);
    global._postgresPool = new Pool(config);

    global._postgresPool.on('error', (err: any) => {
      // Log only sanitized error code/message; never log pool config or credentials.
      console.error('Unexpected SQL pool client error:', {
        code: err?.code || 'UNKNOWN',
        message: err?.message || 'Idle PostgreSQL client error',
      });
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
