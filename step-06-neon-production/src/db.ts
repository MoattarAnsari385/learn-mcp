import { Client } from "pg";

/**
 * Creates a node-postgres Client with an error listener attached so a dropped
 * connection logs instead of crashing the Worker request as an unhandled error.
 */
export function createPgClient(connectionString: string): Client {
  const client = new Client({ connectionString });
  client.on("error", (err) => {
    console.error("Postgres client error:", err.message);
  });
  return client;
}

export interface DbEnv {
  HYPERDRIVE?: Hyperdrive;
  NEON_URL?: string;
}

export interface TenantDbContext {
  env: DbEnv;
  orgId: string;
}

const UNUSED_LOCAL_HYPERDRIVE =
  "postgresql://unused:unused@127.0.0.1:5432/unused";

/**
 * Resolves the Postgres connection string from Hyperdrive (preferred) or NEON_URL.
 */
export function resolveDbConnectionString(env: DbEnv): string {
  const hd = env.HYPERDRIVE?.connectionString;
  if (hd && hd !== UNUSED_LOCAL_HYPERDRIVE) {
    return hd;
  }

  const url = env.NEON_URL;
  if (url && !url.startsWith("replace-with-")) {
    return url;
  }

  throw new Error(
    "Database connection is not configured. Bind HYPERDRIVE or set NEON_URL.",
  );
}

/**
 * Connects to Neon Postgres, runs the callback, and always closes the client.
 */
export async function withPgClient<T>(
  connectionString: string,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  const client = createPgClient(connectionString);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end().catch(() => {
      // Ignore close errors after the query has completed or failed.
    });
  }
}

/**
 * Runs a database callback inside a single transaction with app.tenant_id set
 * for that transaction only (set_config(..., true)), so pooled connections never
 * leak tenant state across requests.
 */
export async function forTenant<T>(
  ctx: TenantDbContext,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  if (!ctx.orgId) {
    throw new Error("Missing tenant orgId for database transaction.");
  }

  return withPgClient(resolveDbConnectionString(ctx.env), async (client) => {
    await client.query("BEGIN");
    try {
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [
        ctx.orgId,
      ]);
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {
        // Ignore rollback errors if the connection already closed.
      });
      throw err;
    }
  });
}
