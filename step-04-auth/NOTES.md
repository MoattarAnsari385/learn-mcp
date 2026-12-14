Live MCP URL: https://learn-mcp-step-04.moattar-mcp.workers.dev/mcp

## How Auth Works

- **Better Auth + D1:** Users, sessions, organizations, memberships, and OAuth state live in Cloudflare D1 (`learn-mcp-step-04-auth`), separate from the Workers KV notes store.
- **OAuth Server & Discovery:** `mcp()` from `@better-auth/mcp` acts as the OAuth 2.1 authorization server bound to `/mcp`, exposing `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server`.
- **Client ID Metadata Documents (CIMD):** `@better-auth/cimd` lets Claude and ChatGPT identify themselves with HTTPS metadata URLs.
- **Verified Identity & Roles:** `/mcp` verifies the bearer token with `requireMcpAuth`, reads `userId` and `orgId` strictly from the verified token (never from tool arguments), and looks up the caller's current `role` (`member` or `admin`) in D1's `member` table on every request.
- **Per-User KV Keys:** Notes are stored under `org:<orgId>:user:<userId>:note:<noteId>` and listed only by that prefix across tools and `note://{id}` resources, while `list_company_members` is restricted to `admin` callers.

## Security Review

- **Closed open client registration:** Turned off Dynamic Client Registration (`allowDynamicClientRegistration: false`, `allowUnauthenticatedClientRegistration: false`) so clients connect through CIMD only.
- **Fixed open redirect on `/login`:** Restricted the `redirect` query parameter to same-origin relative paths (`/` without `//`).
- **Removed hardcoded secret fallback:** `createAuth` now requires `BETTER_AUTH_SECRET` at runtime instead of falling back to a default string.
- **Added `/mcp` CORS handling:** Added `OPTIONS` preflight support and CORS headers (`Access-Control-Allow-Origin` and `Access-Control-Expose-Headers: WWW-Authenticate`) on `/mcp` and discovery responses.
- **Hardened CIMD fetcher:** `fetchClientMetadataResource` disables automatic redirects, rejects `301`, `302`, `303`, `307`, and `308` responses, and lets `304 Not Modified` through for cache revalidation.
- **Re-tested clients:** Re-tested sign-in in both Claude and ChatGPT after turning open client registration off.

## Screenshots

- `claude.png`
- `claude-2.png`
- `chatgpt.png`
- `chatgpt-2.png`
- `chatgpt-3.png`
- `chatgpt-4.png`
- `inspector-auth.png`
- `isolation.png`

## Run, Test, and Deploy

- **Local dev:** `npm install`, copy `.dev.vars.example` to `.dev.vars` (never commit `.dev.vars`), apply local D1 migrations with `npx cf d1 migrations apply d17750e0-7e00-4078-93c8-db758530bd4f --local`, then run `npm run dev`.
- **Typecheck & tests:** `npm run typecheck` and `npm test` (15 Vitest tests in the Workers runtime).
- **Remote deploy & secrets:** Apply remote D1 migrations with `npx cf d1 migrations apply d17750e0-7e00-4078-93c8-db758530bd4f`, deploy with `npm run deploy` (`cf deploy`), set `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL` in your own terminal using `npx cf workers secrets update <NAME>` (never committed), and redeploy if needed.

Defence video: https://drive.google.com/file/d/1LoJQAuIXTTDFRYFUMXc7vA2JTHY99CGZ/view?usp=sharing

## Defence (written)

1. **It works:** I connected the deployed `/mcp` server from both Claude and ChatGPT, signed in through the OAuth flow, and created and listed notes.
2. **One tool end to end:** When `create_note` runs, the server first verifies the bearer token, reads my user ID and company from the verified token claims, writes the note to Workers KV under `org:<orgId>:user:<userId>:note:<noteId>`, and returns both a short text summary and structured JSON output.
3. **Tenant isolation:** The company always comes from the verified token and never from tool arguments, so when a second user signs in they see an empty note list, which is shown in `isolation.png` and verified by the Vitest cross-user test.
4. **One change I made:** After running the security review, I turned off open Dynamic Client Registration so clients connect with CIMD only, and then re-tested sign-in in both Claude and ChatGPT.

## Reflection

What I learned: The MCP server is an OAuth resource server where the company comes from the verified token and never from the model, and hiding a tool is not authorization because every tool must enforce roles on the server.
What was hard: Setting up D1, remote migrations, and secrets—and realizing the Worker must exist before secrets can be set—which I solved by reading the `--help` output and the error messages carefully.
What I will learn next: How to connect a real business database and enforce multi-tenancy across tenant data.
