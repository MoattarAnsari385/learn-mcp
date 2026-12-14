import { betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { fetchClientMetadataResource } from "./cimd-fetch";

export interface AuthEnv {
  DB: D1Database;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
}

/**
 * Builds the Better Auth instance for a Worker request using the D1 binding
 * and the resolved origin as the canonical base URL / MCP resource.
 */
export function createAuth(env?: Partial<AuthEnv>, requestOrigin?: string) {
  const baseURL = env?.BETTER_AUTH_URL ?? requestOrigin ?? "http://localhost:8787";
  const db = env?.DB;
  const isCliStub = db === cliD1Stub;
  const secret = env?.BETTER_AUTH_SECRET;

  if (!isCliStub && !secret) {
    throw new Error("BETTER_AUTH_SECRET is required.");
  }

  return betterAuth({
    baseURL,
    trustedOrigins: [baseURL],
    secret: secret ?? "cli-schema-generation-placeholder-secret",
    database: db,
    emailAndPassword: {
      enabled: true,
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            if (!db) return;
            const existing = await db
              .prepare("SELECT id FROM member WHERE userId = ? LIMIT 1")
              .bind(user.id)
              .first<{ id: string }>();
            if (existing) return;

            const orgId = crypto.randomUUID();
            const memberId = crypto.randomUUID();
            const now = new Date().toISOString();
            const label =
              typeof user.name === "string" && user.name.trim().length > 0
                ? user.name.trim()
                : user.email;
            const slugBase = label
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/^-|-$/g, "")
              .slice(0, 32);
            const slug = `${slugBase || "personal"}-${orgId.slice(0, 8)}`;

            // Create a personal company on first sign-in with the user as admin.
            await db.batch([
              db
                .prepare(
                  "INSERT INTO organization (id, name, slug, createdAt) VALUES (?, ?, ?, ?)",
                )
                .bind(orgId, `${label}'s Company`, slug, now),
              db
                .prepare(
                  "INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)",
                )
                .bind(memberId, orgId, user.id, "admin", now),
            ]);
          },
        },
      },
    },
    plugins: [
      jwt(),
      organization({
        creatorRole: "admin",
      }),
      mcp({
        loginPage: "/login",
        consentPage: "/consent",
        resource: `${baseURL}/mcp`,
        allowDynamicClientRegistration: false,
        allowUnauthenticatedClientRegistration: false,
        scopes: ["openid", "profile", "email", "offline_access"],
        customAccessTokenClaims: async ({ user }) => {
          if (!db || !user?.id) return {};
          const membership = await db
            .prepare(
              "SELECT organizationId FROM member WHERE userId = ? ORDER BY createdAt ASC LIMIT 1",
            )
            .bind(user.id)
            .first<{ organizationId: string }>();
          return membership ? { orgId: membership.organizationId } : {};
        },
      }),
      cimd({
        fetchClientMetadataResource,
        metadataProfile: "mcp-2026-07-28",
      }),
    ],
  });
}

// Export a static instance for `npx auth generate` schema generation.
const cliStmt = {
  bind: () => cliStmt,
  all: async () => ({ results: [], success: true, meta: {} }),
  first: async () => null,
  run: async () => ({ results: [], success: true, meta: {} }),
  raw: async () => [],
};

const cliD1Stub = {
  prepare: () => cliStmt,
  batch: async () => [],
  exec: async () => ({ count: 0, duration: 0 }),
} as unknown as D1Database;

export const auth = createAuth({ DB: cliD1Stub });
