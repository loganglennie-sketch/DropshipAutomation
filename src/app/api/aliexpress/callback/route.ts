import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { AliExpressError, createToken } from "@/lib/aliexpress/api";
import { saveTokens } from "@/lib/aliexpress/connection";

// AliExpress sends Logan back here with a one-time code, which is swapped for an access token and saved encrypted.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const jar = await cookies();
  let saved: { state?: string; back?: string } = {};
  try { saved = JSON.parse(jar.get("ae_oauth")?.value ?? "{}"); } catch {}
  jar.delete({ name: "ae_oauth", path: "/api/aliexpress" });
  const back = saved.back?.startsWith("/") ? saved.back : "/";
  const done = (result: string, message?: string) => {
    const r = new URL(back, request.url);
    r.searchParams.set("aliexpress", result);
    if (message) r.searchParams.set("message", message);
    return Response.redirect(r);
  };

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return Response.redirect(new URL("/login", request.url));
  const code = url.searchParams.get("code");
  if (!code) return done("failed", "AliExpress didn’t allow the connection. Try again and press Authorize.");
  if (!saved.state || saved.state !== url.searchParams.get("state")) return done("failed", "The sign-in took too long or came from somewhere else. Press Connect AliExpress again.");

  try {
    await saveTokens(supabase, await createToken(code));
    return done("connected");
  } catch (e) {
    console.error(e);
    return done("failed", e instanceof AliExpressError ? e.message : "Something went wrong connecting AliExpress. Try again.");
  }
}
