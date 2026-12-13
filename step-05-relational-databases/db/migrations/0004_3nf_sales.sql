-- Prompt 5 (3NF): Third Normal Form + Multi-Tenant Keys & Constraints
-- Rule: No non-key column may depend on another non-key column (no transitive dependencies).
-- Breaking columns in 2NF tables:
--   - orders_2nf: customer_name, customer_email, customer_city depend on the customer,
--     not on the order.
--   - order_lines_2nf: category_name depends on the product, not on the order line.
-- Deliberate copy kept on purpose:
--   - order_items.unit_price is kept on each order line (breaking 3NF on purpose)
--     so historical invoices preserve the price at the time of sale even when
--     products.catalog_price changes later.

CREATE TABLE IF NOT EXISTS public.customers (
  org_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  city TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, customer_id),
  UNIQUE (org_id, email)
);

CREATE TABLE IF NOT EXISTS public.categories (
  org_id TEXT NOT NULL,
  category_id TEXT NOT NULL,
  name TEXT NOT NULL,
  PRIMARY KEY (org_id, category_id),
  UNIQUE (org_id, name)
);

CREATE TABLE IF NOT EXISTS public.products (
  org_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  category_id TEXT NOT NULL,
  name TEXT NOT NULL,
  catalog_price NUMERIC(10, 2) NOT NULL CHECK (catalog_price >= 0),
  PRIMARY KEY (org_id, product_id),
  UNIQUE (org_id, name),
  FOREIGN KEY (org_id, category_id) REFERENCES public.categories (org_id, category_id)
);

CREATE TABLE IF NOT EXISTS public.orders (
  org_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  order_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('paid', 'pending', 'cancelled')),
  PRIMARY KEY (org_id, order_id),
  FOREIGN KEY (org_id, customer_id) REFERENCES public.customers (org_id, customer_id)
);

CREATE TABLE IF NOT EXISTS public.order_items (
  org_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  line_no INTEGER NOT NULL CHECK (line_no > 0),
  product_id TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
  PRIMARY KEY (org_id, order_id, line_no),
  FOREIGN KEY (org_id, order_id) REFERENCES public.orders (org_id, order_id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, product_id) REFERENCES public.products (org_id, product_id)
);

-- Populate customers (taking each customer's latest city by order_date)
INSERT INTO public.customers (org_id, customer_id, name, email, city)
SELECT DISTINCT ON (org_id, customer_email)
  org_id,
  'cust_' || substr(md5(customer_email), 1, 8) AS customer_id,
  customer_name,
  customer_email,
  customer_city
FROM public.orders_2nf
ORDER BY org_id, customer_email, order_date DESC, order_ref DESC
ON CONFLICT (org_id, customer_id) DO NOTHING;

-- Populate categories
INSERT INTO public.categories (org_id, category_id, name)
SELECT DISTINCT
  org_id,
  'cat_' || substr(md5(category_name), 1, 8) AS category_id,
  category_name
FROM public.order_lines_2nf
ON CONFLICT (org_id, category_id) DO NOTHING;

-- Populate products (taking the latest catalog price seen in 2025)
INSERT INTO public.products (org_id, product_id, category_id, name, catalog_price)
SELECT DISTINCT ON (l.org_id, l.product_name)
  l.org_id,
  'prod_' || substr(md5(l.product_name), 1, 8) AS product_id,
  'cat_' || substr(md5(l.category_name), 1, 8) AS category_id,
  l.product_name,
  l.unit_price AS catalog_price
FROM public.order_lines_2nf l
JOIN public.orders_2nf o
  ON o.org_id = l.org_id AND o.order_ref = l.order_ref
ORDER BY l.org_id, l.product_name, o.order_date DESC, o.order_ref DESC
ON CONFLICT (org_id, product_id) DO NOTHING;

-- Populate orders
INSERT INTO public.orders (org_id, order_id, customer_id, order_date, status)
SELECT
  o.org_id,
  o.order_ref AS order_id,
  'cust_' || substr(md5(o.customer_email), 1, 8) AS customer_id,
  o.order_date,
  o.status
FROM public.orders_2nf o
ON CONFLICT (org_id, order_id) DO NOTHING;

-- Populate order_items (preserving the historical unit_price at time of sale)
INSERT INTO public.order_items (org_id, order_id, line_no, product_id, quantity, unit_price)
SELECT
  l.org_id,
  l.order_ref AS order_id,
  l.line_no,
  'prod_' || substr(md5(l.product_name), 1, 8) AS product_id,
  l.quantity,
  l.unit_price
FROM public.order_lines_2nf l
ON CONFLICT (org_id, order_id, line_no) DO NOTHING;

-- Clean up intermediate 1NF and 2NF tables; keep staging.flat_sales for compare_designs.
DROP TABLE IF EXISTS public.order_lines_2nf;
DROP TABLE IF EXISTS public.orders_2nf;
DROP TABLE IF EXISTS public.sales_1nf;
