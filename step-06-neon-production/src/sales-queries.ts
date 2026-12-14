import type { Client } from "pg";
import { z } from "zod";

export const BusinessQuestionSchema = z.enum([
  "monthly_revenue",
  "top_products",
  "best_customers",
  "revenue_by_category",
  "orders_by_city",
  "average_order_value",
  "repeat_customers",
  "pending_orders",
  "price_vs_catalog_diff",
  "quarterly_growth",
]);

export type BusinessQuestion = z.infer<typeof BusinessQuestionSchema>;

export const DesignComparisonSchema = z.enum([
  "customer_cities",
  "product_prices",
  "multi_product_cells",
  "order_totals",
]);

export type DesignComparison = z.infer<typeof DesignComparisonSchema>;

const NORMALIZED_TABLES = [
  "customers",
  "categories",
  "products",
  "orders",
  "order_items",
] as const;

export async function describeSalesSchema(client: Client) {
  const columnsResult = await client.query<{
    table_name: string;
    column_name: string;
    data_type: string;
    is_nullable: string;
  }>(
    `SELECT table_name, column_name, data_type, is_nullable
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = ANY($1::text[])
     ORDER BY table_name, ordinal_position`,
    [NORMALIZED_TABLES],
  );

  const constraintsResult = await client.query<{
    table_name: string;
    constraint_name: string;
    constraint_type: string;
    columns: string;
  }>(
    `SELECT
       tc.table_name,
       tc.constraint_name,
       tc.constraint_type,
       string_agg(kcu.column_name, ', ' ORDER BY kcu.ordinal_position) AS columns
     FROM information_schema.table_constraints tc
     LEFT JOIN information_schema.key_column_usage kcu
       ON tc.constraint_schema = kcu.constraint_schema
      AND tc.constraint_name = kcu.constraint_name
      AND tc.table_name = kcu.table_name
     WHERE tc.table_schema = 'public'
       AND tc.table_name = ANY($1::text[])
     GROUP BY tc.table_name, tc.constraint_name, tc.constraint_type
     ORDER BY tc.table_name, tc.constraint_type, tc.constraint_name`,
    [NORMALIZED_TABLES],
  );

  const tables = NORMALIZED_TABLES.map((tableName) => ({
    table: tableName,
    columns: columnsResult.rows
      .filter((r) => r.table_name === tableName)
      .map((r) => ({
        name: r.column_name,
        type: r.data_type,
        nullable: r.is_nullable === "YES",
      })),
    constraints: constraintsResult.rows
      .filter((r) => r.table_name === tableName)
      .map((r) => ({
        name: r.constraint_name,
        type: r.constraint_type,
        columns: r.columns ?? "",
      })),
  }));

  return { tables };
}

const QUESTION_SQL: Record<
  BusinessQuestion,
  { summary: string; sql: string }
