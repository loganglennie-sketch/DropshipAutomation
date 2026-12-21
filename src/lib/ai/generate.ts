import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { EFFORT, MODEL, adsPrompt, pagesPrompt, productPrompt, system } from "./prompts";
import { AdsPart, PagesPart, ProductPart, type ContentInputs, type StoreContent } from "./schema";

// US dollars per million tokens, from Anthropic's price list. Used to show what each generation cost.
// A model not listed here shows tokens only.
const PRICES: Record<string, { input: number; output: number; cacheWrite: number; cacheRead: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  "claude-opus-5": { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 },
  "claude-opus-4-8": { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
};

type Usage = { input: number; output: number; cost: number | null };

export function costOf(msg: Anthropic.Beta.BetaMessage): Usage {
  const u = msg.usage;
  const parts =
    u.iterations && u.iterations.length
      ? u.iterations.map((it) => ({ ...it, model: ("model" in it && it.model) || msg.model }))
      : [{ ...u, model: msg.model }];
  let input = 0, output = 0, cost: number | null = 0;
  for (const p of parts) {
    const cw = p.cache_creation_input_tokens ?? 0, cr = p.cache_read_input_tokens ?? 0;
    input += p.input_tokens + cw + cr;
    output += p.output_tokens;
    const price = PRICES[String(p.model)];
    if (!price || cost == null) { cost = null; continue; }
    cost += (p.input_tokens * price.input + cw * price.cacheWrite + cr * price.cacheRead + p.output_tokens * price.output) / 1e6;
  }
  return { input, output, cost };
}

export class GenerationError extends Error {}

async function ask<S extends z.ZodType>(client: Anthropic, prompt: string, schema: S) {
  const msg = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    // If the main model declines, Anthropic retries on another model automatically.
    fallbacks: "default",
    output_config: { effort: EFFORT, format: betaZodOutputFormat(schema) },
    system: system(),
    messages: [{ role: "user", content: prompt }],
  });
  if (msg.stop_reason === "refusal") throw new GenerationError("The AI declined to write this. Try rewording the product notes.");
  if (msg.stop_reason === "max_tokens") throw new GenerationError("The AI's answer was too long and got cut off. Try again.");
  if (!msg.parsed_output) throw new GenerationError("The AI's answer couldn't be read. Try again.");
  return { data: msg.parsed_output as z.infer<S>, usage: costOf(msg), model: msg.model };
}

// Writes the product page, pricing, policy pages and ad copy. The three parts run at the same time.
export async function generateContent(inputs: ContentInputs) {
  const client = new Anthropic(); // reads ANTHROPIC_API_KEY
  const [p, g, a] = await Promise.all([
    ask(client, productPrompt(inputs), ProductPart),
    ask(client, pagesPrompt(inputs), PagesPart),
    ask(client, adsPrompt(inputs), AdsPart),
  ]);
  const content: StoreContent = {
    product: p.data.product,
    pricing: p.data.pricing,
    pages: g.data.pages,
    ads: a.data.ads,
    flags: [...p.data.flags, ...g.data.flags, ...a.data.flags],
  };
  const all = [p, g, a];
  const costs = all.map((x) => x.usage.cost);
  const models = [...new Set(all.map((x) => x.model))];
  return {
    content,
    model: models.join(", "),
    input_tokens: all.reduce((s, x) => s + x.usage.input, 0),
    output_tokens: all.reduce((s, x) => s + x.usage.output, 0),
    cost_usd: costs.includes(null) ? null : costs.reduce((s, c) => s! + c!, 0),
  };
}
