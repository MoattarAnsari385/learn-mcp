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
    // FORCE ROW LEVEL SECURITY applies to the table owner too, so read demo-stockroom
    // under its own tenant context first, then insert under targetOrgId's context.
    await client.query("BEGIN");
    let categories: Array<{ category_id: string; name: string }> = [];
    let customers: Array<{
      customer_id: string;
      name: string;
      email: string;
      city: string;
      created_at: Date;
    }> = [];
    let products: Array<{
      product_id: string;
      category_id: string;
      name: string;
      catalog_price: string;
    }> = [];
    let orders: Array<{
      order_id: string;
      customer_id: string;
      order_date: Date;
      status: string;
    }> = [];
    let orderItems: Array<{
      order_id: string;
      line_no: number;
      product_id: string;
      quantity: number;
      unit_price: string;
    }> = [];
    let flatSales: Array<{
      order_ref: string;
      order_date: string;
      status: string;
      customer_name: string;
      customer_email: string;
      customer_city: string;
      product_name: string;
      category_name: string;
      quantity_text: string;
      unit_price_text: string;
    }> = [];

    try {
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [
        DEMO_ORG_ID,
      ]);
      categories = (
        await client.query(
          "SELECT category_id, name FROM public.categories WHERE org_id = $1",
          [DEMO_ORG_ID],
        )
      ).rows;
      customers = (
        await client.query(
          "SELECT customer_id, name, email, city, created_at FROM public.customers WHERE org_id = $1",
          [DEMO_ORG_ID],
        )
      ).rows;
      products = (
        await client.query(
          "SELECT product_id, category_id, name, catalog_price FROM public.products WHERE org_id = $1",
          [DEMO_ORG_ID],
        )
      ).rows;
      orders = (
        await client.query(
          "SELECT order_id, customer_id, order_date, status FROM public.orders WHERE org_id = $1",
          [DEMO_ORG_ID],
        )
      ).rows;
      orderItems = (
        await client.query(
          "SELECT order_id, line_no, product_id, quantity, unit_price FROM public.order_items WHERE org_id = $1",
          [DEMO_ORG_ID],
        )
      ).rows;
      flatSales = (
        await client.query(
          `SELECT order_ref, order_date, status, customer_name, customer_email,
                  customer_city, product_name, category_name, quantity_text, unit_price_text
           FROM staging.flat_sales WHERE org_id = $1`,
          [DEMO_ORG_ID],
        )
      ).rows;
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    }

    await client.query("BEGIN");
    try {
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [
        targetOrgId,
      ]);

      for (const c of categories) {
        await client.query(
          `INSERT INTO public.categories (org_id, category_id, name)
           VALUES ($1, $2, $3)
           ON CONFLICT (org_id, category_id) DO NOTHING`,
          [targetOrgId, c.category_id, c.name],
        );
      }

      for (const cu of customers) {
        await client.query(
          `INSERT INTO public.customers (org_id, customer_id, name, email, city, created_at)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (org_id, customer_id) DO NOTHING`,
          [targetOrgId, cu.customer_id, cu.name, cu.email, cu.city, cu.created_at],
        );
      }

      for (const p of products) {
        await client.query(
          `INSERT INTO public.products (org_id, product_id, category_id, name, catalog_price)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (org_id, product_id) DO NOTHING`,
          [targetOrgId, p.product_id, p.category_id, p.name, p.catalog_price],
        );
      }

      for (const o of orders) {
        await client.query(
          `INSERT INTO public.orders (org_id, order_id, customer_id, order_date, status)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (org_id, order_id) DO NOTHING`,
          [targetOrgId, o.order_id, o.customer_id, o.order_date, o.status],
        );
      }

      for (const oi of orderItems) {
        await client.query(
          `INSERT INTO public.order_items (org_id, order_id, line_no, product_id, quantity, unit_price)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (org_id, order_id, line_no) DO NOTHING`,
          [
            targetOrgId,
            oi.order_id,
            oi.line_no,
            oi.product_id,
            oi.quantity,
            oi.unit_price,
          ],
        );
      }

      const existingStaging = await client.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM staging.flat_sales WHERE org_id = $1",
        [targetOrgId],
      );
      if (Number(existingStaging.rows[0]?.count ?? "0") === 0) {
        for (const f of flatSales) {
          await client.query(
            `INSERT INTO staging.flat_sales (
               org_id, order_ref, order_date, status,
               customer_name, customer_email, customer_city,
               product_name, category_name, quantity_text, unit_price_text
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
            [
              targetOrgId,
              f.order_ref,
              f.order_date,
              f.status,
              f.customer_name,
              f.customer_email,
              f.customer_city,
              f.product_name,
              f.category_name,
              f.quantity_text,
              f.unit_price_text,
            ],
          );
        }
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
