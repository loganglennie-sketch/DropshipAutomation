import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decrypt, encrypt } from "@/lib/crypto";
import { graphql, refreshTokens, ShopifyError, type ShopTokens } from "./api";

// Loads and saves a client's store connection. Secrets stay encrypted in the database and on the server.

export type StoreRow = {
  id: string; client_id: string; shop_domain: string; app_client_id: string; app_secret_enc: string;
  access_token_enc: string | null; refresh_token_enc: string | null; expires_at: string | null; refresh_expires_at: string | null;
  scopes: string | null; shop_name: string | null; status: "waiting" | "connected" | "needs_reconnect"; connected_at: string | null;
};

export const tableMissing = (msg: string) => /relation|does not exist|schema cache/i.test(msg);

export async function storeForClient(supabase: SupabaseClient, clientId: string) {
  const { data, error } = await supabase.from("stores").select("*").eq("client_id", clientId).maybeSingle();
  if (error) throw new ShopifyError(tableMissing(error.message)
    ? "The database isn’t ready for Shopify yet. Run supabase/migrations/0004_stores.sql in Supabase’s SQL Editor."
    : "Couldn’t read the store connection. Try again.", "other");
  return data as StoreRow | null;
}

export async function saveTokens(supabase: SupabaseClient, storeId: string, t: ShopTokens, extra: Record<string, unknown> = {}) {
  const { error } = await supabase.from("stores").update({
    access_token_enc: encrypt(t.access_token),
    refresh_token_enc: t.refresh_token ? encrypt(t.refresh_token) : null,
    expires_at: t.expires_at,
    refresh_expires_at: t.refresh_expires_at,
    scopes: t.scope,
    ...extra,
  }).eq("id", storeId);
  if (error) throw new ShopifyError("Couldn’t save the store connection. Try again.", "other");
}

// A working access token for the store, renewed first if it runs out within 5 minutes.
export async function accessToken(supabase: SupabaseClient, store: StoreRow) {
  if (store.status !== "connected" || !store.access_token_enc) throw new ShopifyError("This store isn’t connected yet.", "reconnect");
  if (!store.expires_at || new Date(store.expires_at).getTime() > Date.now() + 5 * 60 * 1000) return decrypt(store.access_token_enc);
  if (!store.refresh_token_enc) throw new ShopifyError("The store connection has run out. Press “Connect” to sign in again.", "reconnect");
  try {
    const t = await refreshTokens(store.shop_domain, store.app_client_id, decrypt(store.app_secret_enc), decrypt(store.refresh_token_enc));
    await saveTokens(supabase, store.id, t);
    return t.access_token;
  } catch (e) {
    if (e instanceof ShopifyError && e.code === "reconnect") await supabase.from("stores").update({ status: "needs_reconnect" }).eq("id", store.id);
    throw e;
  }
}

export async function shopInfo(shop: string, token: string) {
  const d = await graphql<{ shop: { name: string; myshopifyDomain: string; currencyCode: string } }>(shop, token, "{ shop { name myshopifyDomain currencyCode } }");
  return d.shop;
}
