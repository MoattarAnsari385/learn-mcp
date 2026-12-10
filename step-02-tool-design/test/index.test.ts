/// <reference types="@cloudflare/vitest-plugin/types" />
import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: number | string | null;
  result?: {
    content?: Array<{ type: string; text?: string }>;
    structuredContent?: Record<string, unknown>;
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

async function callTool(
  id: number,
  name: string,
  args: Record<string, unknown>,
): Promise<JsonRpcResponse> {
  const response = await SELF.fetch("https://example.com/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: {
        name,
        arguments: args,
      },
    }),
  });

  expect(response.status).toBe(200);
  return parseMcpResponse(response);
}

describe("learn-mcp-step-02 notes MCP server", () => {
  it("creates, lists, gets, and deletes notes in Workers KV with structured output", async () => {
    const createRes = await callTool(1, "create_note", {
      title: "Follow up with Acme",
      body: "Send Q1 restock quote by Friday.",
      category: "followup",
    });

    expect(createRes.error).toBeUndefined();
    expect(createRes.result?.isError).not.toBe(true);

    const createdNote = createRes.result?.structuredContent?.note as {
      id: string;
      title: string;
      body: string;
      category: string;
    };
    expect(createdNote.id).toMatch(/^note_[a-z0-9]+$/);
    expect(createdNote.title).toBe("Follow up with Acme");
    expect(createdNote.category).toBe("followup");
    expect(createRes.result?.content?.[0]?.text).toContain(createdNote.id);

    const listRes = await callTool(2, "list_notes", {
      category: "followup",
      limit: 10,
    });
    expect(listRes.error).toBeUndefined();
    const listed = listRes.result?.structuredContent as {
      notes: Array<{ id: string; title: string; category: string }>;
      totalReturned: number;
    };
    expect(listed.totalReturned).toBeGreaterThanOrEqual(1);
    expect(listed.notes.some((n) => n.id === createdNote.id)).toBe(true);

    const getRes = await callTool(3, "get_note", { id: createdNote.id });
    expect(getRes.error).toBeUndefined();
    const fetchedNote = getRes.result?.structuredContent?.note as {
      id: string;
      body: string;
    };
    expect(fetchedNote.id).toBe(createdNote.id);
    expect(fetchedNote.body).toBe("Send Q1 restock quote by Friday.");

    const deleteRes = await callTool(4, "delete_note", { id: createdNote.id });
    expect(deleteRes.error).toBeUndefined();
    expect(deleteRes.result?.structuredContent).toEqual({
      deletedId: createdNote.id,
      deleted: true,
    });

    const missingGetRes = await callTool(5, "get_note", { id: createdNote.id });
    expect(missingGetRes.result?.isError).toBe(true);
    expect(missingGetRes.result?.content?.[0]?.text).toContain("list_notes");
  });

  it("returns a recoverable error when deleting a non-existent note", async () => {
    const deleteRes = await callTool(6, "delete_note", { id: "note_doesnotexist" });
    expect(deleteRes.error).toBeUndefined();
    expect(deleteRes.result?.isError).toBe(true);
    expect(deleteRes.result?.content?.[0]?.text).toContain("list_notes");
  });
});