> = {
  monthly_revenue: {
    summary: "Paid revenue and order count grouped by month.",
    sql: `SELECT
            to_char(date_trunc('month', o.order_date), 'YYYY-MM') AS month,
            COUNT(DISTINCT o.order_id)::int AS order_count,
            ROUND(SUM(oi.quantity * oi.unit_price), 2)::text AS revenue
          FROM public.orders o
          JOIN public.order_items oi
            ON oi.org_id = o.org_id AND oi.order_id = o.order_id
          WHERE o.org_id = $1 AND o.status = 'paid'
          GROUP BY 1
          ORDER BY 1 ASC`,
  },
  top_products: {
    summary: "Products ranked by paid revenue and total units sold.",
    sql: `SELECT
            p.product_id,
            p.name AS product_name,
            c.name AS category_name,
            SUM(oi.quantity)::int AS units_sold,
            ROUND(SUM(oi.quantity * oi.unit_price), 2)::text AS revenue
          FROM public.order_items oi
          JOIN public.orders o
            ON o.org_id = oi.org_id AND o.order_id = oi.order_id
          JOIN public.products p
            ON p.org_id = oi.org_id AND p.product_id = oi.product_id
          JOIN public.categories c
            ON c.org_id = p.org_id AND c.category_id = p.category_id
          WHERE oi.org_id = $1 AND o.status = 'paid'
          GROUP BY p.product_id, p.name, c.name
          ORDER BY SUM(oi.quantity * oi.unit_price) DESC, units_sold DESC`,
  },
  best_customers: {
    summary: "Customers ranked by total paid spend and order count.",
    sql: `SELECT
            cu.customer_id,
            cu.name AS customer_name,
            cu.city,
            COUNT(DISTINCT o.order_id)::int AS order_count,
            ROUND(SUM(oi.quantity * oi.unit_price), 2)::text AS total_spend
          FROM public.customers cu
          JOIN public.orders o
            ON o.org_id = cu.org_id AND o.customer_id = cu.customer_id
          JOIN public.order_items oi
            ON oi.org_id = o.org_id AND oi.order_id = o.order_id
          WHERE cu.org_id = $1 AND o.status = 'paid'
          GROUP BY cu.customer_id, cu.name, cu.city
          ORDER BY SUM(oi.quantity * oi.unit_price) DESC, order_count DESC`,
  },
  revenue_by_category: {
    summary: "Paid revenue and units sold grouped by product category.",
    sql: `SELECT
            c.name AS category_name,
            SUM(oi.quantity)::int AS units_sold,
            ROUND(SUM(oi.quantity * oi.unit_price), 2)::text AS revenue
          FROM public.categories c
          JOIN public.products p
            ON p.org_id = c.org_id AND p.category_id = c.category_id
          JOIN public.order_items oi
            ON oi.org_id = p.org_id AND oi.product_id = p.product_id
          JOIN public.orders o
            ON o.org_id = oi.org_id AND o.order_id = oi.order_id
          WHERE c.org_id = $1 AND o.status = 'paid'
          GROUP BY c.name
          ORDER BY SUM(oi.quantity * oi.unit_price) DESC`,
  },
  orders_by_city: {
    summary: "Paid orders and revenue grouped by the customer's canonical city.",
    sql: `SELECT
            cu.city,
            COUNT(DISTINCT o.order_id)::int AS order_count,
            ROUND(SUM(oi.quantity * oi.unit_price), 2)::text AS revenue
          FROM public.customers cu
          JOIN public.orders o
            ON o.org_id = cu.org_id AND o.customer_id = cu.customer_id
          JOIN public.order_items oi
            ON oi.org_id = o.org_id AND oi.order_id = o.order_id
          WHERE cu.org_id = $1 AND o.status = 'paid'
          GROUP BY cu.city
          ORDER BY SUM(oi.quantity * oi.unit_price) DESC`,
  },
  average_order_value: {
    summary: "Overall paid order count, total revenue, and average order value.",
    sql: `WITH order_totals AS (
            SELECT
              o.order_id,
              SUM(oi.quantity * oi.unit_price) AS order_total
            FROM public.orders o
            JOIN public.order_items oi
              ON oi.org_id = o.org_id AND oi.order_id = o.order_id
            WHERE o.org_id = $1 AND o.status = 'paid'
            GROUP BY o.order_id
          )
          SELECT
            COUNT(*)::int AS paid_order_count,
            ROUND(COALESCE(SUM(order_total), 0), 2)::text AS total_revenue,
            ROUND(COALESCE(AVG(order_total), 0), 2)::text AS average_order_value
          FROM order_totals`,
  },
  repeat_customers: {
    summary: "Customers with two or more orders across all statuses.",
    sql: `SELECT
            cu.customer_id,
            cu.name AS customer_name,
            cu.city,
            COUNT(o.order_id)::int AS order_count
          FROM public.customers cu
          JOIN public.orders o
            ON o.org_id = cu.org_id AND o.customer_id = cu.customer_id
          WHERE cu.org_id = $1
          GROUP BY cu.customer_id, cu.name, cu.city
          HAVING COUNT(o.order_id) >= 2
          ORDER BY order_count DESC, cu.name ASC`,
  },
  pending_orders: {
    summary: "Orders currently in pending status with customer and line total.",
    sql: `SELECT
            o.order_id,
            o.order_date::text AS order_date,
            cu.name AS customer_name,
            ROUND(SUM(oi.quantity * oi.unit_price), 2)::text AS order_total
          FROM public.orders o
          JOIN public.customers cu
            ON cu.org_id = o.org_id AND cu.customer_id = o.customer_id
          JOIN public.order_items oi
            ON oi.org_id = o.org_id AND oi.order_id = o.order_id
          WHERE o.org_id = $1 AND o.status = 'pending'
          GROUP BY o.order_id, o.order_date, cu.name
          ORDER BY o.order_date ASC`,
  },
  price_vs_catalog_diff: {
    summary:
      "Order lines where the historical sale unit_price differs from the current catalog_price.",
    sql: `SELECT
            o.order_id,
            o.order_date::text AS order_date,
            p.name AS product_name,
            oi.quantity,
            oi.unit_price::text AS sale_unit_price,
            p.catalog_price::text AS current_catalog_price
          FROM public.order_items oi
          JOIN public.orders o
            ON o.org_id = oi.org_id AND o.order_id = oi.order_id
          JOIN public.products p
            ON p.org_id = oi.org_id AND p.product_id = oi.product_id
          WHERE oi.org_id = $1
            AND oi.unit_price <> p.catalog_price
          ORDER BY o.order_date ASC, o.order_id ASC`,
  },
  quarterly_growth: {
    summary: "Paid revenue and order count grouped by calendar quarter.",
    sql: `SELECT
            EXTRACT(YEAR FROM o.order_date)::int || '-Q' || EXTRACT(QUARTER FROM o.order_date)::int AS quarter,
            COUNT(DISTINCT o.order_id)::int AS order_count,
            ROUND(SUM(oi.quantity * oi.unit_price), 2)::text AS revenue
          FROM public.orders o
          JOIN public.order_items oi
            ON oi.org_id = o.org_id AND oi.order_id = o.order_id
          WHERE o.org_id = $1 AND o.status = 'paid'
          GROUP BY EXTRACT(YEAR FROM o.order_date), EXTRACT(QUARTER FROM o.order_date)
          ORDER BY 1 ASC`,
  },
};

