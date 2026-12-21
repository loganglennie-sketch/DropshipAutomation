import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

// Shopify sign-in (OAuth authorization code grant, expiring offline tokens) and Admin GraphQL calls.
// Checked against shopify.dev, December 2026.

export const API_VERSION = "2026-10";
export const SCOPES = "read_products,write_products,read_online_store_pages,write_online_store_pages,read_orders,read_files,write_files";
const SHOP_RE = /^[a-zA-Z0-9][a-zA-Z0-9-]*\.myshopify\.com$/;
// Tests point this at a stand-in server; normally requests go to the shop itself.
const base = (shop: string) => process.env.SHOPIFY_TEST_URL ? `${process.env.SHOPIFY_TEST_URL}/${shop}` : `https://${shop}`;

export class ShopifyError extends Error {
  constructor(message: string, public code?: "reconnect" | "scopes" | "ip" | "throttled" | "other") { super(message); }
}

// Accepts "name", "name.myshopify.com", "https://name.myshopify.com/admin" or "admin.shopify.com/store/name".
export function normaliseShop(input: string) {
  let s = input.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const admin = s.match(/^admin\.shopify\.com\/store\/([a-z0-9][a-z0-9-]*)/);
  if (admin) s = admin[1];
  s = s.split("/")[0];
  if (!s.includes(".")) s += ".myshopify.com";
  return SHOP_RE.test(s) ? s : null;
}
export const validShop = (s: string | null): s is string => !!s && SHOP_RE.test(s);

// Remove hmac, sort the rest by name, join as a query string, HMAC-SHA256 with the client secret (hex).
export function verifyHmac(params: URLSearchParams, secret: string) {
  if (!secret) return false;
  const given = params.get("hmac") ?? "";
  const message = [...params.entries()]
    .filter(([k]) => k !== "hmac" && k !== "signature")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const expected = createHmac("sha256", secret).update(message).digest("hex");
  return given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

export function authorizeUrl(shop: string, clientId: string, redirectUri: string, state: string) {
  const q = new URLSearchParams({ client_id: clientId, scope: SCOPES, redirect_uri: redirectUri, state });
  return `${base(shop)}/admin/oauth/authorize?${q}`;
}

export type ShopTokens = { access_token: string; refresh_token: string | null; expires_at: string | null; refresh_expires_at: string | null; scope: string };

async function tokenRequest(shop: string, body: Record<string, string>): Promise<ShopTokens> {
  let res: Response;
  try {
    res = await fetch(`${base(shop)}/admin/oauth/access_token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams(body),
      cache: "no-store",
    });
  } catch {
    throw new ShopifyError("Couldn’t reach Shopify. Try again in a minute.", "other");
  }
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.access_token) {
    if (res.status === 401 || res.status === 400) throw new ShopifyError("Shopify didn’t accept the sign-in. Press “Connect” to sign in to the store again.", "reconnect");
    throw new ShopifyError(`Shopify sign-in failed (HTTP ${res.status}). Try again.`, "other");
  }
  const at = (secs: unknown) => (Number(secs) > 0 ? new Date(Date.now() + Number(secs) * 1000).toISOString() : null);
  return {
    access_token: d.access_token,
    refresh_token: d.refresh_token ?? null,
    expires_at: at(d.expires_in),
    refresh_expires_at: at(d.refresh_token_expires_in),
    scope: String(d.scope ?? ""),
  };
}

export const exchangeCode = (shop: string, client_id: string, client_secret: string, code: string) =>
  tokenRequest(shop, { client_id, client_secret, code, expiring: "1" });

export const refreshTokens = (shop: string, client_id: string, client_secret: string, refresh_token: string) =>
  tokenRequest(shop, { client_id, client_secret, grant_type: "refresh_token", refresh_token });

// write_x includes read_x, so check the write scopes we asked for.
export function missingScopes(granted: string) {
  const have = new Set(granted.split(",").map((s) => s.trim()));
  return SCOPES.split(",").filter((s) => !have.has(s) && !(s.startsWith("read_") && have.has("write_" + s.slice(5))));
}

// One Admin GraphQL request, retrying a couple of times if Shopify says slow down.
export async function graphql<T = Record<string, unknown>>(shop: string, token: string, query: string, variables?: Record<string, unknown>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${base(shop)}/admin/api/${API_VERSION}/graphql.json`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-shopify-access-token": token },
        body: JSON.stringify({ query, variables }),
        cache: "no-store",
      });
    } catch {
      throw new ShopifyError("Couldn’t reach Shopify. Try again in a minute.", "other");
    }
    const text = await res.text();
    let d: { data?: T; errors?: { message?: string; extensions?: { code?: string } }[] | string } = {};
    try { d = JSON.parse(text); } catch {}
    const errText = typeof d.errors === "string" ? d.errors : (d.errors ?? []).map((e) => e.message).join("; ");
    const throttled = res.status === 429 || (Array.isArray(d.errors) && d.errors.some((e) => e.extensions?.code === "THROTTLED"));
    if (throttled && attempt < 3) { await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt)); continue; }
    if (throttled) throw new ShopifyError("Shopify says we’re going too fast. Wait a minute and try again.", "throttled");
    if (res.status === 401) throw new ShopifyError("The store connection has run out. Press “Connect” to sign in to the store again.", "reconnect");
    if (res.status === 403) {
      if (/allowlist|IP address|not allowed from/i.test(text)) throw new ShopifyError("Shopify blocked the request because of the app’s IP allowlist. Check the allowlist settings in the Dev Dashboard (see README).", "ip");
      if (/Non-expiring access tokens/i.test(text)) throw new ShopifyError("Shopify needs a fresh sign-in. Press “Connect” again.", "reconnect");
      throw new ShopifyError(`Shopify refused the request: ${errText || "missing permission"}. Check the app’s scopes in the Dev Dashboard.`, "scopes");
    }
    if (!res.ok) throw new ShopifyError(`Shopify returned an error (HTTP ${res.status})${errText ? `: ${errText}` : ""}.`, "other");
    if (errText && !d.data) throw new ShopifyError(`Shopify returned an error: ${errText}`, "other");
    return d.data as T;
  }
}
