/**
 * Minimal HTML pages for the Better Auth OAuth login and consent steps.
 * These run in the user's browser when Claude or ChatGPT opens the OAuth flow.
 */
export function loginPageHtml(search: string): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Sign in — Stockroom MCP</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 400px; margin: 4rem auto; padding: 0 1rem; color: #111; }
    h1 { font-size: 1.25rem; }
    label { display: block; margin-top: 0.75rem; font-size: 0.9rem; }
    input { width: 100%; padding: 0.5rem; margin-top: 0.25rem; box-sizing: border-box; }
    button { margin-top: 1rem; padding: 0.6rem 1rem; width: 100%; cursor: pointer; }
    .err { color: #b00020; margin-top: 0.75rem; font-size: 0.9rem; }
  </style>
</head>
<body>
  <h1>Sign in to Stockroom Notes</h1>
  <form id="auth-form">
    <label>Name (for new accounts)<input id="name" type="text" autocomplete="name" /></label>
    <label>Email<input id="email" type="email" required autocomplete="email" /></label>
    <label>Password<input id="password" type="password" required minlength="8" autocomplete="current-password" /></label>
    <button type="submit" data-mode="signin">Sign in</button>
    <button type="button" id="signup-btn">Create account</button>
    <div id="error" class="err" role="alert"></div>
  </form>
  <script>
    const qs = ${JSON.stringify(search)};
    const errEl = document.getElementById("error");
    async function submit(endpoint) {
      errEl.textContent = "";
      const email = document.getElementById("email").value;
      const password = document.getElementById("password").value;
      const name = document.getElementById("name").value || email.split("@")[0];
      const body = endpoint.includes("sign-up") ? { name, email, password } : { email, password };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        errEl.textContent = data.message || "Authentication failed";
        return;
      }
      const params = new URLSearchParams(qs);
      const rawNext = params.get("redirect");
      const next =
        rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//")
          ? rawNext
          : "/api/auth/oauth2/authorize" + qs;
      window.location.href = next;
    }
    document.getElementById("auth-form").addEventListener("submit", (e) => {
      e.preventDefault();
      submit("/api/auth/sign-in/email");
    });
    document.getElementById("signup-btn").addEventListener("click", () => {
      submit("/api/auth/sign-up/email");
    });
  </script>
</body>
</html>`;

  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

export function consentPageHtml(search: string): Response {
  const params = new URLSearchParams(search);
  const scope = params.get("scope") ?? "openid profile email";
  const clientId = params.get("client_id") ?? "MCP Client";

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Authorize — Stockroom MCP</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 440px; margin: 4rem auto; padding: 0 1rem; color: #111; }
    h1 { font-size: 1.25rem; }
    code { background: #f4f4f4; padding: 0.15rem 0.3rem; border-radius: 3px; }
    button { margin-top: 1rem; padding: 0.6rem 1rem; margin-right: 0.5rem; cursor: pointer; }
    .err { color: #b00020; margin-top: 0.75rem; font-size: 0.9rem; }
  </style>
</head>
<body>
  <h1>Authorize access</h1>
  <p>Client <code>${escapeHtml(clientId)}</code> is requesting access with scopes: <code>${escapeHtml(scope)}</code>.</p>
  <button id="allow">Allow</button>
  <button id="deny">Deny</button>
  <div id="error" class="err" role="alert"></div>
  <script>
    const qs = ${JSON.stringify(search)};
    const errEl = document.getElementById("error");
    async function decide(accept) {
      errEl.textContent = "";
      const res = await fetch("/api/auth/oauth2/consent" + qs, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          accept,
          oauth_query: qs.startsWith("?") ? qs.slice(1) : qs,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        errEl.textContent = data.message || "Consent request failed";
        return;
      }
      const nextUrl = data.url || data.redirectURI;
      if (nextUrl) {
        window.location.href = nextUrl;
      }
    }
    document.getElementById("allow").addEventListener("click", () => decide(true));
    document.getElementById("deny").addEventListener("click", () => decide(false));
  </script>
</body>
</html>`;

  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
