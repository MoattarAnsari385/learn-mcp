/// <reference types="@cloudflare/vitest-plugin/types" />
/// <reference types="vite/client" />
import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import migrationSql from "../migrations/0001_better_auth.sql?raw";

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

/**
 * Signs up a user (creating their personal company as admin), registers a test OAuth
 * client via DCR fallback, completes PKCE + consent, and returns an access token + userId.
 */
async function signUpAndGetToken(
  name: string,
  email: string,
): Promise<{ accessToken: string; userId: string; orgId: string }> {
  const password = "test-password-1234";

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

  const regRes = await SELF.fetch("https://example.com/api/auth/oauth2/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Test MCP Client",
      redirect_uris: ["https://client.example/callback"],
      grant_types: ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });
  expect(regRes.status).toBe(201);
  const regData = (await regRes.json()) as { client_id: string };

  const verifierBytes = crypto.getRandomValues(new Uint8Array(32));
  const codeVerifier = base64Url(verifierBytes.buffer);
  const challengeDigest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(codeVerifier),
  );
  const codeChallenge = base64Url(challengeDigest);

  const authUrl = new URL("https://example.com/api/auth/oauth2/authorize");
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("client_id", regData.client_id);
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
    client_id: regData.client_id,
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

describe("learn-mcp-step-04 notes MCP server", () => {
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

  it("creates, lists, gets, and deletes per-user notes in Workers KV", async () => {
    const createRes = await callTool(alice.accessToken, 1, "create_note", {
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
    expect(createdNote.id).toMatch(/^note_/);

    // Verify the KV key uses org:<orgId>:user:<userId>:note:<noteId>.
    const rawKv = await env.NOTES.get(
      `org:${alice.orgId}:user:${alice.userId}:note:${createdNote.id}`,
    );
    expect(rawKv).toBeTruthy();

    const listRes = await callTool(alice.accessToken, 2, "list_notes", {
      category: "followup",
      limit: 10,
    });
    const listedNotes = listRes.result?.structuredContent?.notes as Array<{ id: string }>;
    expect(listedNotes.some((n) => n.id === createdNote.id)).toBe(true);

    const getRes = await callTool(alice.accessToken, 3, "get_note", {
      id: createdNote.id,
    });
    expect(getRes.result?.isError).not.toBe(true);

    const deleteRes = await callTool(alice.accessToken, 4, "delete_note", {
      id: createdNote.id,
    });
    expect(deleteRes.result?.structuredContent?.deleted).toBe(true);
  });

  it("prevents one user from reading or listing another user's note via tools or note:// resources", async () => {
    const createRes = await callTool(alice.accessToken, 10, "create_note", {
      title: "Alice Private Note",
      body: "Confidential pricing terms.",
      category: "customer",
    });
    const aliceNote = createRes.result?.structuredContent?.note as { id: string };

    // Bob cannot get Alice's note via get_note.
    const bobGet = await callTool(bob.accessToken, 11, "get_note", {
      id: aliceNote.id,
    });
    expect(bobGet.result?.isError).toBe(true);

    // Bob's list_notes does not include Alice's note.
    const bobList = await callTool(bob.accessToken, 12, "list_notes", { limit: 50 });
    const bobNotes = bobList.result?.structuredContent?.notes as Array<{ id: string }>;
    expect(bobNotes.some((n) => n.id === aliceNote.id)).toBe(false);

    // Bob's resources/list does not include Alice's note.
    const bobResList = await mcpRequest(bob.accessToken, 13, "resources/list");
    expect(
      bobResList.result?.resources?.some((r) => r.uri === `note://${aliceNote.id}`),
    ).toBe(false);

    // Bob's resources/read on Alice's note URI fails.
    const bobResRead = await mcpRequest(bob.accessToken, 14, "resources/read", {
      uri: `note://${aliceNote.id}`,
    });
    expect(bobResRead.error).toBeDefined();

    // Clean up Alice's note.
    await callTool(alice.accessToken, 15, "delete_note", { id: aliceNote.id });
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

  it("exposes notes via resources/templates/list, resources/list, and resources/read for the owning user", async () => {
    const createRes = await callTool(alice.accessToken, 30, "create_note", {
      title: "Resource Test Note",
      body: "Body for resource test.",
      category: "general",
    });
    const note = createRes.result?.structuredContent?.note as { id: string };

    const templatesRes = await mcpRequest(alice.accessToken, 31, "resources/templates/list");
    expect(
      templatesRes.result?.resourceTemplates?.some(
        (t) => t.uriTemplate === "note://{id}",
      ),
    ).toBe(true);

    const listRes = await mcpRequest(alice.accessToken, 32, "resources/list");
    expect(
      listRes.result?.resources?.some((r) => r.uri === `note://${note.id}`),
    ).toBe(true);

    const readRes = await mcpRequest(alice.accessToken, 33, "resources/read", {
      uri: `note://${note.id}`,
    });
    expect(readRes.result?.contents?.[0]?.text).toContain("Body for resource test.");

    await callTool(alice.accessToken, 34, "delete_note", { id: note.id });
  });
});
