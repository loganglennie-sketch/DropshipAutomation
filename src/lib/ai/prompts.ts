// All the AI instructions live in this file. Change the wording here to change the tone.
// After editing, push to GitHub and the next generation uses the new wording.

import type { ContentInputs } from "./schema";

// Which Claude model writes the content.
export const MODEL = "claude-opus-5-5";

// How hard it thinks: "low", "medium" or "high". Higher is slower and costs a little more.
export const EFFORT = "medium" as const;

// ---------------------------------------------------------------------------
// Tone. Edit freely.
// ---------------------------------------------------------------------------
export const TONE = `
Write in clear, friendly British English (colour, favourite, £).
Short sentences. Talk to the customer as "you". Be specific about what the product does.
No hype words such as "revolutionary", "game-changing" or "must-have", and no rows of exclamation marks or emoji.
`.trim();

// ---------------------------------------------------------------------------
// Rules that keep the store honest. Only change these if you're sure.
// ---------------------------------------------------------------------------
export const RULES = `
You write content for a small online shop that sells one product, sent to customers by a dropshipping supplier.

Honesty rules. These matter more than sounding persuasive:
- Only state facts about the product that appear in the brief or in "What the supplier confirms". If something is not there, leave it out or write around it.
- Never invent reviews, testimonials, star ratings, customer counts, sales numbers, awards, certifications, test results, medical or health claims, or "as seen on" claims.
- Never promise a delivery time, a guarantee, a warranty or a returns window unless the supplier facts confirm it. Where a page needs one, write a clear placeholder in square brackets, e.g. [X–Y working days], and add a flag.
- Anything in the supplier facts marked "(seller's claim)" is unproven. Don't repeat it as fact; if it matters, flag it.
- The shop is run by a small business, not the manufacturer. Don't claim to have designed, made or tested the product.
- Anything you write that a person must check before it goes live goes in "flags": quote the exact words, say where they are, and say who should confirm them.

The output is saved straight into a database and checked by a person before it's used.
`.trim();

function brief(i: ContentInputs) {
  const lines = [
    `Shop name: ${i.store_name || "(not chosen yet)"}`,
    `Product: ${i.product || "(not given)"}`,
    `Supplier link: ${i.supplier_url || "(not given)"} (you cannot open this link; don't describe what's on it)`,
    `Selling to: ${i.country || "United Kingdom"}`,
    `Supplier cost per unit: ${i.supplier_cost != null ? "£" + i.supplier_cost : "(not given)"}`,
    `Delivery cost per order: ${i.delivery_cost != null ? "£" + i.delivery_cost : "(not given)"}`,
    "",
    "Notes from the store builder:",
    i.build_notes?.trim() || "(none)",
    "",
    "What the supplier confirms (the only source of product facts):",
    i.supplier_facts?.trim() || "(nothing yet, so keep product claims general and flag anything specific)",
  ];
  return lines.join("\n");
}

export function system() {
  return `${RULES}\n\nTone:\n${TONE}`;
}

export function productPrompt(i: ContentInputs) {
  return `${brief(i)}

Write the product page:
- A product title customers would search for (no shop name, no ALL CAPS).
- A description of 2–4 short paragraphs.
- 4–6 bullet benefits. Each is one line and says what it means for the customer.
- 5–7 FAQ questions a buyer would really ask, answered only from the facts above. Where the answer isn't known, say so briefly ("Please check the delivery page") and flag it.
- An SEO title under 60 characters and a meta description under 155 characters.

Suggest pricing in pounds:
- A selling price that leaves room for advertising after the supplier and delivery costs. Round to a normal shop price such as £24.99.
- compare_at_price: in the UK a "was" price must be a price the product was genuinely sold at. You don't know that, so set it to null unless the notes give a genuine basis, and if you do set one, flag it.
- 2–3 sentences of reasoning.`;
}

export function pagesPrompt(i: ContentInputs) {
  return `${brief(i)}

Write first drafts of four store pages for customers in ${i.country || "the United Kingdom"}: shipping, returns, privacy and terms.
- Each title is the page name customers expect, e.g. "Shipping policy".
- Follow consumer law for that country in general terms. For the UK that includes the 14-day right to cancel for online orders and the UK GDPR for privacy. Don't quote section numbers you are unsure of.
- Use square-bracket placeholders for anything you don't know: business name and address, contact email, delivery times, who pays return postage, the returns address.
- Start each body with this line on its own: "DRAFT – for the client to check before publishing. This is not legal advice."
- Keep each page readable: short paragraphs and '## ' headings.
- Flag every placeholder and every statement the client must confirm.`;
}

export function adsPrompt(i: ContentInputs) {
  return `${brief(i)}

Write ad copy for Facebook and Instagram:
- 3 hooks: the first line someone sees, under 12 words each.
- 3 primary texts: 2–4 short lines each, ending with a simple call to action.
- 3 headlines: under 40 characters each.
- 2 short video scripts of 15–30 seconds, written as numbered shots with what's on screen and any voice-over or caption.

Ad rules: no fake urgency (like "only 3 left" or countdowns), no before-and-after or health claims, and nothing that implies personal attributes of the viewer ("Are you overweight?"). Flag anything that needs the supplier to confirm it.`;
}

// ---------------------------------------------------------------------------
// Reading the supplier link (the "Read supplier link" button).
// ---------------------------------------------------------------------------
export function supplierReadPrompt(url: string, product: string | null) {
  return `Open this supplier listing with the web_fetch tool: ${url}
The product is meant to be: ${product || "(not given)"}

Write down the facts from the listing that a shop would need, as short plain-text lines under these headings (leave out a heading if the listing doesn't say):
Product name on the listing
Materials
Sizes and measurements
Colours and options
Weight
What's in the box
Shipping times shown
Returns or guarantee shown
Other details

Rules:
- Copy facts as the listing states them. Don't add, guess or improve anything.
- Put "(seller's claim)" after anything that would need proof before a shop could repeat it: certifications (CE, FDA, etc.), "waterproof", medical or health benefits, "grade" claims, safety claims, awards or sales numbers.
- Ignore reviews, ratings, sold counts and other customers' comments.
- If the page didn't load, is a login, captcha or error page, or is clearly a different product, reply with only the words: COULD NOT READ, followed by one short sentence saying why.`;
}
