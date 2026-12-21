import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { decrypt } from "@/lib/crypto";
import { authorizeUrl, validShop, verifyHmac } from "@/lib/shopify/api";
import type { StoreRow } from "@/lib/shopify/stores";

// The "App URL" for every client app. Shopify sends the browser here after "Install" (with ?shop=…&hmac=…),
// and the "Connect" button sends Logan here too (with ?client=…). From here we go to Shopify to approve access.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const page = (msg: string, status = 400) =>
    new Response(`<!doctype html><meta name=viewport content="width=device-width"><body style="font:16px system-ui;padding:24px;max-width:560px"><h1>Store connection</h1><p>${msg}</p><p><a href="/">Back to the dashboard</a></p>`, { status, headers: { "content-type": "text/html; charset=utf-8" } });

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return Response.redirect(new URL("/login?next=" + encodeURIComponent(url.pathname + url.search), request.url));

  const shop = url.searchParams.get("shop");
  const clientParam = url.searchParams.get("client");
  let store: StoreRow | null = null;
  if (shop) {
    if (!validShop(shop)) return page("That store address isn’t a valid Shopify address.");
    const { data: s } = await supabase.from("stores").select("*").eq("shop_domain", shop).maybeSingle();
    store = s as StoreRow | null;
    if (!store) return page(`No client in the dashboard has the store <b>${shop}</b> saved yet. Open the client’s content page, fill in “Shopify store” and save, then open the install link again.`, 404);
    if (url.searchParams.has("hmac") && !verifyHmac(url.searchParams, decrypt(store.app_secret_enc)))
      return page("Shopify’s signature didn’t match. Check the Client secret saved for this client is the one from this app’s Settings page.", 401);
  } else if (clientParam) {
    const { data: s } = await supabase.from("stores").select("*").eq("client_id", clientParam).maybeSingle();
    store = s as StoreRow | null;
    if (!store) return page("Save the store details for this client first.", 404);
  } else {
    return page("This address is used by Shopify when you install a client’s app. Open the install link from the Dev Dashboard instead.");
  }

  const state = randomBytes(16).toString("hex");
  (await cookies()).set("shopify_oauth", JSON.stringify({ state, store: store.id }), { httpOnly: true, secure: url.protocol === "https:", sameSite: "lax", maxAge: 600, path: "/api/shopify" });
  return Response.redirect(authorizeUrl(store.shop_domain, store.app_client_id, new URL("/api/shopify/callback", request.url).toString(), state));
}
