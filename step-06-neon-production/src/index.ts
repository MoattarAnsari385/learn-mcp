import { AsyncLocalStorage } from "node:async_hooks";
import { McpServer } from "@modelcontextprotocol/server";
import { requireMcpAuth } from "@better-auth/mcp";
import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { createAuth, type AuthEnv } from "./auth";
import { withPgClient } from "./db";
import { consentPageHtml, loginPageHtml } from "./pages";
import {
  BusinessQuestionSchema,
  DesignComparisonSchema,
  describeSalesSchema,
  runBusinessQuestion,
  runDesignComparison,
} from "./sales-queries";

type WorkerEnv = Env &
  AuthEnv & {
    NEON_URL?: string;
  };

interface McpRequestContext {
  env: WorkerEnv;
  userId: string;
  orgId: string;
  role: string;
}

const mcpContextStorage = new AsyncLocalStorage<McpRequestContext>();

function getRequestContext(): McpRequestContext {
  const store = mcpContextStorage.getStore();
  if (!store) {
    throw new Error("Missing authenticated MCP request context.");
  }
  return store;
}

const CompanyMemberSchema = z.object({
  userId: z.string(),
  name: z.string(),
  email: z.string(),
  role: z.string(),
  createdAt: z.string(),
});

type CompanyMember = z.infer<typeof CompanyMemberSchema>;

function requireNeonUrl(env: WorkerEnv): string {
  const url = env.NEON_URL;
  if (!url || url.startsWith("replace-with-")) {
    throw new Error(
      "NEON_URL is not configured. Set NEON_URL in .dev.vars for local dev or as a Worker secret for production.",
    );
  }
  return url;
}

const MAX_TEXT_ROWS = 50;

function formatRowsJson(rows: unknown[]): string {
  return JSON.stringify(rows.slice(0, MAX_TEXT_ROWS));
}

function errorResult(message: string) {
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: message }],
  };
}

/**
 * Builds a fresh McpServer instance for a single request.
 * Keeping server creation per-request ensures no request state is shared across calls.
 */
function createServer(): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-06",
    version: "0.1.0",
  });

  server.registerTool(
    "describe_schema",
    {
      title: "Describe Sales Schema",
      description:
        "Inspect the normalized 3NF Stockroom sales database schema (customers, categories, products, orders, order_items): returns each table's columns, data types, nullability, primary keys, foreign keys, and check/unique constraints. Use this when explaining the database design or before answering questions about how tables relate.",
      inputSchema: z.object({}),
      outputSchema: z.object({
        tables: z.array(
          z.object({
            table: z.string(),
            columns: z.array(
              z.object({
                name: z.string(),
                type: z.string(),
                nullable: z.boolean(),
              }),
            ),
            constraints: z.array(
              z.object({
                name: z.string(),
                type: z.string(),
                columns: z.string(),
              }),
            ),
          }),
        ),
      }),
      annotations: {
        title: "Describe Sales Schema",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      const { env } = getRequestContext();
      try {
        const neonUrl = requireNeonUrl(env);
        const schema = await withPgClient(neonUrl, (client) =>
          describeSalesSchema(client),
        );
        return {
          content: [
            {
              type: "text",
              text: `Normalized 3NF sales schema has ${schema.tables.length} tables: ${schema.tables.map((t) => t.table).join(", ")}.\n${formatRowsJson(schema.tables)}`,
            },
          ],
          structuredContent: schema,
        };
      } catch (err) {
        const detail = err instanceof Error ? err.message : "Unknown Postgres error";
        return errorResult(`Failed to describe schema (${detail}).`);
      }
    },
  );

  server.registerTool(
    "answer_business_question",
    {
      title: "Answer Business Question",
      description:
        "Run one of ten pre-reviewed, parameterized read-only SQL queries against the signed-in company's normalized 3NF sales data in Neon Postgres. Never accepts raw SQL. Use this to answer questions about revenue, top products, best customers, categories, cities, average order value, repeat buyers, pending orders, historical vs. catalog prices, or quarterly growth.",
      inputSchema: z.object({
        question: BusinessQuestionSchema.describe(
          "Which named business question to answer from the company's normalized sales data.",
        ),
      }),
      outputSchema: z.object({
        question: BusinessQuestionSchema,
        summary: z.string(),
        rowCount: z.number(),
        rows: z.array(z.record(z.string(), z.unknown())),
      }),
      annotations: {
        title: "Answer Business Question",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ question }) => {
      const { env, orgId } = getRequestContext();
      try {
        const neonUrl = requireNeonUrl(env);
        const result = await withPgClient(neonUrl, (client) =>
          runBusinessQuestion(client, orgId, question),
        );
        const truncatedNote =
          result.rowCount > MAX_TEXT_ROWS
            ? ` (showing first ${MAX_TEXT_ROWS})`
            : "";
        return {
          content: [
            {
              type: "text",
              text: `${result.summary} Returned ${result.rowCount} row(s) for company ${orgId}${truncatedNote}.\n${formatRowsJson(result.rows)}`,
            },
          ],
          structuredContent: result,
        };
      } catch (err) {
        const detail = err instanceof Error ? err.message : "Unknown Postgres error";
        return errorResult(`Failed to answer "${question}" (${detail}).`);
      }
    },
  );

  server.registerTool(
    "compare_designs",
    {
      title: "Compare Flat vs. Normalized Designs",
      description:
        "Compare the flat staging spreadsheet (staging.flat_sales) against the normalized 3NF sales tables for the signed-in company. Use this to demonstrate why normalization matters: customer city update anomalies, historical vs. catalog prices, multi-product 1NF cells, or order total aggregation.",
      inputSchema: z.object({
        comparison: DesignComparisonSchema.describe(
          "Which design comparison to run between staging.flat_sales and the 3NF tables.",
        ),
      }),
      outputSchema: z.object({
        comparison: DesignComparisonSchema,
        anomaly: z.string(),
        flatResult: z.array(z.record(z.string(), z.unknown())),
        normalizedResult: z.array(z.record(z.string(), z.unknown())),
      }),
      annotations: {
        title: "Compare Flat vs. Normalized Designs",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ comparison }) => {
      const { env, orgId } = getRequestContext();
      try {
        const neonUrl = requireNeonUrl(env);
        const result = await withPgClient(neonUrl, (client) =>
          runDesignComparison(client, orgId, comparison),
        );
        return {
          content: [
            {
              type: "text",
              text: `${result.anomaly}\n${JSON.stringify({
                flatResult: result.flatResult.slice(0, MAX_TEXT_ROWS),
                normalizedResult: result.normalizedResult.slice(0, MAX_TEXT_ROWS),
              })}`,
            },
          ],
          structuredContent: result,
        };
      } catch (err) {
        const detail = err instanceof Error ? err.message : "Unknown Postgres error";
        return errorResult(`Failed to compare designs (${detail}).`);
      }
    },
  );

  server.registerTool(
    "list_company_members",
    {
      title: "List Company Members",
      description:
        "Admin-only tool that lists all members in the signed-in user's current company (userId, name, email, role, createdAt). Non-admin members receive a 403-style error.",
      inputSchema: z.object({}),
      outputSchema: z.object({
        orgId: z.string(),
        members: z.array(CompanyMemberSchema),
      }),
      annotations: {
        title: "List Company Members",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      const { env, orgId, role } = getRequestContext();
      if (role !== "admin") {
        return errorResult(
          "Forbidden (403): only company admins can call list_company_members.",
        );
      }

      try {
        const result = await env.DB.prepare(
          `SELECT m.userId, u.name, u.email, m.role, m.createdAt
           FROM member m
           JOIN user u ON u.id = m.userId
           WHERE m.organizationId = ?
           ORDER BY m.createdAt ASC`,
        )
          .bind(orgId)
          .all<CompanyMember>();

        const members = result.results ?? [];
        return {
          content: [
            {
              type: "text",
              text: `Company ${orgId} has ${members.length} member(s): ${members.map((m) => `${m.email} (${m.role})`).join(", ")}.`,
            },
          ],
          structuredContent: {
            orgId,
            members,
          },
        };
      } catch (err) {
        const detail = err instanceof Error ? err.message : "Unknown D1 error";
        return errorResult(`Failed to list company members (${detail}).`);
      }
    },
  );

  return server;
}

// Create the stateless Streamable HTTP handler once at module scope.
const handler = createMcpHandler(createServer);

const MCP_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Mcp-Session-Id, MCP-Protocol-Version",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
  "Access-Control-Max-Age": "86400",
};

function withMcpCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(MCP_CORS_HEADERS)) {
    if (!headers.has(key)) {
      headers.set(key, value);
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(
    request: Request,
    workerEnv: WorkerEnv,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/login") {
      return loginPageHtml(url.search);
    }

    if (url.pathname === "/consent") {
      return consentPageHtml(url.search);
    }

    if (url.pathname === "/mcp" && request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: MCP_CORS_HEADERS });
    }

    const canonicalOrigin = workerEnv.BETTER_AUTH_URL ?? url.origin;
    const auth = createAuth(workerEnv, canonicalOrigin);

    if (
      url.pathname === "/.well-known/oauth-authorization-server" ||
      url.pathname === "/.well-known/oauth-authorization-server/api/auth"
    ) {
      return withMcpCors(await oauthProviderAuthServerMetadata(auth)(request));
    }

    if (
      url.pathname.startsWith("/api/auth") ||
      url.pathname.startsWith("/.well-known/")
    ) {
      return withMcpCors(await auth.handler(request));
    }

    if (url.pathname === "/mcp") {
      const protectedHandler = requireMcpAuth(
        auth,
        async (authedRequest, claims) => {
          const userId = claims.sub;
          const orgId = typeof claims.orgId === "string" ? claims.orgId : undefined;
          if (!userId || !orgId) {
            return new Response(
              JSON.stringify({
                error: "forbidden",
                error_description: "Token is missing user or company context.",
              }),
              {
                status: 403,
                headers: { "content-type": "application/json" },
              },
            );
          }

          // Re-check membership and role in D1 on every request.
          const membership = await workerEnv.DB.prepare(
            "SELECT role FROM member WHERE organizationId = ? AND userId = ? LIMIT 1",
          )
            .bind(orgId, userId)
            .first<{ role: string }>();

          if (!membership) {
            return new Response(
              JSON.stringify({
                error: "forbidden",
                error_description: "User is not a member of this company.",
              }),
              {
                status: 403,
                headers: { "content-type": "application/json" },
              },
            );
          }

          return mcpContextStorage.run(
            { env: workerEnv, userId, orgId, role: membership.role },
            () => handler(authedRequest, workerEnv, ctx),
          );
        },
        {
          resource: `${canonicalOrigin}/mcp`,
        },
      );

      return withMcpCors(await protectedHandler(request));
    }

    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<WorkerEnv>;