export async function runBusinessQuestion(
  client: Client,
  orgId: string,
  question: BusinessQuestion,
) {
  const spec = QUESTION_SQL[question];
  const result = await client.query<Record<string, unknown>>(spec.sql, [orgId]);
  return {
    question,
    summary: spec.summary,
    rowCount: result.rows.length,
    rows: result.rows,
  };
}

export async function runDesignComparison(
  client: Client,
  orgId: string,
  comparison: DesignComparison,
) {
  switch (comparison) {
    case "customer_cities": {
      const flat = await client.query<Record<string, unknown>>(
        `SELECT
           customer_email,
           customer_name,
           array_agg(DISTINCT customer_city ORDER BY customer_city) AS cities_in_flat_table,
           COUNT(*)::int AS row_count
         FROM staging.flat_sales
         WHERE org_id = $1
         GROUP BY customer_email, customer_name
         HAVING COUNT(DISTINCT customer_city) > 1`,
        [orgId],
      );
      const normalized = await client.query<Record<string, unknown>>(
        `SELECT email, name, city
         FROM public.customers
         WHERE org_id = $1
         ORDER BY name`,
        [orgId],
      );
      return {
        comparison,
        anomaly:
          "Update anomaly: in staging.flat_sales, Amina Tariq has both 'Islamabad' and 'Lahore' because her city is repeated on every order row. In the 3NF customers table, each customer has one canonical city.",
        flatResult: flat.rows,
        normalizedResult: normalized.rows,
      };
    }

    case "product_prices": {
      const flat = await client.query<Record<string, unknown>>(
        `SELECT
           product_name,
           array_agg(DISTINCT unit_price_text ORDER BY unit_price_text) AS prices_in_flat_table
         FROM staging.flat_sales
         WHERE org_id = $1
           AND position(',' in product_name) = 0
         GROUP BY product_name
         HAVING COUNT(DISTINCT unit_price_text) > 1`,
        [orgId],
      );
      const normalized = await client.query<Record<string, unknown>>(
        `SELECT
           p.name AS product_name,
           p.catalog_price::text AS catalog_price,
           COUNT(oi.order_id)::int AS order_line_count,
           MIN(oi.unit_price)::text AS min_historical_sale_price,
           MAX(oi.unit_price)::text AS max_historical_sale_price
         FROM public.products p
         JOIN public.order_items oi
           ON oi.org_id = p.org_id AND oi.product_id = p.product_id
         WHERE p.org_id = $1
         GROUP BY p.product_id, p.name, p.catalog_price
         HAVING MIN(oi.unit_price) <> MAX(oi.unit_price)`,
        [orgId],
      );
      return {
        comparison,
        anomaly:
          "Catalog vs. sale price: products.catalog_price holds one current price, while order_items.unit_price intentionally keeps the historical price at the time of sale so old invoices do not change.",
        flatResult: flat.rows,
        normalizedResult: normalized.rows,
      };
    }

    case "multi_product_cells": {
      const flat = await client.query<Record<string, unknown>>(
        `SELECT order_ref, product_name, quantity_text, unit_price_text
         FROM staging.flat_sales
         WHERE org_id = $1
           AND position(',' in product_name) > 0
         ORDER BY order_ref`,
        [orgId],
      );
      const normalized = await client.query<Record<string, unknown>>(
        `SELECT o.order_id, oi.line_no, p.name AS product_name, oi.quantity, oi.unit_price::text
         FROM public.orders o
         JOIN public.order_items oi
           ON oi.org_id = o.org_id AND oi.order_id = o.order_id
         JOIN public.products p
           ON p.org_id = oi.org_id AND p.product_id = oi.product_id
         WHERE o.org_id = $1
           AND o.order_id IN (
             SELECT order_ref FROM staging.flat_sales
             WHERE org_id = $1 AND position(',' in product_name) > 0
           )
         ORDER BY o.order_id, oi.line_no`,
        [orgId],
      );
      return {
        comparison,
        anomaly:
          "First normal form (1NF) violation: staging.flat_sales packs multiple products, quantities, and prices into comma-separated text cells, preventing SQL arithmetic and foreign keys. The 3NF order_items table stores one atomic row per line.",
        flatResult: flat.rows,
        normalizedResult: normalized.rows,
      };
    }

    case "order_totals": {
      const flat = await client.query<Record<string, unknown>>(
        `SELECT
           COUNT(*)::int AS flat_row_count,
           COUNT(*) FILTER (WHERE position(',' in product_name) > 0)::int AS non_atomic_rows_unusable_by_simple_sum
         FROM staging.flat_sales
         WHERE org_id = $1 AND status = 'paid'`,
        [orgId],
      );
      const normalized = await client.query<Record<string, unknown>>(
        `SELECT
           COUNT(DISTINCT o.order_id)::int AS paid_order_count,
           ROUND(SUM(oi.quantity * oi.unit_price), 2)::text AS exact_paid_revenue
         FROM public.orders o
         JOIN public.order_items oi
           ON oi.org_id = o.org_id AND oi.order_id = o.order_id
         WHERE o.org_id = $1 AND o.status = 'paid'`,
        [orgId],
      );
      return {
        comparison,
        anomaly:
          "Aggregation integrity: in staging.flat_sales, multi-product text cells cannot be summed with numeric SQL without splitting strings first. In 3NF, SUM(quantity * unit_price) is exact and constraint-checked.",
        flatResult: flat.rows,
        normalizedResult: normalized.rows,
      };
    }
  }
}

