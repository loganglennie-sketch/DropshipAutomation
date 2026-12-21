import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decrypt, encrypt } from "@/lib/crypto";
import { AliExpressError, refreshToken, type Tokens } from "./api";

// Saves and loads the AliExpress sign-in for the logged-in owner (encrypted, never sent to the browser).

export async function saveTokens(supabase: SupabaseClient, t: Tokens) {
  const { error } = await supabase.from("aliexpress_connections").upsert({
    owner_id: (await supabase.auth.getClaims()).data?.claims?.sub,
    account: t.account,
    access_token_enc: encrypt(t.access_token),
    refresh_token_enc: t.refresh_token ? encrypt(t.refresh_token) : null,
    expires_at: t.expires_at,
    refresh_expires_at: t.refresh_expires_at,
    connected_at: new Date().toISOString(),
  });
  if (error) throw new AliExpressError(/relation|does not exist|schema cache/i.test(error.message)
    ? "The database isn’t ready for AliExpress yet. Run supabase/migrations/0003_aliexpress_connection.sql in Supabase’s SQL Editor."
    : "Couldn’t save the AliExpress connection. Try again.");
}

export async function connectionStatus(supabase: SupabaseClient) {
  const { data, error } = await supabase.from("aliexpress_connections").select("account, expires_at, refresh_expires_at, connected_at").maybeSingle();
  if (error) return { connected: false, tableMissing: /relation|does not exist|schema cache/i.test(error.message) };
  if (!data) return { connected: false };
  const now = Date.now();
  const usable = (d: string | null) => !d || new Date(d).getTime() > now;
  return { connected: usable(data.expires_at) || (!!data.refresh_expires_at && usable(data.refresh_expires_at)), account: data.account, connected_at: data.connected_at };
}

// Returns a working access token, renewing it first if it runs out within 10 minutes.
export async function accessToken(supabase: SupabaseClient) {
  const { data } = await supabase.from("aliexpress_connections").select("*").maybeSingle();
  if (!data) throw new AliExpressError("AliExpress isn’t connected yet. Press “Connect AliExpress” first.", "NotConnected");
  const soon = Date.now() + 10 * 60 * 1000;
  if (!data.expires_at || new Date(data.expires_at).getTime() > soon) return decrypt(data.access_token_enc);
  if (!data.refresh_token_enc || (data.refresh_expires_at && new Date(data.refresh_expires_at).getTime() < Date.now()))
    throw new AliExpressError("The AliExpress connection has expired. Press “Connect AliExpress” to sign in again.", "NotConnected");
  const fresh = await refreshToken(decrypt(data.refresh_token_enc));
  await saveTokens(supabase, { ...fresh, account: fresh.account ?? data.account, refresh_token: fresh.refresh_token ?? decrypt(data.refresh_token_enc) });
  return fresh.access_token;
}
