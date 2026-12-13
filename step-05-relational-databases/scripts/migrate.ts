import fs from "node:fs";
import path from "node:path";
import { withPgClient } from "../src/db";

function resolveNeonUrl(): string {
  if (process.env.NEON_URL && !process.env.NEON_URL.startsWith("replace-with-")) {
    return process.env.NEON_URL;
  }

  const devVarsPath = path.resolve(process.cwd(), ".dev.vars");
  if (fs.existsSync(devVarsPath)) {
    const raw = fs.readFileSync(devVarsPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim();
      if (key === "NEON_URL" && val && !val.startsWith("replace-with-")) {
        return val;
      }
    }
  }

  throw new Error(
    "NEON_URL is not set. Add your dev Neon connection string to .dev.vars or set NEON_URL in the environment.",
  );
}

async function runMigrations(): Promise<void> {
  const neonUrl = resolveNeonUrl();
  const migrationsDir = path.resolve(process.cwd(), "db", "migrations");
  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  await withPgClient(neonUrl, async (client) => {
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);

    const appliedResult = await client.query<{ filename: string }>(
      "SELECT filename FROM public.schema_migrations ORDER BY filename",
    );
    const applied = new Set(appliedResult.rows.map((r) => r.filename));

    for (const file of files) {
      if (applied.has(file)) {
        console.log(`Skipping already applied migration: ${file}`);
        continue;
      }

      const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
      console.log(`Applying migration: ${file}`);
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          "INSERT INTO public.schema_migrations (filename) VALUES ($1)",
          [file],
        );
        await client.query("COMMIT");
        console.log(`Applied migration: ${file}`);
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      }
    }
  });
}

runMigrations().catch((err) => {
  console.error("Migration failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