const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date format.");

export const OrderStatusSchema = z.enum(["paid", "pending", "cancelled"]);

export const ListOrdersInputSchema = z.object({
  fromDate: IsoDateSchema.optional(),
  toDate: IsoDateSchema.optional(),
  customerId: z.string().min(1).max(64).optional(),
  productId: z.string().min(1).max(64).optional(),
  status: OrderStatusSchema.optional(),
  limit: z.number().int().min(1).max(25).default(10),
  cursor: z.string().min(1).max(256).optional(),
});

export type ListOrdersInput = z.infer<typeof ListOrdersInputSchema>;

const OrderCursorSchema = z.object({
  orderDate: IsoDateSchema,
  orderId: z.string().min(1).max(64),
});

function encodeOrderCursor(orderDate: string, orderId: string): string {
  return Buffer.from(JSON.stringify({ orderDate, orderId }), "utf8").toString(
    "base64url",
  );
}

function decodeOrderCursor(cursor: string): { orderDate: string; orderId: string } {
  try {
    const raw = Buffer.from(cursor, "base64url").toString("utf8");
    return OrderCursorSchema.parse(JSON.parse(raw));
  } catch {
    throw new Error("Invalid pagination cursor. Omit cursor to start from the first page.");
  }
}

export async function listOrders(
  client: Client,
  orgId: string,
  input: ListOrdersInput,
) {
  const params: unknown[] = [orgId];
  const conditions: string[] = ["o.org_id = $1"];

  if (input.fromDate) {
    params.push(input.fromDate);
    conditions.push(`o.order_date >= $${params.length}::date`);
  }
  if (input.toDate) {
    params.push(input.toDate);
    conditions.push(`o.order_date <= $${params.length}::date`);
  }
  if (input.customerId) {
    params.push(input.customerId);
    conditions.push(`o.customer_id = $${params.length}`);
  }
  if (input.status) {
    params.push(input.status);
    conditions.push(`o.status = $${params.length}`);
  }
  if (input.productId) {
    params.push(input.productId);
    conditions.push(
      `EXISTS (
         SELECT 1 FROM public.order_items oi_filter
         WHERE oi_filter.org_id = o.org_id
           AND oi_filter.order_id = o.order_id
           AND oi_filter.product_id = $${params.length}
       )`,
    );
  }
  if (input.cursor) {
    const decoded = decodeOrderCursor(input.cursor);
    params.push(decoded.orderDate);
    const dateParam = `$${params.length}::date`;
    params.push(decoded.orderId);
    const idParam = `$${params.length}`;
    conditions.push(`(o.order_date, o.order_id) < (${dateParam}, ${idParam})`);
  }

  params.push(input.limit + 1);
  const limitParam = `$${params.length}`;

  const result = await client.query<{
    order_id: string;
    order_date: string;
    status: string;
    customer_id: string;
    customer_name: string;
    item_count: number;
    total_amount: string;
  }>(
    `SELECT
       o.order_id,
       to_char(o.order_date, 'YYYY-MM-DD') AS order_date,
       o.status,
       o.customer_id,
       cu.name AS customer_name,
       COUNT(oi.line_no)::int AS item_count,
       COALESCE(ROUND(SUM(oi.quantity * oi.unit_price), 2), 0)::text AS total_amount
     FROM public.orders o
     JOIN public.customers cu
       ON cu.org_id = o.org_id AND cu.customer_id = o.customer_id
     LEFT JOIN public.order_items oi
       ON oi.org_id = o.org_id AND oi.order_id = o.order_id
     WHERE ${conditions.join(" AND ")}
     GROUP BY o.order_id, o.order_date, o.status, o.customer_id, cu.name
     ORDER BY o.order_date DESC, o.order_id DESC
     LIMIT ${limitParam}`,
    params,
  );

  const hasMore = result.rows.length > input.limit;
  const pageRows = result.rows.slice(0, input.limit).map((r) => ({
    orderId: r.order_id,
    orderDate: r.order_date,
    status: r.status,
    customerId: r.customer_id,
    customerName: r.customer_name,
    itemCount: r.item_count,
    totalAmount: r.total_amount,
  }));

  const last = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && last ? encodeOrderCursor(last.orderDate, last.orderId) : null;

  return {
    orders: pageRows,
    hasMore,
    nextCursor,
  };
}

