import fs from "node:fs";
import path from "node:path";
import { withPgClient } from "../src/db";

const DEMO_ORG_ID = "demo-stockroom";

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

async function seedOrg(targetOrgId: string): Promise<void> {
  if (!targetOrgId || targetOrgId === DEMO_ORG_ID) {
    throw new Error("Provide a target orgId (other than demo-stockroom): npm run db:seed -- <orgId>");
  }

  const neonUrl = resolveNeonUrl();

  await withPgClient(neonUrl, async (client) => {
    await client.query("BEGIN");
    try {
      await client.query(
        `INSERT INTO public.categories (org_id, category_id, name)
         SELECT $1, category_id, name
         FROM public.categories
         WHERE org_id = $2
         ON CONFLICT (org_id, category_id) DO NOTHING`,
        [targetOrgId, DEMO_ORG_ID],
      );

      await client.query(
        `INSERT INTO public.customers (org_id, customer_id, name, email, city, created_at)
         SELECT $1, customer_id, name, email, city, created_at
         FROM public.customers
         WHERE org_id = $2
         ON CONFLICT (org_id, customer_id) DO NOTHING`,
        [targetOrgId, DEMO_ORG_ID],
      );

      await client.query(
        `INSERT INTO public.products (org_id, product_id, category_id, name, catalog_price)
         SELECT $1, product_id, category_id, name, catalog_price
         FROM public.products
         WHERE org_id = $2
         ON CONFLICT (org_id, product_id) DO NOTHING`,
        [targetOrgId, DEMO_ORG_ID],
      );

      await client.query(
        `INSERT INTO public.orders (org_id, order_id, customer_id, order_date, status)
         SELECT $1, order_id, customer_id, order_date, status
         FROM public.orders
         WHERE org_id = $2
         ON CONFLICT (org_id, order_id) DO NOTHING`,
        [targetOrgId, DEMO_ORG_ID],
      );

      await client.query(
        `INSERT INTO public.order_items (org_id, order_id, line_no, product_id, quantity, unit_price)
         SELECT $1, order_id, line_no, product_id, quantity, unit_price
         FROM public.order_items
         WHERE org_id = $2
         ON CONFLICT (org_id, order_id, line_no) DO NOTHING`,
        [targetOrgId, DEMO_ORG_ID],
      );

      const existingStaging = await client.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM staging.flat_sales WHERE org_id = $1",
        [targetOrgId],
      );
      if (Number(existingStaging.rows[0]?.count ?? "0") === 0) {
        await client.query(
          `INSERT INTO staging.flat_sales (
             org_id, order_ref, order_date, status,
             customer_name, customer_email, customer_city,
             product_name, category_name, quantity_text, unit_price_text
           )
           SELECT
             $1, order_ref, order_date, status,
             customer_name, customer_email, customer_city,
             product_name, category_name, quantity_text, unit_price_text
           FROM staging.flat_sales
           WHERE org_id = $2`,
          [targetOrgId, DEMO_ORG_ID],
        );
      }

      await client.query("COMMIT");
      console.log(`Seeded sample sales data into org_id=${targetOrgId}.`);
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    }
  });
}

const targetOrgId = process.argv[2]?.trim() ?? "";
seedOrg(targetOrgId).catch((err) => {
  console.error("Seed failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
