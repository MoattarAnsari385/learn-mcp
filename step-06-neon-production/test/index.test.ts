/// <reference types="@cloudflare/vitest-plugin/types" />
/// <reference types="vite/client" />
import { env, SELF } from "cloudflare:test";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import migrationSql from "../migrations/0001_better_auth.sql?raw";
import pgMigration0001 from "../db/migrations/0001_staging_flat_sales.sql?raw";
import pgMigration0002 from "../db/migrations/0002_1nf_sales.sql?raw";
import pgMigration0003 from "../db/migrations/0003_2nf_sales.sql?raw";
import pgMigration0004 from "../db/migrations/0004_3nf_sales.sql?raw";
import { fetchClientMetadataResource } from "../src/cimd-fetch";
import { withPgClient } from "../src/db";

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: number | string | null;
  result?: {
    content?: Array<{ type: string; text?: string }>;
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
    resources?: Array<{ uri: string; name: string; title?: string; mimeType?: string }>;
    resourceTemplates?: Array<{ uriTemplate: string; name: string }>;
    contents?: Array<{ uri: string; mimeType?: string; text?: string }>;
    prompts?: Array<{ name: string; title?: string; description?: string }>;
    messages?: Array<{ role: string; content: { type: string; text?: string } }>;
  };
  error?: {
    code: number;
    message: string;
  };
}

function base64Url(bytes: ArrayBuffer): string {
  const arr = new Uint8Array(bytes);
  let bin = "";
  for (const b of arr) bin += String.fromCharCode(b);
  return btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

async function ensureTestOAuthClient(clientId: string): Promise<void> {
  const existing = await env.DB.prepare(
    "SELECT id FROM oauthClient WHERE clientId = ? LIMIT 1",
  )
    .bind(clientId)
    .first<{ id: string }>();
  if (existing) return;

  // Trigger resource seeding, then insert the pre-registered client + resource link.
  const seedRes = await SELF.fetch(
    "https://example.com/.well-known/oauth-protected-resource/mcp",
  );
  await seedRes.text();

  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO oauthClient (
      id, clientId, name, disabled, scopes, redirectUris, grantTypes, responseTypes,
      tokenEndpointAuthMethod, requirePKCE, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      crypto.randomUUID(),
      clientId,
      "Test MCP Client",
      0,
      JSON.stringify(["openid", "profile", "email", "offline_access"]),
      JSON.stringify(["https://client.example/callback"]),
      JSON.stringify(["authorization_code"]),
      JSON.stringify(["code"]),
      "none",
      1,
      now,
      now,
    )
    .run();

  await env.DB.prepare(
    `INSERT OR IGNORE INTO oauthClientResource (id, clientId, resourceId, createdAt)
     VALUES (?, ?, ?, ?)`,
  )
    .bind(crypto.randomUUID(), clientId, "https://example.com/mcp", now)
    .run();
}

/**
 * Signs up a user (creating their personal company as admin), uses a pre-registered
 * test OAuth client, completes PKCE + consent, and returns an access token + userId.
 */
async function signUpAndGetToken(
  name: string,
  email: string,
): Promise<{ accessToken: string; userId: string; orgId: string }> {
  const password = "test-password-1234";
  const clientId = "test-mcp-client";
  await ensureTestOAuthClient(clientId);

  const signUpRes = await SELF.fetch("https://example.com/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, email, password }),
  });
  expect(signUpRes.status).toBe(200);
  const signUpData = (await signUpRes.json()) as { user: { id: string } };
  const cookieHeader = signUpRes.headers.get("set-cookie") ?? "";
  const sessionCookie = cookieHeader
    .split(/,(?=[^;]+=)/)
    .map((part) => part.split(";")[0].trim())
    .join("; ");

  const verifierBytes = crypto.getRandomValues(new Uint8Array(32));
  const codeVerifier = base64Url(verifierBytes.buffer);
  const challengeDigest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(codeVerifier),
  );
  const codeChallenge = base64Url(challengeDigest);

  const authUrl = new URL("https://example.com/api/auth/oauth2/authorize");
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", "https://client.example/callback");
  authUrl.searchParams.set("scope", "openid profile email");
  authUrl.searchParams.set("code_challenge", codeChallenge);
  authUrl.searchParams.set("code_challenge_method", "S256");
  authUrl.searchParams.set("resource", "https://example.com/mcp");

  const authRes = await SELF.fetch(authUrl.toString(), {
    headers: { cookie: sessionCookie },
    redirect: "manual",
  });
  expect(authRes.status).toBe(302);
  const consentLocation = new URL(authRes.headers.get("location")!, "https://example.com");

  const consentRes = await SELF.fetch(
    `https://example.com/api/auth/oauth2/consent${consentLocation.search}`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://example.com",
        cookie: sessionCookie,
      },
      body: JSON.stringify({
        accept: true,
        oauth_query: consentLocation.search.slice(1),
      }),
    },
  );
  expect(consentRes.status).toBe(200);
  const consentData = (await consentRes.json()) as { url: string };
  const code = new URL(consentData.url).searchParams.get("code");
  expect(code).toBeTruthy();

  const tokenBody = new URLSearchParams({
    grant_type: "authorization_code",
    code: code!,
    redirect_uri: "https://client.example/callback",
    client_id: clientId,
    code_verifier: codeVerifier,
    resource: "https://example.com/mcp",
  });

  const tokenRes = await SELF.fetch("https://example.com/api/auth/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: tokenBody.toString(),
  });
  expect(tokenRes.status).toBe(200);
  const tokenData = (await tokenRes.json()) as { access_token: string };

  const memberRow = await env.DB.prepare(
    "SELECT organizationId FROM member WHERE userId = ? LIMIT 1",
  )
    .bind(signUpData.user.id)
    .first<{ organizationId: string }>();
  expect(memberRow?.organizationId).toBeTruthy();

  return {
    accessToken: tokenData.access_token,
    userId: signUpData.user.id,
    orgId: memberRow!.organizationId,
  };
}

