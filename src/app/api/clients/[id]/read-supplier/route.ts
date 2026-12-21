import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@/lib/supabase/server";
import { GenerationError } from "@/lib/ai/generate";
import { readSupplier } from "@/lib/ai/supplier";

export const maxDuration = 300;

const fail = (status: number, error: string) => Response.json({ error }, { status });

// Reads the client's supplier link and returns the facts, for Logan to check before writing content.
// Nothing is saved here: the facts go into the "What the supplier confirms" box.
export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return fail(401, "You’re signed out. Sign in again and retry.");
  if (!process.env.ANTHROPIC_API_KEY) return fail(500, "The Anthropic API key isn’t set up yet. Add ANTHROPIC_API_KEY in Vercel’s settings.");

  const { data: client } = await supabase
    .from("clients").select("product, supplier_url").eq("id", id).is("deleted_at", null).maybeSingle();
  if (!client) return fail(404, "That client doesn’t exist any more.");
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(client.supplier_url ?? "") ? client.supplier_url! : "https://" + (client.supplier_url ?? ""));
    if (!url.hostname.includes(".")) throw new Error();
  } catch {
    return fail(400, "Add the supplier link on the dashboard first.");
  }

  try {
    return Response.json(await readSupplier(url.toString(), client.product));
  } catch (e) {
    if (e instanceof GenerationError) return fail(502, e.message);
    if (e instanceof Anthropic.AuthenticationError) return fail(502, "Anthropic didn’t accept the API key. Check ANTHROPIC_API_KEY in Vercel.");
    if (e instanceof Anthropic.RateLimitError) return fail(429, "Anthropic is busy or your credit limit was reached. Wait a minute and try again.");
    if (e instanceof Anthropic.BadRequestError) { console.error(e); return fail(502, `Anthropic couldn’t handle the request: ${e.message}`); }
    console.error(e);
    return fail(500, "Something went wrong while reading the link. Try again, or paste the listing text instead.");
  }
}
