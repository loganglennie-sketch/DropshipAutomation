import { createClient } from "@/lib/supabase/server";
import { aliConfigured } from "@/lib/aliexpress/api";
import { connectionStatus } from "@/lib/aliexpress/connection";
import { hasEncryptionKey } from "@/lib/crypto";

// Tells the page whether AliExpress is set up and connected. Never returns the token.
export async function GET() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return Response.json({ error: "Signed out" }, { status: 401 });
  const configured = aliConfigured() && hasEncryptionKey();
  return Response.json({ configured, ...(configured ? await connectionStatus(supabase) : { connected: false }) });
}
