/**
 * Filewell's UCP agent profile (Universal Commerce Protocol). Shopify's storefront MCP server fetches
 * the profile named in every call (`meta.ucp-agent.profile`) to negotiate the protocol version and
 * capabilities, and refuses calls whose profile it can't fetch. Filewell only searches and looks up
 * products, so it declares the catalog capabilities and nothing that can take a payment.
 * Served at /ucp/agent-profile.json (src/app/ucp/agent-profile.json/route.ts).
 */

export const UCP_VERSION = "2026-08-25";

export const AGENT_PROFILE = {
  ucp: {
    version: UCP_VERSION,
    services: {
      "dev.ucp.shopping": [
        {
          version: UCP_VERSION,
          spec: `https://ucp.dev/${UCP_VERSION}/specification/overview`,
          transport: "mcp",
          schema: `https://ucp.dev/${UCP_VERSION}/services/shopping/mcp.openrpc.json`,
        },
      ],
    },
    capabilities: {
      "dev.ucp.shopping.catalog.search": [
        {
          version: UCP_VERSION,
          spec: `https://ucp.dev/${UCP_VERSION}/specification/catalog/search`,
          schema: `https://ucp.dev/${UCP_VERSION}/schemas/shopping/catalog_search.json`,
        },
      ],
      "dev.ucp.shopping.catalog.lookup": [
        {
          version: UCP_VERSION,
          spec: `https://ucp.dev/${UCP_VERSION}/specification/catalog/lookup`,
          schema: `https://ucp.dev/${UCP_VERSION}/schemas/shopping/catalog_lookup.json`,
        },
      ],
      "dev.shopify.catalog": [
        {
          version: UCP_VERSION,
          spec: "https://shopify.dev/docs/agents/catalog/storefront-catalog",
          schema: `https://shopify.dev/ucp/schemas/${UCP_VERSION}/shopify_catalog.json`,
          extends: ["dev.ucp.shopping.catalog.lookup", "dev.ucp.shopping.catalog.search"],
        },
      ],
    },
    payment_handlers: {},
  },
};

/** Shopify's public test profile: only for local development, where Shopify can't reach APP_URL. */
export const SHOPIFY_TEST_PROFILE = `https://shopify.dev/ucp/agent-profiles/${UCP_VERSION}/valid-with-capabilities.json`;

/**
 * The profile URL sent to stores: UCP_AGENT_PROFILE_URL if set, else this app's own profile when
 * APP_URL is public https, else (local development) Shopify's test profile.
 */
export function agentProfileUrl(): string {
  if (process.env.UCP_AGENT_PROFILE_URL) return process.env.UCP_AGENT_PROFILE_URL;
  const app = (process.env.APP_URL || "").replace(/\/$/, "");
  if (/^https:\/\//.test(app) && !/\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(app)) return `${app}/ucp/agent-profile.json`;
  return SHOPIFY_TEST_PROFILE;
}
