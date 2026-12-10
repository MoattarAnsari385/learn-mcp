import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

/**
 * Builds a fresh McpServer instance for a single request.
 * Keeping server creation per-request ensures no request state is shared across calls.
 */
function createServer(): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-01",
    version: "0.1.0",
  });

  server.registerTool(
    "greet",
    {
      description:
        "Return a friendly greeting for the given person's name. Use this when the user asks to greet someone or test the connection.",
      inputSchema: {
        name: z
          .string()
          .trim()
          .min(1, "Name must not be empty")
          .describe("The name of the person to greet."),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ name }) => ({
      content: [
        {
          type: "text",
          text: `Hello, ${name}! Welcome to Stockroom's MCP server.`,
        },
      ],
    }),
  );

  server.registerTool(
    "get_time",
    {
      description:
        "Get the current date and time, optionally formatted for a specific IANA timezone (such as 'Asia/Karachi' or 'America/New_York'). Defaults to UTC if no timezone is provided.",
      inputSchema: {
        timezone: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe(
            "Optional IANA timezone identifier (e.g. 'UTC', 'Asia/Karachi', 'America/New_York').",
          ),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ timezone }) => {
      const targetTimezone = timezone ?? "UTC";

      try {
        const formatted = new Intl.DateTimeFormat("en-US", {
          dateStyle: "full",
          timeStyle: "long",
          timeZone: targetTimezone,
        }).format(new Date());

        return {
          content: [
            {
              type: "text",
              text: `Current time in ${targetTimezone}: ${formatted}`,
            },
          ],
        };
      } catch {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Invalid IANA timezone: "${targetTimezone}". Try a valid identifier such as "UTC", "Asia/Karachi", or "America/New_York".`,
            },
          ],
        };
      }
    },
  );

  return server;
}

// Create the stateless Streamable HTTP handler once at module scope.
const handler = createMcpHandler(createServer);

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> | Response {
    const url = new URL(request.url);
    if (url.pathname === "/mcp") {
      return handler(request, env, ctx);
    }
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