export const SalesSummaryGroupBySchema = z.enum(["month", "product", "customer"]);

export const SalesSummaryInputSchema = z.object({
  groupBy: SalesSummaryGroupBySchema,
  fromDate: IsoDateSchema.optional(),
  toDate: IsoDateSchema.optional(),
  limit: z.number().int().min(1).max(25).default(12),
});

export type SalesSummaryInput = z.infer<typeof SalesSummaryInputSchema>;

export async function getSalesSummary(
  client: Client,
  orgId: string,
  input: SalesSummaryInput,
) {
  const params: unknown[] = [orgId];
  const conditions: string[] = ["o.org_id = $1", "o.status = 'paid'"];

  if (input.fromDate) {
    params.push(input.fromDate);
    conditions.push(`o.order_date >= $${params.length}::date`);
  }
  if (input.toDate) {
    params.push(input.toDate);
    conditions.push(`o.order_date <= $${params.length}::date`);
  }

  params.push(input.limit);
  const limitParam = `$${params.length}`;
  const whereSql = conditions.join(" AND ");

  switch (input.groupBy) {
    case "month": {
      const res = await client.query<{
        month: string;
        order_count: number;
        revenue: string;
      }>(
        `SELECT
           to_char(date_trunc('month', o.order_date), 'YYYY-MM') AS month,
           COUNT(DISTINCT o.order_id)::int AS order_count,
           ROUND(SUM(oi.quantity * oi.unit_price), 2)::text AS revenue
         FROM public.orders o
         JOIN public.order_items oi
           ON oi.org_id = o.org_id AND oi.order_id = o.order_id
         WHERE ${whereSql}
         GROUP BY 1
         ORDER BY 1 ASC
         LIMIT ${limitParam}`,
        params,
      );
      return { groupBy: input.groupBy, rows: res.rows };
    }

    case "product": {
      const res = await client.query<{
        product_id: string;
        product_name: string;
        category_name: string;
        units_sold: number;
        revenue: string;
      }>(
        `SELECT
           p.product_id,
           p.name AS product_name,
           c.name AS category_name,
           SUM(oi.quantity)::int AS units_sold,
           ROUND(SUM(oi.quantity * oi.unit_price), 2)::text AS revenue
         FROM public.order_items oi
         JOIN public.orders o
           ON o.org_id = oi.org_id AND o.order_id = oi.order_id
         JOIN public.products p
           ON p.org_id = oi.org_id AND p.product_id = oi.product_id
         JOIN public.categories c
           ON c.org_id = p.org_id AND c.category_id = p.category_id
         WHERE ${whereSql}
         GROUP BY p.product_id, p.name, c.name
         ORDER BY SUM(oi.quantity * oi.unit_price) DESC, units_sold DESC
         LIMIT ${limitParam}`,
        params,
      );
      return { groupBy: input.groupBy, rows: res.rows };
    }

    case "customer": {
      const res = await client.query<{
        customer_id: string;
        customer_name: string;
        city: string;
        order_count: number;
        total_spend: string;
      }>(
        `SELECT
           cu.customer_id,
           cu.name AS customer_name,
           cu.city,
           COUNT(DISTINCT o.order_id)::int AS order_count,
           ROUND(SUM(oi.quantity * oi.unit_price), 2)::text AS total_spend
         FROM public.customers cu
         JOIN public.orders o
           ON o.org_id = cu.org_id AND o.customer_id = cu.customer_id
         JOIN public.order_items oi
           ON oi.org_id = o.org_id AND oi.order_id = o.order_id
         WHERE ${whereSql}
         GROUP BY cu.customer_id, cu.name, cu.city
         ORDER BY SUM(oi.quantity * oi.unit_price) DESC, order_count DESC
         LIMIT ${limitParam}`,
        params,
      );
      return { groupBy: input.groupBy, rows: res.rows };
    }
  }
}

