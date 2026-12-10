# Step 02: Tool Design — Notes

Live MCP URL: https://learn-mcp-step-02.moattar-mcp.workers.dev/mcp

## Run, test, and deploy with the `cf` CLI

All commands run from `step-02-tool-design/`:

- `npm install` — Installs dependencies, including the local `cf` CLI and Cloudflare Vite plugin.
- `npm run dev` — Starts the local Workers runtime (`cf dev`) with the `/mcp` endpoint.
- `npm run typecheck` — Generates `.cloudflare/types` (`cf workers types`) and runs `tsc`.
- `npm test` — Runs the Vitest suite inside the Workers runtime (`@cloudflare/vitest-plugin`).
- `npx cf auth login` — Signs in to Cloudflare in the browser when needed.
- `npm run deploy` — Builds and deploys `learn-mcp-step-02` (`cf deploy`) bound to the `NOTES` Workers KV namespace (`learn-mcp-step-02-notes`).

## Reflection

- **What I learned:** Tool names, descriptions, and schemas are what the model uses to pick the right tool, annotations like `destructiveHint` tell hosts when to ask for confirmation, and notes are stored in Workers KV because many copies of the Worker may answer requests.
- **What was hard:** The new `cf` CLI worked differently from `wrangler` (`cf migrate`, `cf auth login`, and the `--title` flag for KV namespaces), and I got past it by reading the `--help` output.
- **What I will learn next on my own:** Adding authentication and a real database in the next steps.
