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
