import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { MODEL, supplierReadPrompt } from "./prompts";
import { GenerationError, costOf } from "./generate";

// Reads a supplier listing (e.g. AliExpress) with Anthropic's web fetch tool and returns the facts as plain text.
export async function readSupplier(url: string, product: string | null) {
  const client = new Anthropic();
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: supplierReadPrompt(url, product) }];
  const tools: Anthropic.Beta.BetaToolUnion[] = [
    { type: "web_fetch_20260318", name: "web_fetch", max_uses: 3, max_content_tokens: 40000 },
  ];
  let container: string | undefined;
  let cost: number | null = 0;
  let msg: Anthropic.Beta.BetaMessage | null = null;
  let fetchFailed = false;

  // The tool runs on Anthropic's side; if it pauses, send the reply back so it carries on (at most 4 times).
  for (let i = 0; i < 5; i++) {
    msg = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 8000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      tools,
      messages,
      ...(container ? { container } : {}),
    });
    const c = costOf(msg).cost;
    cost = cost == null || c == null ? null : cost + c;
    if (msg.container?.id) container = msg.container.id;
    for (const b of msg.content)
      if (b.type === "web_fetch_tool_result" && b.content.type === "web_fetch_tool_result_error") fetchFailed = true;
    if (msg.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: msg.content });
  }

  if (!msg || msg.stop_reason === "pause_turn") throw new GenerationError("Reading the link took too long. Try again, or paste the listing text instead.");
  if (msg.stop_reason === "refusal") throw new GenerationError("The AI wouldn’t read that page. Paste the listing text instead.");
  const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
  if (!text || /^COULD NOT READ/i.test(text) || (fetchFailed && text.length < 80)) {
    const why = text.replace(/^COULD NOT READ[:.\s-]*/i, "").trim().replace(/\.+$/, "");
    throw new GenerationError(
      `The supplier page couldn’t be read${why ? `: ${why}` : ""}. AliExpress often blocks automatic reading. Paste the listing text into the box instead.`,
    );
  }
  return { facts: text, cost };
}
