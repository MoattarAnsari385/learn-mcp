Live MCP URL: https://learn-mcp-step-05.moattar-mcp.workers.dev/mcp

# Step 05 Notes: Relational Databases and Normal Forms

## 1NF, 2NF, and 3NF Walkthrough

### Starting point: `staging.flat_sales`
Each row in `staging.flat_sales` represents an imported spreadsheet line with order, customer, and product details repeated together:
- **Update anomaly:** Amina Tariq moved from `Lahore` to `Islamabad` mid-year, so `staging.flat_sales` holds both cities for the same customer email.
- **Insert anomaly:** You cannot add a new customer or product unless an order exists for them.
- **Delete anomaly:** Deleting a customer's only order removes the only record of that customer and product details.

### First Normal Form (1NF) — `db/migrations/0002_1nf_sales.sql`
- **Rule:** Every cell holds one atomic value; no repeating groups.
- **Breaking columns:** `product_name`, `category_name`, `quantity_text`, and `unit_price_text` hold comma-separated lists of multiple products on a single row.
- **Fix:** Split multi-product cells into atomic rows in `sales_1nf`, keyed by `(org_id, order_ref, line_no)`.

### Second Normal Form (2NF) — `db/migrations/0003_2nf_sales.sql`
- **Rule:** In a table with a composite key `(org_id, order_ref, line_no)`, every non-key column must depend on the whole key, not part of it.
- **Breaking columns:** `order_date`, `status`, `customer_name`, `customer_email`, and `customer_city` depend only on `(org_id, order_ref)`, not on `line_no`.
- **Fix:** Move order header facts into `orders_2nf (org_id, order_ref)` and line facts into `order_lines_2nf (org_id, order_ref, line_no)`.

### Third Normal Form (3NF) — `db/migrations/0004_3nf_sales.sql`
- **Rule:** No non-key column may depend on another non-key column (no transitive dependencies).
- **Breaking columns:**
  - In `orders_2nf`, `customer_name`, `customer_email`, and `customer_city` depend on the customer, not on the order.
  - In `order_lines_2nf`, `category_name` depends on the product, not on the order line.
- **Fix:** Split into `customers`, `categories`, `products`, `orders`, and `order_items`, with `org_id` in every primary key and composite foreign key, plus `NOT NULL`, `CHECK`, and `UNIQUE` constraints.
- **Copy kept on purpose:** `order_items.unit_price` intentionally stays on each order line (even though `products.catalog_price` exists) so historical invoices preserve the sale price when catalog prices change later.

## Entity-Relationship Diagram

```mermaid
erDiagram
  customers ||--o{ orders : places
  orders ||--|{ order_items : contains
  categories ||--o{ products : groups
  products ||--o{ order_items : appears_in

  customers {
    text org_id PK
    text customer_id PK
    text name
    text email UK
    text city
    timestamptz created_at
  }

  categories {
    text org_id PK
    text category_id PK
    text name UK
  }

  products {
    text org_id PK
    text product_id PK
    text category_id FK
    text name UK
    numeric catalog_price
  }

  orders {
    text org_id PK
    text order_id PK
    text customer_id FK
    date order_date
    text status
  }

  order_items {
    text org_id PK
    text order_id PK,FK
    int line_no PK
    text product_id FK
    int quantity
    numeric unit_price
  }
```

## How to run, test and deploy

From `step-05-relational-databases/`:

```powershell
npm install
npm run db:migrate            # applies db/migrations/*.sql to NEON_URL
npm run db:seed -- <orgId>    # copies demo-stockroom sales rows into your org
npm run dev                   # starts local Worker at http://localhost:8787
npm run typecheck             # generates Worker types and runs tsc
npm test                      # runs Vitest (uses NEON_TEST_URL when set)
npm run deploy                # builds and deploys to Cloudflare Workers
```

Set production secrets in your own terminal before deploying: `npx cf workers secrets update BETTER_AUTH_SECRET`, `npx cf workers secrets update BETTER_AUTH_URL`, and `npx cf workers secrets update NEON_URL`.

## Practice

Practice: <fill in your answers before opening the key>

## Reflection

- What I learned: I learned how to normalize a flat sales spreadsheet through 1NF, 2NF, and 3NF in Neon Postgres and why MCP tools must return query rows in `content[0].text` as well as `structuredContent`.
- What was hard and how I got past it: The model could not see rows at first until I included the compact JSON rows in the tool's text content, and setting up Neon, D1, and Worker secrets took careful step-by-step verification.
- What I will learn next on my own: Next, I will learn how to use Cloudflare Hyperdrive and enforce multi-tenancy with row-level security.