export const CreateOrderInputSchema = z.object({
  customerId: z.string().min(1).max(64),
  orderDate: IsoDateSchema.optional(),
  status: z.enum(["pending", "paid"]).default("pending"),
  items: z
    .array(
      z.object({
        productId: z.string().min(1).max(64),
        quantity: z.number().int().min(1).max(1000),
      }),
    )
    .min(1)
    .max(20),
});

export type CreateOrderInput = z.infer<typeof CreateOrderInputSchema>;

export async function createOrder(
  client: Client,
  orgId: string,
  input: CreateOrderInput,
) {
  const seenProducts = new Set<string>();
  for (const item of input.items) {
    if (seenProducts.has(item.productId)) {
      throw new Error(
        `Duplicate productId "${item.productId}" in order items. Combine quantities into a single line.`,
      );
    }
    seenProducts.add(item.productId);
  }

  const customerRes = await client.query<{ customer_id: string; name: string }>(
    `SELECT customer_id, name
     FROM public.customers
     WHERE org_id = $1 AND customer_id = $2
     LIMIT 1`,
    [orgId, input.customerId],
  );
  if (customerRes.rows.length === 0) {
    // Identical message whether the ID is missing or belongs to another company.
    throw new Error("Customer not found.");
  }

  const productIds = input.items.map((i) => i.productId);
  const productsRes = await client.query<{
    product_id: string;
    name: string;
    catalog_price: string;
  }>(
    `SELECT product_id, name, catalog_price::text AS catalog_price
     FROM public.products
     WHERE org_id = $1 AND product_id = ANY($2::text[])`,
    [orgId, productIds],
  );

  const productById = new Map(productsRes.rows.map((p) => [p.product_id, p]));
  for (const item of input.items) {
    if (!productById.has(item.productId)) {
      throw new Error("Product not found.");
    }
  }

  const orderDate = input.orderDate ?? new Date().toISOString().slice(0, 10);
  const orderId = `ord_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;

  await client.query(
    `INSERT INTO public.orders (org_id, order_id, customer_id, order_date, status)
     VALUES ($1, $2, $3, $4::date, $5)`,
    [orgId, orderId, input.customerId, orderDate, input.status],
  );

  const createdItems: Array<{
    lineNo: number;
    productId: string;
    productName: string;
    quantity: number;
    unitPrice: string;
  }> = [];

  let totalCents = 0;
  for (let idx = 0; idx < input.items.length; idx++) {
    const item = input.items[idx]!;
    const product = productById.get(item.productId)!;
    const lineNo = idx + 1;

    await client.query(
      `INSERT INTO public.order_items (org_id, order_id, line_no, product_id, quantity, unit_price)
       VALUES ($1, $2, $3, $4, $5, $6::numeric)`,
      [orgId, orderId, lineNo, item.productId, item.quantity, product.catalog_price],
    );

    totalCents += Math.round(Number(product.catalog_price) * 100) * item.quantity;
    createdItems.push({
      lineNo,
      productId: item.productId,
      productName: product.name,
      quantity: item.quantity,
      unitPrice: product.catalog_price,
    });
  }

  return {
    orderId,
    orderDate,
    status: input.status,
    customerId: input.customerId,
    customerName: customerRes.rows[0]!.name,
    totalAmount: (totalCents / 100).toFixed(2),
    items: createdItems,
  };
}
