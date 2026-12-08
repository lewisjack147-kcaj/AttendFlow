import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';
import { resolveSslConfig } from './connection-config.ts';

dotenv.config();

const sqlHost = process.env.SQL_HOST?.trim();
const sqlDbName = process.env.SQL_DB_NAME?.trim();
const user = process.env.SQL_ADMIN_USER?.trim();
const password = process.env.SQL_ADMIN_PASSWORD;

if (!sqlHost) {
  throw new Error('SQL_HOST must be set in environment variables.');
}
if (!sqlDbName) {
  throw new Error('SQL_DB_NAME must be set in environment variables.');
}
if (!user) {
  throw new Error('SQL_ADMIN_USER must be set in environment variables.');
}
if (!password) {
  throw new Error('SQL_ADMIN_PASSWORD must be set in environment variables.');
}

const ssl = resolveSslConfig({
  host: sqlHost,
  sslModeRaw: process.env.SQL_SSL_MODE,
  sslCaPath: process.env.SQL_SSL_CA_PATH,
});

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  migrations: {
    table: '__drizzle_migrations',
    schema: 'drizzle',
  },
  dbCredentials: {
    host: sqlHost,
    user,
    password,
    database: sqlDbName,
    ssl,
  },
  strict: true,
  verbose: true,
});
