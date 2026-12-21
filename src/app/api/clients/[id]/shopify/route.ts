import { createClient } from "@/lib/supabase/server";
import { encrypt, hasEncryptionKey } from "@/lib/crypto";
import { normaliseShop, ShopifyError } from "@/lib/shopify/api";
import { accessToken, shopInfo, storeForClient, tableMissing } from "@/lib/shopify/stores";

const fail = (status: number, error: string) => Response.json({ error }, { status });

async function signedIn() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return data?.claims?.sub ? supabase : null;
}

// The store connection for one client, without any secrets.
export async function GET(_r: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const supabase = await signedIn();
  if (!supabase) return fail(401, "You’re signed out.");
  if (!hasEncryptionKey()) return Response.json({ ready: false, reason: "TOKEN_ENCRYPTION_KEY isn’t set in Vercel." });
  try {
    const s = await storeForClient(supabase, id);
    return Response.json({
      ready: true,
      store: s && { shop_domain: s.shop_domain, app_client_id: s.app_client_id, status: s.status, shop_name: s.shop_name, scopes: s.scopes, connected_at: s.connected_at },
    });
  } catch (e) {
    return Response.json({ ready: false, reason: e instanceof ShopifyError ? e.message : "Couldn’t read the store connection." });
  }
}

// Saves the store address and the app's Client ID and secret (from the Dev Dashboard) for this client.
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const supabase = await signedIn();
  if (!supabase) return fail(401, "You’re signed out. Sign in again and retry.");
  if (!hasEncryptionKey()) return fail(500, "Add TOKEN_ENCRYPTION_KEY in Vercel’s settings first.");
  const body = await request.json().catch(() => ({}));
  const shop = normaliseShop(String(body.shop ?? ""));
  const clientIdApp = String(body.app_client_id ?? "").trim();
  const secret = String(body.app_secret ?? "").trim();
  if (!shop) return fail(400, "That doesn’t look like a store address. Use the one ending in .myshopify.com (Shopify admin → Settings → Domains).");
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(clientIdApp)) return fail(400, "That Client ID doesn’t look right. Copy it from the app’s Settings page in the Dev Dashboard.");

  const existing = await storeForClient(supabase, id).catch(() => null);
  if (!secret && !existing) return fail(400, "Paste the app’s Client secret too.");
  if (secret && secret.length < 16) return fail(400, "That Client secret looks too short. Copy it again from the app’s Settings page.");

  const changed = !existing || existing.shop_domain !== shop || existing.app_client_id !== clientIdApp || !!secret;
  const row = {
    client_id: id,
    shop_domain: shop,
    app_client_id: clientIdApp,
    ...(secret ? { app_secret_enc: encrypt(secret) } : {}),
    // New details mean the old sign-in no longer applies.
    ...(changed ? { status: "waiting", access_token_enc: null, refresh_token_enc: null, expires_at: null, refresh_expires_at: null, shop_name: null, connected_at: null } : {}),
  };
  const { error } = existing
    ? await supabase.from("stores").update(row).eq("id", existing.id)
    : await supabase.from("stores").insert(row);
  if (error) {
    if (/duplicate|unique/i.test(error.message)) return fail(409, "That store is already connected to another client.");
    if (tableMissing(error.message)) return fail(500, "Run supabase/migrations/0004_stores.sql in Supabase’s SQL Editor first.");
    console.error(error);
    return fail(500, "Couldn’t save the store details. Try again.");
  }
  return Response.json({ ok: true, shop_domain: shop });
}

// "Check connection": asks Shopify for the store's name with the saved sign-in.
export async function PUT(_r: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const supabase = await signedIn();
  if (!supabase) return fail(401, "You’re signed out.");
  try {
    const store = await storeForClient(supabase, id);
    if (!store) return fail(404, "No store saved for this client yet.");
    const info = await shopInfo(store.shop_domain, await accessToken(supabase, store));
    await supabase.from("stores").update({ shop_name: info.name }).eq("id", store.id);
    return Response.json({ ok: true, shop_name: info.name, currency: info.currencyCode });
  } catch (e) {
    if (e instanceof ShopifyError) return fail(502, e.message);
    console.error(e);
    return fail(500, "Something went wrong checking the store. Try again.");
  }
}
