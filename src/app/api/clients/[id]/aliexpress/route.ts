import { createClient } from "@/lib/supabase/server";
import { AliExpressError, countryCode, getProduct, isAliExpress, resolveProductId } from "@/lib/aliexpress/api";
import { accessToken } from "@/lib/aliexpress/connection";

const fail = (status: number, error: string, code?: string) => Response.json({ error, code }, { status });

// Reads the client's AliExpress product through the API: facts for the AI, the cheapest variant price,
// and the photos and variants (kept with the next version for the Shopify push). Nothing is saved here.
export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return fail(401, "You’re signed out. Sign in again and retry.");

  const { data: client } = await supabase
    .from("clients").select("supplier_url, country").eq("id", id).is("deleted_at", null).maybeSingle();
  if (!client) return fail(404, "That client doesn’t exist any more.");
  if (!isAliExpress(client.supplier_url)) return fail(400, "The supplier link on the dashboard isn’t an AliExpress link.");

  try {
    const productId = await resolveProductId(client.supplier_url!);
    if (!productId) return fail(400, "Couldn’t find the product number in that link. Open the product on AliExpress and copy the full link from the address bar (it has /item/ and a long number).");
    const token = await accessToken(supabase);
    return Response.json(await getProduct(token, productId, countryCode(client.country)));
  } catch (e) {
    if (e instanceof AliExpressError) return fail(e.code === "NotConnected" ? 409 : 502, e.message, e.code);
    console.error(e);
    return fail(500, "Something went wrong reading the AliExpress product. Try again.");
  }
}
