-- Prompt 5 (2NF): Second Normal Form
-- Rule: In a table with a composite primary key (org_id, order_ref, line_no),
--   every non-key column must depend on the whole key, not part of it.
-- Breaking columns in public.sales_1nf:
--   order_date, status, customer_name, customer_email, customer_city depend only
--   on (org_id, order_ref), not on line_no.

CREATE TABLE IF NOT EXISTS public.orders_2nf (
  org_id TEXT NOT NULL,
  order_ref TEXT NOT NULL,
  order_date DATE NOT NULL,
  status TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_city TEXT NOT NULL,
  PRIMARY KEY (org_id, order_ref)
);

CREATE TABLE IF NOT EXISTS public.order_lines_2nf (
  org_id TEXT NOT NULL,
  order_ref TEXT NOT NULL,
  line_no INTEGER NOT NULL,
  product_name TEXT NOT NULL,
  category_name TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price NUMERIC(10, 2) NOT NULL,
  PRIMARY KEY (org_id, order_ref, line_no),
  FOREIGN KEY (org_id, order_ref) REFERENCES public.orders_2nf (org_id, order_ref)
);

INSERT INTO public.orders_2nf (
  org_id,
  order_ref,
  order_date,
  status,
  customer_name,
  customer_email,
  customer_city
)
SELECT DISTINCT ON (org_id, order_ref)
  org_id,
  order_ref,
  order_date,
  status,
  customer_name,
  customer_email,
  customer_city
FROM public.sales_1nf
ORDER BY org_id, order_ref, line_no
ON CONFLICT (org_id, order_ref) DO NOTHING;

INSERT INTO public.order_lines_2nf (
  org_id,
  order_ref,
  line_no,
  product_name,
  category_name,
  quantity,
  unit_price
)
SELECT
  org_id,
  order_ref,
  line_no,
  product_name,
  category_name,
  quantity,
  unit_price
FROM public.sales_1nf
ON CONFLICT (org_id, order_ref, line_no) DO NOTHING;
