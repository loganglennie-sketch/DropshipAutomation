import "server-only";
import { createHmac } from "node:crypto";
import type { SupplierProduct } from "@/lib/ai/schema";

// Talks to the AliExpress Open Platform (the dropshipping API).
// Every call is signed with the app secret, which only lives in Vercel's settings.

const BASE = process.env.ALIEXPRESS_API_URL || "https://api-sg.aliexpress.com";

export class AliExpressError extends Error {
  constructor(message: string, public code?: string) { super(message); }
}

export const aliConfigured = () => !!(process.env.ALIEXPRESS_APP_KEY && process.env.ALIEXPRESS_APP_SECRET);

type Params = Record<string, string | number | boolean | undefined>;

// HMAC-SHA256 over the parameters sorted by name, each written as name+value.
// Calls to a path (like /auth/token/create) put the path in front.
export function sign(params: Params, secret: string, path = "") {
  const base = path + Object.keys(params)
    .filter((k) => params[k] !== undefined && k !== "sign")
    .sort()
    .map((k) => k + String(params[k]))
    .join("");
  return createHmac("sha256", secret).update(base, "utf8").digest("hex").toUpperCase();
}

async function call(target: { path: string } | { method: string }, params: Params) {
  const app_key = process.env.ALIEXPRESS_APP_KEY, secret = process.env.ALIEXPRESS_APP_SECRET;
  if (!app_key || !secret) throw new AliExpressError("AliExpress isn’t set up yet. Add ALIEXPRESS_APP_KEY and ALIEXPRESS_APP_SECRET in Vercel’s settings.");
  const all: Params = { ...params, app_key, sign_method: "sha256", timestamp: Date.now() };
  let url: string;
  if ("path" in target) {
    url = BASE + "/rest" + target.path;
    all.sign = sign(all, secret, target.path);
  } else {
    url = BASE + "/sync";
    all.method = target.method;
    all.simplify = true;
    all.sign = sign(all, secret);
  }
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(all)) if (v !== undefined) qs.set(k, String(v));

  let res: Response;
  try {
    res = await fetch(`${url}?${qs}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded;charset=utf-8" }, cache: "no-store" });
  } catch {
    throw new AliExpressError("Couldn’t reach AliExpress. Try again in a minute.");
  }
  const data = await res.json().catch(() => null);
  if (!data) throw new AliExpressError(`AliExpress sent back something unexpected (HTTP ${res.status}). Try again.`);
  const err = data.error_response ?? (data.code && String(data.code) !== "0" ? data : null);
  if (err) {
    const code = String(err.code ?? "");
    const expired = /IllegalAccessToken|InvalidSession|SessionExpired|MissingSession|IllegalRefreshToken/i.test(code);
    throw new AliExpressError(explain(code, err.msg ?? err.message ?? err.sub_msg), expired ? "NotConnected" : code);
  }
  return data;
}

function explain(code: string, msg?: string) {
  if (/InvalidAppKey|IncompleteSignature|InvalidSignature/i.test(code))
    return "AliExpress didn’t accept the app key or secret. Check ALIEXPRESS_APP_KEY and ALIEXPRESS_APP_SECRET in Vercel.";
  if (/IllegalAccessToken|InvalidSession|SessionExpired|MissingSession|IllegalRefreshToken|InvalidCode/i.test(code))
    return "The AliExpress connection has expired. Press “Connect AliExpress” to sign in again.";
  if (/AppCall?Limit|ApiCallLimit|Throttl|Frequency/i.test(code)) return "AliExpress says we’re asking too often. Wait a minute and try again.";
  if (/InsufficientISVPermissions|InsufficientPermission|AccessDenied/i.test(code))
    return "Your AliExpress app isn’t allowed to read products yet. Check the app has the Dropshipping API permission and has been approved.";
  return `AliExpress returned an error${code ? ` (${code})` : ""}${msg ? `: ${msg}` : ""}.`;
}

// ---- Sign-in (OAuth) -------------------------------------------------------

export function authorizeUrl(redirectUri: string, state: string) {
  const q = new URLSearchParams({ response_type: "code", force_auth: "true", redirect_uri: redirectUri, client_id: process.env.ALIEXPRESS_APP_KEY ?? "", state });
  return `${BASE}/oauth/authorize?${q}`;
}

export type Tokens = { access_token: string; refresh_token: string | null; expires_at: string | null; refresh_expires_at: string | null; account: string | null };

function tokens(d: Record<string, unknown>): Tokens {
  const t = (d.access_token ? d : (d.result ?? d.data ?? {})) as Record<string, unknown>;
  if (typeof t.access_token !== "string" || !t.access_token) throw new AliExpressError("AliExpress didn’t send a sign-in token. Try connecting again.");
  const at = (ms: unknown, secs: unknown) => {
    const n = Number(ms);
    if (Number.isFinite(n) && n > 1e12) return new Date(n).toISOString();
    const s = Number(secs);
    return Number.isFinite(s) && s > 0 ? new Date(Date.now() + s * 1000).toISOString() : null;
  };
  return {
    access_token: t.access_token,
    refresh_token: typeof t.refresh_token === "string" && t.refresh_token ? t.refresh_token : null,
    expires_at: at(t.expire_time, t.expires_in),
    refresh_expires_at: at(t.refresh_token_valid_time, t.refresh_expires_in),
    account: ([t.user_nick, t.account, t.seller_id, t.user_id].find((x) => typeof x === "string" && x) as string | undefined) ?? null,
  };
}

export const createToken = async (code: string) => tokens(await call({ path: "/auth/token/create" }, { code }));
export const refreshToken = async (refresh_token: string) => tokens(await call({ path: "/auth/token/refresh" }, { refresh_token }));

// ---- Links -----------------------------------------------------------------

export function productIdFrom(url: string) {
  const m = url.match(/\/item\/(?:[^/?#]*\/)?(\d{8,})\.html/i)
    ?? url.match(/\/i\/(\d{8,})\.html/i)
    ?? url.match(/[?&](?:productId|itemId|item_id|product_id)=(\d{8,})/i);
  return m?.[1] ?? null;
}

// Short links (a.aliexpress.com/_xxxx, s.click.aliexpress.com) redirect to the full product page.
export async function resolveProductId(link: string) {
  let url = link.trim();
  if (!/^https?:\/\//i.test(url)) url = "https://" + url;
  for (let hop = 0; hop < 6; hop++) {
    const id = productIdFrom(url);
    if (id) return id;
    let host: string;
    try { host = new URL(url).hostname; } catch { return null; }
    if (!/(^|\.)aliexpress\.[a-z]{2,3}$/i.test(host)) return null;
    const res = await fetch(url, { redirect: "manual", headers: { "user-agent": "Mozilla/5.0" }, cache: "no-store" }).catch(() => null);
    const next = res?.headers.get("location");
    if (!next) return null;
    url = new URL(next, url).toString();
  }
  return null;
}

export const isAliExpress = (url: string | null | undefined) => !!url && /(^|[/.])aliexpress\.[a-z]+/i.test(url);

// ---- Product ---------------------------------------------------------------

// AliExpress sometimes wraps lists one level deep, e.g. { ae_item_property: [...] }.
function list(x: unknown): Record<string, unknown>[] {
  if (Array.isArray(x)) return x;
  if (x && typeof x === "object") {
    const inner = Object.values(x).find(Array.isArray);
    if (inner) return inner as Record<string, unknown>[];
  }
  return [];
}
const str = (x: unknown) => (x === null || x === undefined ? "" : String(x).trim());
const num = (x: unknown) => { const n = Number(x); return str(x) !== "" && Number.isFinite(n) ? n : null; };

// AliExpress uses "UK" rather than "GB" for the United Kingdom.
export function countryCode(country: string | null) {
  const c = (country ?? "").trim().toLowerCase();
  if (!c) return "UK";
  const map: Record<string, string> = {
    uk: "UK", gb: "UK", "united kingdom": "UK", "great britain": "UK", england: "UK", scotland: "UK", wales: "UK", "northern ireland": "UK", britain: "UK",
    ireland: "IE", "republic of ireland": "IE", usa: "US", us: "US", "united states": "US", america: "US", canada: "CA",
    australia: "AU", "new zealand": "NZ", germany: "DE", france: "FR", spain: "ES", italy: "IT", netherlands: "NL",
  };
  return map[c] ?? (/^[a-z]{2}$/.test(c) ? c.toUpperCase() : "UK");
}

export const currencyFor = (code: string) =>
  ({ UK: "GBP", IE: "EUR", DE: "EUR", FR: "EUR", ES: "EUR", IT: "EUR", NL: "EUR", US: "USD", CA: "CAD", AU: "AUD", NZ: "NZD" })[code] ?? "GBP";

export async function getProduct(session: string, product_id: string, ship_to_country: string) {
  const target_currency = currencyFor(ship_to_country);
  const ask = (country?: string) => call({ method: "aliexpress.ds.product.get" }, { session, product_id, ship_to_country: country, target_currency, target_language: "EN" });
  let data;
  try {
    data = await ask(ship_to_country);
  } catch (e) {
    // If AliExpress rejects the country, try once without it rather than fail.
    if (e instanceof AliExpressError && /country|param/i.test(`${e.code} ${e.message}`)) data = await ask();
    else throw e;
  }
  const wrap = data.aliexpress_ds_product_get_response ?? data;
  const r = wrap.result ?? wrap;
  if (!r?.ae_item_base_info_dto) {
    const msg = str(wrap.rsp_msg);
    throw new AliExpressError(msg ? `AliExpress couldn’t find that product: ${msg}` : "AliExpress couldn’t find that product. Check the link is a live product page.");
  }
  return shape(r, product_id, ship_to_country, target_currency);
}

function textFromHtml(html: string) {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function shape(r: Record<string, any>, product_id: string, country: string, currency: string) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const base = r.ae_item_base_info_dto ?? {};
  const images = str(r.ae_multimedia_info_dto?.image_urls).split(/[;,]/).map((s) => s.trim()).filter((s) => /^https?:\/\//.test(s));

  const optionValues = new Map<string, string[]>();
  const variants: SupplierProduct["variants"] = list(r.ae_item_sku_info_dtos).map((s) => {
    const props = list(s.ae_sku_property_dtos ?? s.aeop_s_k_u_propertys);
    const options = props.map((p) => ({
      name: str(p.sku_property_name) || "Option",
      value: str(p.property_value_definition_name) || str(p.sku_property_value),
    })).filter((o) => o.value);
    for (const o of options) {
      const vals = optionValues.get(o.name) ?? [];
      if (!vals.includes(o.value)) vals.push(o.value);
      optionValues.set(o.name, vals);
    }
    const image = props.map((p) => str(p.sku_image)).find(Boolean) || null;
    const price = num(s.offer_sale_price) ?? num(s.sku_price);
    const stock = num(s.sku_available_stock ?? s.s_k_u_available_stock ?? s.ipm_sku_stock);
    return { sku_id: str(s.sku_id ?? s.id), options, image, price, stock };
  });

  const product: SupplierProduct = {
    source: "aliexpress",
    product_id,
    title: str(base.subject),
    currency: str(variants.length ? list(r.ae_item_sku_info_dtos)[0]?.currency_code : "") || str(base.currency_code) || currency,
    images,
    options: [...optionValues].map(([name, values]) => ({ name, values })),
    variants,
    weight_kg: num(r.package_info_dto?.gross_weight),
    fetched_at: new Date().toISOString(),
  };

  const specs = list(r.ae_item_properties)
    .map((p) => [str(p.attr_name), [str(p.attr_value), str(p.attr_value_unit)].filter(Boolean).join(" ")])
    .filter(([k, v]) => k && v && !/^brand name$/i.test(k));
  const description = textFromHtml(str(base.detail) || str(base.mobile_detail)).slice(0, 4000);
  const pkg = r.package_info_dto ?? {};
  const dims = [pkg.package_length, pkg.package_width, pkg.package_height].map(num);
  const deliveryDays = num(r.logistics_info_dto?.delivery_time);
  const inStock = variants.filter((v) => v.stock === null || v.stock > 0);
  const prices = inStock.map((v) => v.price).filter((p): p is number => p !== null);

  const lines = [
    "From AliExpress (via the API, check before using):",
    `Title: ${product.title} (seller's wording)`,
    ...(product.options.length ? ["Options:", ...product.options.map((o) => `- ${o.name}: ${o.values.join(", ")}`)] : []),
    ...(specs.length ? ["Specifications (seller's listing):", ...specs.map(([k, v]) => `- ${k}: ${v}`)] : []),
    ...(product.weight_kg ? [`Package weight: ${product.weight_kg} kg`] : []),
    ...(dims.every((d) => d) ? [`Package size: ${dims.join(" × ")} cm`] : []),
    ...(deliveryDays ? [`AliExpress quotes about ${deliveryDays} days delivery to ${country} (seller's estimate, not a promise)`] : []),
    ...(variants.length && !inStock.length ? ["Every variant shows as out of stock."] : []),
    ...(description ? ["Listing description (seller's claims, unproven):", description] : []),
  ];

  const costs = { min: prices.length ? Math.min(...prices) : null, max: prices.length ? Math.max(...prices) : null };
  return { product, facts: lines.join("\n"), costs };
}
