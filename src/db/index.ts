import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

const rawDatabaseUrl = process.env['DATABASE_URL']?.trim();

function parseDatabaseUrl(raw: string): { connectionString: string; useSsl: boolean } {
  try {
    const parsed = new URL(raw);
    const sslMode = parsed.searchParams.get('sslmode');
    const useSsl =
      Boolean(sslMode && sslMode !== 'disable') ||
      parsed.hostname.endsWith('.neon.tech') ||
      process.env['SQL_SSL'] === 'true' ||
      process.env['SQL_SSL'] === 'require';
    // Avoid node-postgres incompatibilities with channel_binding / sslmode overrides
    parsed.searchParams.delete('channel_binding');
    parsed.searchParams.delete('sslmode');
    return { connectionString: parsed.toString(), useSsl };
  } catch {
    const useSsl =
      raw.includes('sslmode=require') ||
      raw.includes('neon.tech') ||
      process.env['SQL_SSL'] === 'true' ||
      process.env['SQL_SSL'] === 'require';
    return { connectionString: raw, useSsl };
  }
}

export const isSqlConfigured = Boolean(
  rawDatabaseUrl ||
    (process.env['SQL_HOST'] &&
      process.env['SQL_DB_NAME'] &&
      process.env['SQL_USER'] &&
      process.env['SQL_PASSWORD']),
);

function createMockDb(): ReturnType<typeof drizzle<typeof schema>> {
  const makeQueryChain = (): unknown => {
    const fn = () => makeQueryChain();
    return new Proxy(fn, {
      get: (_target, prop) => {
        if (prop === 'then') {
          return (resolve: (value: unknown[]) => unknown, reject?: (err: unknown) => unknown) =>
            Promise.resolve([]).then(resolve, reject);
        }
        if (prop === 'catch') {
          return (onRejected: (err: unknown) => unknown) => Promise.resolve([]).catch(onRejected);
        }
        if (prop === 'finally') {
          return (onFinally: () => void) => Promise.resolve([]).finally(onFinally);
        }
        return makeQueryChain();
      },
    });
  };

  const mock: Record<string, unknown> = {
    select: () => makeQueryChain(),
    insert: () => makeQueryChain(),
    update: () => makeQueryChain(),
    delete: () => makeQueryChain(),
    execute: async () => ({ rows: [] }),
    transaction: async <T>(cb: (tx: Record<string, unknown>) => Promise<T>): Promise<T> => cb(mock),
    query: new Proxy(
      {},
      {
        get: () => ({
          findMany: async () => [],
          findFirst: async () => null,
        }),
      },
    ),
  };

  return mock as unknown as ReturnType<typeof drizzle<typeof schema>>;
}

export const createPool = () => {
  if (!global._postgresPool) {
    if (rawDatabaseUrl) {
      const { connectionString, useSsl } = parseDatabaseUrl(rawDatabaseUrl);

      global._postgresPool = new Pool({
        connectionString,
        ssl: useSsl ? { rejectUnauthorized: false } : undefined,
        max: 10,
        connectionTimeoutMillis: 15000,
      });
    } else {
      const port = process.env['SQL_PORT'] ? Number(process.env['SQL_PORT']) : undefined;
      const useSsl = process.env['SQL_SSL'] === 'true' || process.env['SQL_SSL'] === 'require';

      global._postgresPool = new Pool({
        host: process.env['SQL_HOST'],
        port: port && Number.isFinite(port) ? port : undefined,
        user: process.env['SQL_USER'],
        password: process.env['SQL_PASSWORD'],
        database: process.env['SQL_DB_NAME'],
        ssl: useSsl ? { rejectUnauthorized: false } : false,
        max: 10,
        connectionTimeoutMillis: 15000,
      });
    }

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

let db: ReturnType<typeof drizzle<typeof schema>>;
if (isSqlConfigured) {
  const pool = createPool();
  db = drizzle(pool, { schema });
} else {
  console.warn(
    '[Patrimônius] PostgreSQL não configurado (defina DATABASE_URL ou SQL_HOST/SQL_DB_NAME/SQL_USER/SQL_PASSWORD).',
  );
  db = createMockDb();
}

export { db };
