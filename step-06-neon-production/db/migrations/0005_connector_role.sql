-- Step 06: Create least-privilege connector role for the MCP server Worker.
-- No password is stored in this file; set a per-branch password in your own terminal:
--   ALTER ROLE stockroom_app WITH PASSWORD '...';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stockroom_app') THEN
    CREATE ROLE stockroom_app WITH
      LOGIN
      NOBYPASSRLS
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOREPLICATION;
  ELSE
    ALTER ROLE stockroom_app WITH
      LOGIN
      NOBYPASSRLS
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOREPLICATION;
  END IF;
END
$$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC, stockroom_app;
REVOKE CREATE ON SCHEMA staging FROM PUBLIC, stockroom_app;

GRANT USAGE ON SCHEMA public TO stockroom_app;
GRANT USAGE ON SCHEMA staging TO stockroom_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.customers,
  public.categories,
  public.products,
  public.orders,
  public.order_items
TO stockroom_app;

GRANT SELECT ON staging.flat_sales TO stockroom_app;

REVOKE ALL ON public.schema_migrations FROM PUBLIC, stockroom_app;
