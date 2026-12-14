-- Prompt 5 (1NF): First Normal Form
-- Rule: Every cell must hold a single atomic value; no repeating groups.
-- Breaking columns in staging.flat_sales:
--   product_name, category_name, quantity_text, unit_price_text contain
--   comma-separated lists of multiple products on the same row.

CREATE TABLE IF NOT EXISTS public.sales_1nf (
  org_id TEXT NOT NULL,
  order_ref TEXT NOT NULL,
  line_no INTEGER NOT NULL,
  order_date DATE NOT NULL,
  status TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_city TEXT NOT NULL,
  product_name TEXT NOT NULL,
  category_name TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price NUMERIC(10, 2) NOT NULL,
  PRIMARY KEY (org_id, order_ref, line_no)
);

WITH split_lines AS (
  SELECT
    fs.row_id,
    fs.org_id,
    fs.order_ref,
    fs.order_date,
    fs.status,
    fs.customer_name,
    fs.customer_email,
    fs.customer_city,
    btrim(p.val) AS product_name,
    btrim(c.val) AS category_name,
    btrim(q.val)::INTEGER AS quantity,
    btrim(u.val)::NUMERIC(10, 2) AS unit_price,
    p.ord AS item_ord
  FROM staging.flat_sales fs
  CROSS JOIN LATERAL unnest(
    string_to_array(fs.product_name, ','),
    string_to_array(fs.category_name, ','),
    string_to_array(fs.quantity_text, ','),
    string_to_array(fs.unit_price_text, ',')
  ) WITH ORDINALITY AS t(p_val, c_val, q_val, u_val, ord)
  CROSS JOIN LATERAL (SELECT t.p_val AS val, t.ord) p
  CROSS JOIN LATERAL (SELECT t.c_val AS val) c
  CROSS JOIN LATERAL (SELECT t.q_val AS val) q
  CROSS JOIN LATERAL (SELECT t.u_val AS val) u
)
INSERT INTO public.sales_1nf (
  org_id,
  order_ref,
  line_no,
  order_date,
  status,
  customer_name,
  customer_email,
  customer_city,
  product_name,
  category_name,
  quantity,
  unit_price
)
SELECT
  org_id,
  order_ref,
  ROW_NUMBER() OVER (PARTITION BY org_id, order_ref ORDER BY row_id, item_ord) AS line_no,
  order_date,
  status,
  customer_name,
  customer_email,
  customer_city,
  product_name,
  category_name,
  quantity,
  unit_price
FROM split_lines
ON CONFLICT (org_id, order_ref, line_no) DO NOTHING;
