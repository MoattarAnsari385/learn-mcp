Live MCP URL: https://learn-mcp-step-01.moattar-mcp.workers.dev/mcp

## Run, Test, and Deploy

Run these commands inside `step-01-hello-world/`:

- `npm install` — Install dependencies.
- `npm run dev` — Start the Worker locally at `http://localhost:8787/mcp`.
- `npm test` — Run the Vitest suite in the Workers runtime.
- `npm run typecheck` — Generate Worker types (`wrangler types`) and type-check with TypeScript (`tsc`).
- `npm run deploy` — Deploy the Worker to Cloudflare (run `npx wrangler login` first).

## Reflection

- **What I learned:** I learned that the server is stateless, so a fresh `McpServer` is built inside the factory for every request, which I proved with a test that sends 20 concurrent `greet` calls, and I learned how to deploy a Worker to Cloudflare and connect it to Claude and ChatGPT.
- **What was hard and how I got past it:** My Node.js version was too old (`24.21.0`), so I updated it to `24.24.0`, set `compatibility_date` to today's UTC date, and used the MCP Inspector to test both tools locally and on the live URL.
- **What I will learn next on my own:** Next, I will learn how Streamable HTTP works under the hood, as well as adding authentication and a database in the upcoming steps.
