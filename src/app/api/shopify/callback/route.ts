import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { decrypt } from "@/lib/crypto";
import { exchangeCode, missingScopes, ShopifyError, validShop, verifyHmac } from "@/lib/shopify/api";
import { saveTokens, shopInfo, type StoreRow } from "@/lib/shopify/stores";

// Shopify sends the browser back here after the store approves access. We check it really came from Shopify,
// swap the one-time code for tokens (expiring, renewed by the app), save them encrypted and test the connection.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const jar = await cookies();
  let saved: { state?: string; store?: string } = {};
  try { saved = JSON.parse(jar.get("shopify_oauth")?.value ?? "{}"); } catch {}
  jar.delete({ name: "shopify_oauth", path: "/api/shopify" });

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return Response.redirect(new URL("/login", request.url));

  const { data: s } = saved.store ? await supabase.from("stores").select("*").eq("id", saved.store).maybeSingle() : { data: null };
  const store = s as StoreRow | null;
  const back = (result: string, message?: string) => {
    const r = new URL(store ? `/clients/${store.client_id}/content` : "/", request.url);
    r.searchParams.set("shopify", result);
    if (message) r.searchParams.set("message", message);
    return Response.redirect(r);
  };
  if (!store) return back("failed", "The connection took too long or started somewhere else. Press Connect again.");

  const shop = url.searchParams.get("shop");
  const code = url.searchParams.get("code");
  const secret = decrypt(store.app_secret_enc);
  if (!saved.state || saved.state !== url.searchParams.get("state")) return back("failed", "The connection took too long or started somewhere else. Press Connect again.");
  if (!validShop(shop) || shop !== store.shop_domain) return back("failed", `Shopify answered for a different store (${shop}). Check the store address saved for this client.`);
  if (!verifyHmac(url.searchParams, secret)) return back("failed", "Shopify’s signature didn’t match. Check the Client secret saved for this client.");
  if (!code) return back("failed", "The store didn’t approve access.");

  try {
    const tokens = await exchangeCode(shop, store.app_client_id, secret, code);
    const missing = missingScopes(tokens.scope);
    await saveTokens(supabase, store.id, tokens, { status: "connected", connected_at: new Date().toISOString() });
    try {
      const info = await shopInfo(shop, tokens.access_token);
      await supabase.from("stores").update({ shop_name: info.name }).eq("id", store.id);
    } catch (e) {
      // Signed in, but the first request failed (often the IP allowlist): say so, keep the sign-in.
      return back("partial", `Signed in, but a test request failed: ${e instanceof ShopifyError ? e.message : "unknown error"}`);
    }
    if (missing.length) return back("partial", `Connected, but these permissions are missing: ${missing.join(", ")}. Add them to the app version in the Dev Dashboard.`);
    return back("connected");
  } catch (e) {
    console.error(e);
    return back("failed", e instanceof ShopifyError ? e.message : "Something went wrong connecting the store. Try again.");
  }
}
