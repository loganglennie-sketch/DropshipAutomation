import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@/lib/supabase/server";
import { GenerationError, generateContent } from "@/lib/ai/generate";
import type { ContentInputs, SupplierProduct } from "@/lib/ai/schema";

// Writing everything takes about a minute. Allow up to five.
export const maxDuration = 300;

const fail = (status: number, error: string) => Response.json({ error }, { status });
const money = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

// The AliExpress product (photos, variants) is kept with the version for the Shopify push. Not sent to the AI.
function supplierProduct(p: unknown): SupplierProduct | null {
  if (!p || typeof p !== "object") return null;
  const x = p as SupplierProduct;
  if (x.source !== "aliexpress" || !Array.isArray(x.images) || !Array.isArray(x.variants)) return null;
  return JSON.stringify(x).length < 300_000 ? x : null;
}

// Generates a new content version for one client and saves it.
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return fail(401, "You’re signed out. Sign in again and retry.");
  if (!process.env.ANTHROPIC_API_KEY) return fail(500, "The Anthropic API key isn’t set up yet. Add ANTHROPIC_API_KEY in Vercel’s settings.");

  const body = await request.json().catch(() => ({}));
  const supplier_cost = money(body.supplier_cost), delivery_cost = money(body.delivery_cost);
  if ([supplier_cost, delivery_cost].some((v) => v !== null && (!Number.isFinite(v) || v < 0)))
    return fail(400, "Costs must be numbers of zero or more.");

  const { data: client, error } = await supabase
    .from("clients")
    .select("name, store_name, product, supplier_url, country, build_notes")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) return fail(500, "Couldn’t read the client. Try again.");
  if (!client) return fail(404, "That client doesn’t exist any more.");
  if (!client.product?.trim()) return fail(400, "Add the product on the dashboard first, so the AI knows what it’s writing about.");

  const inputs: ContentInputs = {
    client_name: client.name,
    store_name: client.store_name,
    product: client.product,
    supplier_url: client.supplier_url,
    country: client.country,
    build_notes: client.build_notes,
    supplier_cost,
    delivery_cost,
    supplier_facts: typeof body.supplier_facts === "string" ? body.supplier_facts.slice(0, 20000) : null,
    supplier_product: supplierProduct(body.supplier_product),
  };

  let result;
  try {
    result = await generateContent(inputs);
  } catch (e) {
    if (e instanceof GenerationError) return fail(502, e.message);
    if (e instanceof Anthropic.AuthenticationError) return fail(502, "Anthropic didn’t accept the API key. Check ANTHROPIC_API_KEY in Vercel.");
    if (e instanceof Anthropic.RateLimitError) return fail(429, "Anthropic is busy or your credit limit was reached. Wait a minute, or check your credit in the Anthropic Console.");
    if (e instanceof Anthropic.BadRequestError && /credit/i.test(e.message)) return fail(402, "Your Anthropic credit has run out. Top up in the Anthropic Console under Billing.");
    if (e instanceof Anthropic.BadRequestError) { console.error(e); return fail(502, `Anthropic couldn’t handle the request: ${e.message}`); }
    if (e instanceof Anthropic.APIError) { console.error(e); return fail(502, `Anthropic returned an error (${e.status}). Try again in a minute.`); }
    console.error(e);
    return fail(500, "Something went wrong while writing the content. Try again.");
  }

  // Next version number for this client.
  const { data: last } = await supabase
    .from("content_versions")
    .select("version")
    .eq("client_id", id)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: saved, error: saveError } = await supabase
    .from("content_versions")
    .insert({
      client_id: id,
      version: (last?.version ?? 0) + 1,
      inputs,
      generated: result.content,
      content: result.content,
      model: result.model,
      input_tokens: result.input_tokens,
      output_tokens: result.output_tokens,
      cost_usd: result.cost_usd,
    })
    .select("id")
    .single();
  if (saveError) return fail(500, "The content was written but couldn’t be saved. Try again.");
  return Response.json({ id: saved.id });
}
