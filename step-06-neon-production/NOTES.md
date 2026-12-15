Live MCP URL: https://learn-mcp-step-06.moattar-mcp.workers.dev/mcp

# Step 06: Production Data Tools on Neon

## How it works

- **Hyperdrive and query caching:** The deployed Worker reaches the `step-06` Neon Postgres branch through Cloudflare Hyperdrive (`learn-mcp-step-06-neon`) pointing at the direct Neon host (no `-pooler`), with **query caching disabled**. Hyperdrive's query cache keys on SQL text rather than transaction-local session variables like `app.tenant_id`, so enabling caching could serve Company A's cached query result to Company B and bypass row-level security.
- **Two-role separation:** Schema migrations and seed scripts run as the Neon owner role, while the Worker connects through Hyperdrive as the least-privilege `stockroom_app` role (`LOGIN NOBYPASSRLS`, no DDL, no `TRUNCATE`).
- **Tenant-scoped transactions (`forTenant`):** Every Postgres tool runs inside `forTenant(ctx, fn)`, which opens a transaction (`BEGIN`), calls `set_config('app.tenant_id', $1, true)` with `orgId` from the verified OAuth token, runs the queries, and commits (or rolls back on error).
- **Production tools:**
  - `list_orders`: filters by date range, `customerId`, `productId`, and `status`, with keyset cursor pagination (`order_date`, `order_id`) and compact JSON output.
  - `get_sales_summary`: aggregates paid sales by `month`, `product`, or `customer` with optional date range filters and a small row limit.
  - `create_order`: validates input, verifies customer and products belong to the signed-in company, copies each product's current `catalog_price` into `order_items.unit_price`, and inserts the order and its items in one atomic transaction.

## Row-level security

- `0006_rls_and_hardening.sql` runs `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` on every business table (`public.customers`, `public.categories`, `public.products`, `public.orders`, `public.order_items`, and `staging.flat_sales`), so policies apply to all roles including the table owner.
- Each table has a `tenant_isolation` policy `FOR ALL` with:
  - `USING (org_id = current_setting('app.tenant_id', true))`
  - `WITH CHECK (org_id = current_setting('app.tenant_id', true))`
  Because `missing_ok` is `true`, any query without `app.tenant_id` set fails closed and sees zero rows.
- **Gaps closed:**
  - Identical `"Customer not found."` / `"Product not found."` errors whether an ID does not exist or belongs to another company.
  - No `SECURITY DEFINER` functions and no non-`security_invoker` views accessible to `stockroom_app`.
  - `TRUNCATE` revoked on all business tables from `PUBLIC`, `stockroom_app`, and the table owner.
  - No business rows written to logs or error messages.

## Which check catches which bug

1. **Planted Bug 1 — Policy with `WITH CHECK (true)` → Caught by the Data Matrix.**
   - `USING` only filters reads, updates, and deletes; `WITH CHECK` governs inserts and new row values. With `WITH CHECK (true)`, Company B can `INSERT` a row carrying Company A's `org_id`, which the data matrix's cross-tenant `INSERT` check catches immediately.
2. **Planted Bug 2 — Query outside `forTenant` (missing `set_config('app.tenant_id', $1, true)`) → Caught by the Data Matrix.**
   - Without `forTenant`, a pooled connection that still holds another company's session-level `app.tenant_id` leaks that company's rows to the next caller, which the data matrix catches.
3. **Planted Bug 3 — Tool query missing `org_id` in its `WHERE` clause → Missed by the Data Matrix, Caught by the Static Query Check.**
   - When `forTenant` sets `app.tenant_id` and forced RLS is active, Postgres still filters out Company A's rows even if the SQL `WHERE` clause omits `org_id = $1`. Because the data matrix only observes runtime results under RLS, it cannot detect the missing application-level filter. A static query check scanning `src/sales-queries.ts` for business-table queries without `org_id` catches it.

## Live proof

- **Claude (Company A, seeded data):** Saw `18` paid orders and `5,173.00` total revenue, and created a new `pending` order with `create_order`.
- **ChatGPT (Company B, separate tenant):** Saw `0` orders and `0` rows across the same tools (`list_orders`, `get_sales_summary`, `answer_business_question`).

## Security note

During setup an owner connection string was accidentally pasted into a chat, and I immediately reset that role's password in Neon. Connection strings and role passwords are only ever entered at masked prompts (`Read-Host -AsSecureString`) and are never committed.

## How to run, test and deploy with `cf`

- **Migrations & seeding:** Run `npm run db:migrate` and `npm run db:seed -- <orgId>` in `step-06-neon-production/` (supplying production `NEON_URL` via a masked PowerShell prompt and clearing `Env:NEON_URL` afterward).
- **Tests:** Run `npm test` (uses `NEON_TEST_URL` from git-ignored `.dev.vars` to run Vitest in the Workers runtime against `step-06-test`) and `npm run typecheck` (`cf workers types && tsc`).
- **Hyperdrive:** Created with `npx cf hyperdrive create` / updated with `npx cf hyperdrive replace` using CLI flags (`--caching-disabled`, direct Neon host, password entered at a masked prompt, never committed).
- **Secrets & deploy:** Deploy first with `npm run deploy` (`cf deploy`), then set Worker secrets (`BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`) using `npx cf workers secrets update <NAME>` in your own terminal, and deploy again.

## Screenshots

- `claude.png`
- `claude-2.png`
- `claude-3.png`
- `claude-4.png`
- `isolation.png`
- `isolation-2.png`
- `isolation-3.png`

## Reflection

- What I learned: RLS makes the database itself keep companies apart, and different tests catch different bugs.
- What was hard: Setting up Hyperdrive and the Neon role, PowerShell quoting, and learning that the Worker must exist before setting secrets.
- What I will learn next: Building a UI inside Claude with MCP Apps.
