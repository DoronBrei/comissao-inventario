import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config();

const databaseUrl = process.env['DATABASE_URL']?.trim();

function buildCredentials() {
  if (databaseUrl) {
    return { url: databaseUrl };
  }

  const sqlHost = process.env['SQL_HOST'];
  const sqlDbName = process.env['SQL_DB_NAME'];
  const user = process.env['SQL_ADMIN_USER'] || process.env['SQL_USER'];
  const password = process.env['SQL_ADMIN_PASSWORD'] || process.env['SQL_PASSWORD'];
  const port = process.env['SQL_PORT'] ? Number(process.env['SQL_PORT']) : undefined;
  const useSsl = process.env['SQL_SSL'] === 'true' || process.env['SQL_SSL'] === 'require';

  if (!sqlHost) throw new Error('DATABASE_URL or SQL_HOST must be set in environment variables.');
  if (!sqlDbName) throw new Error('SQL_DB_NAME must be set in environment variables.');
  if (!user) throw new Error('SQL_ADMIN_USER or SQL_USER must be set in environment variables.');
  if (!password) throw new Error('SQL_ADMIN_PASSWORD or SQL_PASSWORD must be set in environment variables.');

  return {
    host: sqlHost,
    port: port && Number.isFinite(port) ? port : undefined,
    user,
    password,
    database: sqlDbName,
    ssl: useSsl ? { rejectUnauthorized: false } : false,
  };
}

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials: buildCredentials(),
  verbose: true,
});
