import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { aliConfigured, authorizeUrl } from "@/lib/aliexpress/api";
import { hasEncryptionKey } from "@/lib/crypto";

// Sends Logan to AliExpress to allow this app to read products. AliExpress then sends him back to /api/aliexpress/callback.
export async function GET(request: Request) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const url = new URL(request.url);
  const back = (url.searchParams.get("back") ?? "/").startsWith("/") ? url.searchParams.get("back") ?? "/" : "/";
  if (!data?.claims?.sub) return Response.redirect(new URL("/login", request.url));
  if (!aliConfigured() || !hasEncryptionKey()) {
    const r = new URL(back, request.url);
    r.searchParams.set("aliexpress", "not-set-up");
    return Response.redirect(r);
  }
  const state = randomBytes(16).toString("hex");
  (await cookies()).set("ae_oauth", JSON.stringify({ state, back }), { httpOnly: true, secure: url.protocol === "https:", sameSite: "lax", maxAge: 600, path: "/api/aliexpress" });
  return Response.redirect(authorizeUrl(new URL("/api/aliexpress/callback", request.url).toString(), state));
}
