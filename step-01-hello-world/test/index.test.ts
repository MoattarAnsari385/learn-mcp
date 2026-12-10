/// <reference types="@cloudflare/vitest-plugin/types" />
import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: number | string | null;
  result?: {
    content?: Array<{ type: string; text?: string }>;
    isError?: boolean;
  };
  error?: {
    code: number;
    message: string;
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

describe("learn-mcp-step-01 stateless MCP server", () => {
  it("handles 20 concurrent greet calls without mixing request state", async () => {
    const names = Array.from(
      { length: 20 },
      (_, index) => `Learner-${String(index + 1).padStart(2, "0")}`,
    );

    const responses = await Promise.all(
      names.map((name, index) =>
        SELF.fetch("https://example.com/mcp", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: index + 1,
            method: "tools/call",
            params: {
              name: "greet",
              arguments: { name },
            },
          }),
        }),
      ),
    );

    const payloads = await Promise.all(
      responses.map(async (response) => {
        expect(response.status).toBe(200);
        return parseMcpResponse(response);
      }),
    );

    payloads.forEach((payload, index) => {
      const expectedName = names[index];
      expect(payload.id).toBe(index + 1);
      expect(payload.error).toBeUndefined();

      const text = payload.result?.content?.[0]?.text ?? "";
      expect(text).toContain(expectedName);

      for (const otherName of names) {
        if (otherName !== expectedName) {
          expect(text).not.toContain(otherName);
        }
      }
    });
  });
});
