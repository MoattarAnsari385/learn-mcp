Live URL: <paste your deployed https://learn-mcp-step-06.<subdomain>.workers.dev/mcp URL here>

# Step 06 Notes: Production Data Tools on Neon

## Hyperdrive and Query Caching
- **Why caching is OFF:** Hyperdrive's query cache keys on the SQL text, not on transaction-local session variables like `app.tenant_id`. If query caching were enabled, a `SELECT ... FROM orders` result cached for Company A could be served to Company B, bypassing row-level security.
- **Two-role separation:** Migrations and seeding run as the Neon owner role (`NEON_URL`), while the Worker connects as the least-privilege `stockroom_app` role (`LOGIN NOBYPASSRLS`, no `TRUNCATE`, no DDL).

## Which Check Catches Which Bug
1. **Policy with `WITH CHECK (true)` → Caught by the Data Matrix.**
   - `USING` only filters reads, updates, and deletes; `WITH CHECK` governs inserts and new row values. With `WITH CHECK (true)`, Company B can `INSERT` a row carrying Company A's `org_id`, which the data matrix's cross-tenant `INSERT` check catches immediately.
2. **Query outside `forTenant` (missing `set_config('app.tenant_id', $1, true)`) → Caught by the Data Matrix.**
   - Without `forTenant`, a pooled connection that still holds another company's session-level `app.tenant_id` leaks that company's rows to the next caller, which the data matrix catches. (When `app.tenant_id` is unset, forced RLS with `current_setting('app.tenant_id', true)` fails closed and returns 0 rows.)
3. **Tool query missing `org_id` in its `WHERE` clause → Missed by the Data Matrix, Caught by the Static Query Check.**
   - When `forTenant` sets `app.tenant_id` and forced RLS is active, Postgres still filters out Company A's rows even if the SQL `WHERE` clause omits `org_id = $1`. Because the data matrix only observes runtime results under RLS, it cannot detect the missing application-level filter. A static query check scanning `src/sales-queries.ts` for business-table queries without `org_id` catches it before it ever ships.

## Practice
Practice: <write your 15 answers here before opening the answers>

## Reflection
- What I learned:
- What was hard and how I got past it:
- What I will learn next on my own:
