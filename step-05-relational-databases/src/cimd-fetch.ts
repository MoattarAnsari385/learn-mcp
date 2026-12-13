import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * Fetches a Client ID Metadata Document (or related metadata resource such as jwks_uri).
 * Enforces HTTPS, disables automatic redirect following, rejects 301/302/303/307/308
 * redirects, and passes 304 Not Modified responses through for cache revalidation.
 */
export const fetchClientMetadataResource: ClientMetadataResourceFetch = async (
  input,
  init,
) => {
  const url =
    typeof input === "string"
      ? new URL(input)
      : input instanceof URL
        ? input
        : new URL(input.url);

  if (url.protocol !== "https:") {
    throw new Error(`Client metadata URL must use https: ${url.toString()}`);
  }

  const response = await fetch(input, {
    ...init,
    redirect: "manual",
  });

  if (REDIRECT_STATUSES.has(response.status)) {
    throw new Error(
      `Redirects (${response.status}) are not allowed when fetching client metadata`,
    );
  }

  // Allow 304 Not Modified through so Better Auth's CIMD cache revalidation works.
  return response;
};