/**
 * Parses a Streamable HTTP MCP response whether the server replies with
 * application/json or text/event-stream (SSE).
 */
async function parseMcpResponse(response: Response): Promise<JsonRpcResponse> {
  const contentType = response.headers.get("content-type") ?? "";

  if (contentType.includes("text/event-stream")) {
    const body = await response.text();
    const events = body.split(/\r?\n\r?\n/);

    for (const event of events) {
      const dataLines = event
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart());

      if (dataLines.length === 0) continue;

      const parsed = JSON.parse(dataLines.join("\n")) as JsonRpcResponse;
      if ("result" in parsed || "error" in parsed) {
        return parsed;
      }
    }

    throw new Error(`No JSON-RPC result found in SSE response:\n${body}`);
  }

  return (await response.json()) as JsonRpcResponse;
}

async function mcpRequest(
  token: string,
  id: number,
  method: string,
  params: Record<string, unknown> = {},
): Promise<JsonRpcResponse> {
  const response = await SELF.fetch("https://example.com/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      params,
    }),
  });

  expect(response.status).toBe(200);
  return parseMcpResponse(response);
}

async function callTool(
  token: string,
  id: number,
  name: string,
  args: Record<string, unknown>,
): Promise<JsonRpcResponse> {
  return mcpRequest(token, id, "tools/call", {
    name,
    arguments: args,
  });
}

let alice: { accessToken: string; userId: string; orgId: string };
let bob: { accessToken: string; userId: string; orgId: string };

beforeAll(async () => {
  const statements = migrationSql
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  for (const stmt of statements) {
    await env.DB.prepare(stmt).run();
  }

  alice = await signUpAndGetToken("Alice Admin", "alice@stockroom.test");
  bob = await signUpAndGetToken("Bob Member", "bob@stockroom.test");

  // Demote Bob to 'member' in his own company so we can test member vs admin RBAC.
  await env.DB.prepare("UPDATE member SET role = ? WHERE userId = ?")
    .bind("member", bob.userId)
    .run();
});

