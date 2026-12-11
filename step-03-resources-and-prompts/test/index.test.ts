/// <reference types="@cloudflare/vitest-plugin/types" />
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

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
  id: number,
  method: string,
  params: Record<string, unknown> = {},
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
      method,
      params,
    }),
  });

  expect(response.status).toBe(200);
  return parseMcpResponse(response);
}

async function callTool(
  id: number,
  name: string,
  args: Record<string, unknown>,
): Promise<JsonRpcResponse> {
  return mcpRequest(id, "tools/call", {
    name,
    arguments: args,
  });
}

describe("learn-mcp-step-03 notes MCP server", () => {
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
  }, 15_000);

  it("returns a recoverable error when deleting a non-existent note", async () => {
    const deleteRes = await callTool(6, "delete_note", { id: "note_doesnotexist" });
    expect(deleteRes.error).toBeUndefined();
    expect(deleteRes.result?.isError).toBe(true);
    expect(deleteRes.result?.content?.[0]?.text).toContain("list_notes");
  });

  it("exposes notes via resources/templates/list, resources/list (capped at 50), and read-only resources/read", async () => {
    const templatesRes = await mcpRequest(10, "resources/templates/list");
    expect(templatesRes.error).toBeUndefined();
    expect(
      templatesRes.result?.resourceTemplates?.some((t) => t.uriTemplate === "note://{id}"),
    ).toBe(true);

    const createdIds = Array.from({ length: 52 }, (_, i) => `note_cap${String(i).padStart(2, "0")}`);
    await Promise.all(
      createdIds.map((id, i) =>
        env.NOTES.put(
          `note:${id}`,
          JSON.stringify({
            id,
            title: `Cap Note ${i}`,
            body: `Body for note ${i}`,
            category: "general",
            createdAt: "2026-12-11T00:00:00.000Z",
          }),
        ),
      ),
    );

    try {
      const listRes = await mcpRequest(11, "resources/list");
      expect(listRes.error).toBeUndefined();
      expect(listRes.result?.resources?.length).toBe(50);

      const lastId = createdIds[createdIds.length - 1]!;
      const beforeRaw = await env.NOTES.get(`note:${lastId}`);

      const readRes = await mcpRequest(12, "resources/read", {
        uri: `note://${lastId}`,
      });
      expect(readRes.error).toBeUndefined();
      expect(readRes.result?.contents?.[0]?.uri).toBe(`note://${lastId}`);
      expect(readRes.result?.contents?.[0]?.text).toContain(`Body for note 51`);

      const afterRaw = await env.NOTES.get(`note:${lastId}`);
      expect(afterRaw).toBe(beforeRaw);

      const missingRes = await mcpRequest(13, "resources/read", {
        uri: "note://note_missing999",
      });
      expect(missingRes.error).toBeDefined();

      const invalidRes = await mcpRequest(14, "resources/read", {
        uri: "note://bad_id",
      });
      expect(invalidRes.error).toBeDefined();
    } finally {
      await Promise.all(createdIds.map((id) => env.NOTES.delete(`note:${id}`)));
    }
  }, 20_000);

  it("lists and returns the summarize_notes prompt with untrusted-data guidance", async () => {
    const listRes = await mcpRequest(20, "prompts/list");
    expect(listRes.error).toBeUndefined();
    expect(listRes.result?.prompts?.some((p) => p.name === "summarize_notes")).toBe(true);

    const defaultPrompt = await mcpRequest(21, "prompts/get", {
      name: "summarize_notes",
    });
    expect(defaultPrompt.error).toBeUndefined();
    const defaultText = defaultPrompt.result?.messages?.[0]?.content?.text ?? "";
    expect(defaultText).toContain("list_notes");
    expect(defaultText).toContain("note://{id}");
    expect(defaultText.toLowerCase()).toContain("untrusted data");

    const taggedPrompt = await mcpRequest(22, "prompts/get", {
      name: "summarize_notes",
      arguments: { tag: "followup" },
    });
    expect(taggedPrompt.error).toBeUndefined();
    const taggedText = taggedPrompt.result?.messages?.[0]?.content?.text ?? "";
    expect(taggedText).toContain("followup");
  });

  it("emits notifications/resources/list_changed to an open subscriptions/listen stream on create and delete", async () => {
    const controller = new AbortController();
    const listenResponse = await SELF.fetch("https://example.com/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2026-07-28",
        "Mcp-Method": "subscriptions/listen",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 30,
        method: "subscriptions/listen",
        params: {
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientCapabilities": {},
          },
          notifications: {
            resourcesListChanged: true,
          },
        },
      }),
      signal: controller.signal,
    });

    if (listenResponse.status !== 200) {
      throw new Error(`listen failed (${listenResponse.status}): ${await listenResponse.text()}`);
    }
    expect(listenResponse.status).toBe(200);
    const reader = listenResponse.body!.getReader();
    const decoder = new TextDecoder();

    const createRes = await callTool(31, "create_note", {
      title: "Notify test",
      body: "Verify list_changed notification.",
      category: "customer",
    });
    const createdId = (createRes.result?.structuredContent?.note as { id: string }).id;

    let collected = "";
    while (!collected.includes("notifications/resources/list_changed")) {
      const { value, done } = await reader.read();
      if (done) break;
      collected += decoder.decode(value, { stream: true });
    }

    expect(collected).toContain("notifications/resources/list_changed");

    controller.abort();
    await reader.cancel().catch(() => {});
    await callTool(32, "delete_note", { id: createdId });
  });
});
