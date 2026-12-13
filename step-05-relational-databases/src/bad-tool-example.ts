import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

/**
 * Deliberately badly designed tool for comparison in tool-design-comparison.md.
 * Intentionally NOT registered on the live MCP server in src/index.ts.
 */
export function registerBadToolExample(server: McpServer): void {
  server.registerTool(
    "do_note",
    {
      inputSchema: z.object({
        action: z.string().optional(),
        data: z.any().optional(),
      }),
    },
    async () => ({
      content: [{ type: "text", text: "ok" }],
    }),
  );
}
