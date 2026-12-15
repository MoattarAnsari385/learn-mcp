import fs from "node:fs";
import path from "node:path";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

function readNeonTestUrl(): string {
  const fromEnv = process.env.NEON_TEST_URL?.trim();
  if (fromEnv && !fromEnv.startsWith("replace-with-")) {
    return fromEnv;
  }

  const devVarsPath = path.resolve(process.cwd(), ".dev.vars");
  if (fs.existsSync(devVarsPath)) {
    const raw = fs.readFileSync(devVarsPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim();
      if (key === "NEON_TEST_URL" && val && !val.startsWith("replace-with-")) {
        return val;
      }
    }
  }

  return "";
}

const neonTestUrl = readNeonTestUrl();

export default defineConfig({
  plugins: [
    cloudflareTest({
      config: true,
      miniflare: {
        hyperdrives: {
          HYPERDRIVE:
            neonTestUrl || "postgresql://unused:unused@127.0.0.1:5432/unused",
        },
        bindings: {
          BETTER_AUTH_SECRET: "vitest-only-secret-at-least-32-characters-long",
          NEON_URL: neonTestUrl,
        },
      },
    }),
  ],
});
