# Step 00 Notes

## Tool versions
- node: v24.24.0
- npm: 11.19.0
- git: 2.51.0.windows.2
- wrangler: 4.172.1

## Checks
| Check | Passed? | What I read |
|---|---|---|
| 1. Git and GitHub | Yes | Forked and cloned my fork with GitHub Desktop |
| 2. The terminal | Yes, after updating Node from 24.21.0 to 24.24.0 | Ran the four version commands; set an environment variable and saw it disappear in a new window |
| 3. Reading TypeScript | Passed after review | 14.4 Zod schemas, 14.5 int and positive rules, 14.8 async and await |
| 4. HTTP, JSON and APIs | Yes | Ran curl.exe -i on the GitHub API: status 200, content-type application/json, default_branch main |
| 5. SQL basics | Passed after review | 19.2 keys, 19.3 JOIN and GROUP BY |
| 6. Keeping secrets safe | Passed after review | 14.7 where the key goes, F0 keys on my computer, F6 secrets |
| 7. Working with Claude | Yes | Claude Project with "never commit or push" instructions, mcp-server-dev plugin added, build-mcp-server skill answered "remote server over HTTP" without editing files |

Note for check 7: I use Cursor as my local coding partner, and I do every git action myself in GitHub Desktop.

## Reflection
1. What I learned: A tool version can be too old even when it is already installed. My Node was 24.21.0, but the bootcamp needs 24.22.1 or newer, so I installed 24.24.0. I also relearned that an environment variable only lives in the terminal session where it was set, and that in SQL the WHERE clause filters rows before GROUP BY runs.
2. What was hard and how I got past it: It had been a long time since I practised SQL and TypeScript by hand, so I went through the answers and the matching book sections until I could explain each one.
3. What I will learn next on my own: How to deploy my first remote MCP server on Cloudflare Workers (Step 01), and how Wrangler secrets keep keys out of my code.