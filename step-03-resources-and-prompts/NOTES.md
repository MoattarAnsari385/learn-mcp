Live MCP URL: https://learn-mcp-step-03.moattar-mcp.workers.dev/mcp

# Step 03 Notes: Resources and Prompts

## Why MCP prompts are rarely used today vs. Skills over MCP (step 10)

MCP prompts are still part of the specification, but few production servers rely on them today. Skills served over MCP (`skill://` resources, introduced in step 10) have largely taken over reusable procedures:

- **Who picks it:** A **prompt** is user-controlled—a person has to open a slash menu or prompt picker and choose it manually. A **skill** is model-controlled—the model discovers available skills and loads the one it needs based on user intent without requiring the user to remember a command name.
- **When it loads:** A **prompt** loads upfront only when the user explicitly triggers it, injecting its full message template into the conversation. A **skill** loads progressively and just in time: the model sees short skill metadata first and reads the full `skill://` resource only when the task calls for it.
- **Why skills work better across clients:** Prompt UI support varies widely across MCP clients (some hide prompts or don't surface arguments consistently). Skills over MCP build on standard **resources** and **tools**, which work more reliably across clients and let the same server carry domain know-how (and later, per-company skills) in a portable way.

## Whole-server primitive review

| Feature | Primitive | Why it belongs here | Suggested evolution / move |
|---|---|---|---|
| `create_note` | **Tool** | Writes a new note to Workers KV and triggers `notifications/resources/list_changed` (side effect, model-invoked from conversation). | Keep as a tool; scope KV keys per user/company starting in steps 4 and 7. |
| `delete_note` | **Tool** | Permanently deletes a note from KV and triggers `notifications/resources/list_changed` (destructive side effect). | Keep as a tool; add elicitation confirmation in step 16. |
| `list_notes` | **Tool** | Parameterized query (`category`, `limit`) that the model calls on demand to discover note IDs and summaries. | Keep as a tool; model needs autonomous filtering that `resources/list` does not provide. |
| `get_note` | **Tool** | Lets the model fetch a single note's full body by ID when the user has not attached it as a resource. | Keep alongside `note://{id}` so autonomous model workflows still work even in clients with limited resource UI. |
| `note://{id}` (`note` template) | **Resource** | Read-only data at a stable URI that the host app or user can browse (`resources/list`, capped at 50 notes) and attach (`resources/read` for any ID) without side effects. | Keep as a resource; move KV keys behind user/tenant scoping in steps 4 and 7. |
| `summarize_notes` | **Prompt** | User-picked template with an optional `tag` argument that guides the model to read notes (treating bodies as untrusted data) and summarize them. | **Move to a `skill://` resource in step 10** so the model can load the summarization procedure automatically without requiring the user to pick a prompt. |

## Resource list-changed notifications in a stateless Worker

`create_note` and `delete_note` call `handler.notify.resourcesChanged()`. That publishes `notifications/resources/list_changed` to the in-process `ServerEventBus` inside `createMcpHandler`. Only clients holding an open `subscriptions/listen` stream on that **same handler instance** receive the notification—clients that never opened `subscriptions/listen`, or requests routed to a different Worker isolate, do not see it. That is expected for a stateless Worker in this step.

## Screenshots

- `claude.png`: Shows Claude using the `learn-mcp-step-03` integration to list the saved customer note (`Test Co`, `note_792a97c84066`) and running `summarize_notes` with a PDF attached.
- `chatgpt.png`: Shows ChatGPT listing the saved customer note (`Test Co`) and running `summarize_notes` with `KSOR.pdf` attached.

## How clients show resources and prompts

- **Claude (claude.ai / Claude Desktop):** In `claude.png`, Claude loads the `learn-mcp-step-03` integration tools (`list_notes` / `get_note`) to answer note questions and lets you trigger `summarize_notes` in chat.
- **ChatGPT:** In `chatgpt.png`, ChatGPT calls the notes tools to display saved notes and shows `summarize_notes` as a chat message; `note://{id}` resource listing and reading were verified with `npm test` and the MCP Inspector.

## Reflection

- **What I learned:** I learned that the model chooses tools, the app or user attaches resources, and the user picks prompts; reading a resource must change nothing, and the list-changed notification only reaches clients with an open `subscriptions/listen` stream.
- **What was hard and how I got past it:** The new `cf dev` server runs on port `5173` instead of `8787`, and on Windows `curl.exe` needed the JSON body in a file; I solved it by reading the dev server output.
- **What I will learn next on my own:** I will learn sign-in (auth) and how to connect the server to a real database.
