# Good vs. Bad MCP Tool Design

This comparison contrasts the deliberately poor `do_note` tool in [src/bad-tool-example.ts](src/bad-tool-example.ts) with the four notes tools (`list_notes`, `get_note`, `create_note`, `delete_note`) in [src/index.ts](src/index.ts).

| Dimension | Bad (`do_note`) | Good (`list_notes`, `get_note`, `create_note`, `delete_note`) |
| --- | --- | --- |
| **Tool naming & split** | One vague verb (`do_note`) mixes reads, writes, and deletes. | One tool per action with clear verbs; reads and writes are separated. |
| **Description** | Missing—the model has to guess what the tool does and when to use it. | States what each tool does, what it returns, and which sibling tool to call instead. |
| **Input schema** | Loose `action: z.string().optional()` and `data: z.any().optional()` with no `.describe()`. | Strict Zod 4 schemas (`z.enum`, regex IDs, length bounds, integer `limit`) with `.describe()` on every field. |
| **Annotations** | None—hosts assume worst-case permissions and cannot auto-approve safe reads or warn on deletes. | `readOnlyHint: true` on `list_notes` / `get_note`; `destructiveHint: true` on `delete_note`. |
| **Output & errors** | Returns `"ok"` with no ID or `structuredContent`, and gives no recovery path on failure. | Returns `structuredContent` + a concise text summary, and `{ isError: true }` with actionable hints (e.g., suggesting `list_notes`). |

## Why the good version gets called correctly more often

1. **Tool selection happens from names and descriptions alone:** When a user asks to "save a follow-up note for Acme," the model sees `create_note` with a clear description and `category` enum (`"followup"`), instead of guessing whether `do_note` even supports saving notes.
2. **Valid arguments on the first try:** Tight Zod constraints and `.describe()` hints tell the model the exact format (`note_...` IDs, `1–120` char titles, `1–50` limits), avoiding trial-and-error calls.
3. **Safe host UX and self-correction:** `readOnlyHint` and `destructiveHint` let Claude and ChatGPT auto-run reads while confirming deletes, and recoverable `isError: true` messages tell the model what to call next (`list_notes`) instead of hitting a dead end.