describe("learn-mcp-step-06 auth and MCP server", () => {
  it("returns 401 with WWW-Authenticate discovery metadata when /mcp is called without a token", async () => {
    const res = await SELF.fetch("https://example.com/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });

    expect(res.status).toBe(401);
    const wwwAuth = res.headers.get("www-authenticate") ?? "";
    expect(wwwAuth).toContain("Bearer");
    expect(wwwAuth).toContain("resource_metadata=");
    expect(wwwAuth).toContain("/.well-known/oauth-protected-resource");
  });

  it("exposes protected-resource and authorization-server discovery metadata", async () => {
    const prRes = await SELF.fetch(
      "https://example.com/.well-known/oauth-protected-resource/mcp",
    );
    expect(prRes.status).toBe(200);
    const prJson = (await prRes.json()) as {
      resource: string;
      authorization_servers: string[];
    };
    expect(prJson.resource).toBe("https://example.com/mcp");
    expect(prJson.authorization_servers.length).toBeGreaterThan(0);

    const asRes = await SELF.fetch(
      "https://example.com/.well-known/oauth-authorization-server",
    );
    expect(asRes.status).toBe(200);
    const asJson = (await asRes.json()) as {
      client_id_metadata_document_supported?: boolean;
    };
    expect(asJson.client_id_metadata_document_supported).toBe(true);
  });

  it("allows admins to call list_company_members and rejects non-admin members", async () => {
    const memberRes = await callTool(bob.accessToken, 20, "list_company_members", {});
    expect(memberRes.result?.isError).toBe(true);
    expect(memberRes.result?.content?.[0]?.text).toContain("403");

    const adminRes = await callTool(alice.accessToken, 21, "list_company_members", {});
    expect(adminRes.result?.isError).not.toBe(true);
    const members = adminRes.result?.structuredContent?.members as Array<{
      email: string;
      role: string;
    }>;
    expect(members.some((m) => m.email === "alice@stockroom.test" && m.role === "admin")).toBe(
      true,
    );
  });

  it("rejects Dynamic Client Registration when CIMD-only registration is enabled", async () => {
    const res = await SELF.fetch("https://example.com/api/auth/oauth2/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "Unauthenticated DCR Client",
        redirect_uris: ["https://client.example/callback"],
        grant_types: ["authorization_code"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      }),
    });

    expect(res.ok).toBe(false);
    expect([401, 403, 404]).toContain(res.status);
    await res.text();
  });

  it("handles OPTIONS CORS preflight and includes CORS headers on 401 responses at /mcp", async () => {
    const preflight = await SELF.fetch("https://example.com/mcp", {
      method: "OPTIONS",
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("*");
    expect(preflight.headers.get("access-control-allow-headers")).toContain("Authorization");
    await preflight.text();

    const unauthed = await SELF.fetch("https://example.com/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    expect(unauthed.status).toBe(401);
    expect(unauthed.headers.get("access-control-allow-origin")).toBe("*");
    expect(unauthed.headers.get("access-control-expose-headers")).toContain(
      "WWW-Authenticate",
    );
    await unauthed.text();
  });

  it.each([301, 302, 303, 307, 308])(
    "CIMD fetcher refuses HTTP %i redirects",
    async (status) => {
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(
          new Response(null, {
            status,
            headers: { location: "https://evil.example/client.json" },
          }),
        );

      try {
        await expect(
          fetchClientMetadataResource("https://client.example/oauth/client.json"),
        ).rejects.toThrow(`Redirects (${status}) are not allowed`);
        expect(fetchSpy).toHaveBeenCalledWith(
          "https://client.example/oauth/client.json",
          expect.objectContaining({ redirect: "manual" }),
        );
      } finally {
        fetchSpy.mockRestore();
      }
    },
  );

  it("CIMD fetcher lets 304 Not Modified through for cache revalidation", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(null, { status: 304 }));

    try {
      const response = await fetchClientMetadataResource(
        "https://client.example/oauth/client.json",
        { headers: { "if-none-match": '"etag-1"' } },
      );
      expect(response.status).toBe(304);
      expect(fetchSpy).toHaveBeenCalledWith(
        "https://client.example/oauth/client.json",
        expect.objectContaining({ redirect: "manual" }),
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("CIMD fetcher refuses non-HTTPS metadata URLs", async () => {
    await expect(
      fetchClientMetadataResource("http://client.example/oauth/client.json"),
    ).rejects.toThrow("must use https");
  });
});

const neonTestUrl = (env as { NEON_URL?: string }).NEON_URL ?? "";
if (!neonTestUrl) {
  console.info(
    "Skipping Neon DB tests: NEON_TEST_URL is not set in .dev.vars or environment.",
  );
}

describe.runIf(Boolean(neonTestUrl))("Neon Postgres sales tools (test branch)", () => {
  const demoOrgId = "demo-stockroom";

  beforeAll(async () => {
    const migrations = [
      { filename: "0001_staging_flat_sales.sql", sql: pgMigration0001 },
      { filename: "0002_1nf_sales.sql", sql: pgMigration0002 },
      { filename: "0003_2nf_sales.sql", sql: pgMigration0003 },
      { filename: "0004_3nf_sales.sql", sql: pgMigration0004 },
    ];

    await withPgClient(neonTestUrl, async (client) => {
      await client.query(`
        CREATE TABLE IF NOT EXISTS public.schema_migrations (
          filename TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
      `);
      const appliedRows = await client.query<{ filename: string }>(
        "SELECT filename FROM public.schema_migrations",
      );
      const applied = new Set(appliedRows.rows.map((r) => r.filename));

      for (const m of migrations) {
        if (applied.has(m.filename)) continue;
        await client.query("BEGIN");
        try {
          await client.query(m.sql);
          await client.query(
            "INSERT INTO public.schema_migrations (filename) VALUES ($1)",
            [m.filename],
          );
          await client.query("COMMIT");
        } catch (err) {
          await client.query("ROLLBACK");
          throw err;
        }
      }

      // Seed alice.orgId from demo-stockroom for isolated test verification.
      await client.query("BEGIN");
      try {
        await client.query(
          `INSERT INTO public.categories (org_id, category_id, name)
           SELECT $1, category_id, name FROM public.categories WHERE org_id = $2
           ON CONFLICT (org_id, category_id) DO NOTHING`,
          [alice.orgId, demoOrgId],
        );
        await client.query(
          `INSERT INTO public.customers (org_id, customer_id, name, email, city, created_at)
           SELECT $1, customer_id, name, email, city, created_at FROM public.customers WHERE org_id = $2
           ON CONFLICT (org_id, customer_id) DO NOTHING`,
          [alice.orgId, demoOrgId],
        );
        await client.query(
          `INSERT INTO public.products (org_id, product_id, category_id, name, catalog_price)
           SELECT $1, product_id, category_id, name, catalog_price FROM public.products WHERE org_id = $2
           ON CONFLICT (org_id, product_id) DO NOTHING`,
          [alice.orgId, demoOrgId],
        );
        await client.query(
          `INSERT INTO public.orders (org_id, order_id, customer_id, order_date, status)
           SELECT $1, order_id, customer_id, order_date, status FROM public.orders WHERE org_id = $2
           ON CONFLICT (org_id, order_id) DO NOTHING`,
          [alice.orgId, demoOrgId],
        );
        await client.query(
          `INSERT INTO public.order_items (org_id, order_id, line_no, product_id, quantity, unit_price)
           SELECT $1, order_id, line_no, product_id, quantity, unit_price FROM public.order_items WHERE org_id = $2
           ON CONFLICT (org_id, order_id, line_no) DO NOTHING`,
          [alice.orgId, demoOrgId],
        );
        await client.query("DELETE FROM staging.flat_sales WHERE org_id = $1", [
          alice.orgId,
        ]);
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
           FROM staging.flat_sales WHERE org_id = $2`,
          [alice.orgId, demoOrgId],
        );
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      }
    });
  });

  afterAll(async () => {
    if (!neonTestUrl) return;
    await withPgClient(neonTestUrl, async (client) => {
      await client.query("DELETE FROM public.order_items WHERE org_id = $1", [
        alice.orgId,
      ]);
      await client.query("DELETE FROM public.orders WHERE org_id = $1", [
        alice.orgId,
      ]);
      await client.query("DELETE FROM public.products WHERE org_id = $1", [
        alice.orgId,
      ]);
      await client.query("DELETE FROM public.customers WHERE org_id = $1", [
        alice.orgId,
      ]);
      await client.query("DELETE FROM public.categories WHERE org_id = $1", [
        alice.orgId,
      ]);
      await client.query("DELETE FROM staging.flat_sales WHERE org_id = $1", [
        alice.orgId,
      ]);
    });
  });

  it("describe_schema returns the 5 normalized 3NF tables and constraints", async () => {
    const res = await callTool(alice.accessToken, 100, "describe_schema", {});
    expect(res.result?.isError).not.toBe(true);
    const tables = res.result?.structuredContent?.tables as Array<{ table: string }>;
    expect(tables.map((t) => t.table)).toEqual([
      "customers",
      "categories",
      "products",
      "orders",
      "order_items",
    ]);

    const text = res.result?.content?.[0]?.text ?? "";
    expect(text).toContain("customers");
    expect(text).toContain("order_items");
    expect(text).toContain("customer_id");
    expect(text).toContain("unit_price");
    expect(text).toContain("PRIMARY KEY");
    expect(text).toContain("FOREIGN KEY");
  });

  it("answer_business_question returns company-scoped results for named questions", async () => {
    const monthly = await callTool(alice.accessToken, 101, "answer_business_question", {
      question: "monthly_revenue",
    });
    expect(monthly.result?.isError).not.toBe(true);
    expect(Number(monthly.result?.structuredContent?.rowCount)).toBeGreaterThan(0);
    const monthlyText = monthly.result?.content?.[0]?.text ?? "";
    expect(monthlyText).toContain("2025-");
    expect(monthlyText).toContain("revenue");

    const priceDiff = await callTool(
      alice.accessToken,
      102,
      "answer_business_question",
      { question: "price_vs_catalog_diff" },
    );
    expect(priceDiff.result?.isError).not.toBe(true);
    expect(Number(priceDiff.result?.structuredContent?.rowCount)).toBeGreaterThan(0);
    const priceDiffText = priceDiff.result?.content?.[0]?.text ?? "";
    expect(priceDiffText).toContain("Thermal Receipt Printer");
  });

  it("compare_designs highlights flat-table anomalies vs 3NF", async () => {
    const cityComp = await callTool(alice.accessToken, 103, "compare_designs", {
      comparison: "customer_cities",
    });
    expect(cityComp.result?.isError).not.toBe(true);
    const flatRows = cityComp.result?.structuredContent?.flatResult as Array<unknown>;
    expect(flatRows.length).toBeGreaterThan(0);
    const cityText = cityComp.result?.content?.[0]?.text ?? "";
    expect(cityText).toContain("amina@crescentmart.pk");
    expect(cityText).toContain("Islamabad");
    expect(cityText).toContain("Lahore");
  });

  it("isolates sales queries by the signed-in user's orgId", async () => {
    const carol = await signUpAndGetToken("Carol Outsider", "carol@otherco.test");
    const carolRes = await callTool(carol.accessToken, 104, "answer_business_question", {
      question: "monthly_revenue",
    });
    expect(carolRes.result?.isError).not.toBe(true);
    expect(carolRes.result?.structuredContent?.rowCount).toBe(0);
  });
});
