import { z } from "zod";

// The shape of the AI's answers. Each part is asked for in its own request (they run at the same time),
// then merged into one StoreContent, which is what's saved in content_versions.content.

const Flag = z.object({
  where: z.string().describe("Which field the claim is in, e.g. 'Product description' or 'Returns page'"),
  claim: z.string().describe("The exact words that need checking"),
  why: z.string().describe("What to check, and with whom (supplier, client, solicitor)"),
});

export const ProductPart = z.object({
  product: z.object({
    title: z.string(),
    description: z.string().describe("2–4 short paragraphs, plain text, separated by blank lines"),
    benefits: z.array(z.string()).describe("4–6 short bullet benefits"),
    faq: z.array(z.object({ question: z.string(), answer: z.string() })).describe("5–7 questions"),
    seo_title: z.string().describe("Under 60 characters"),
    meta_description: z.string().describe("Under 155 characters"),
  }),
  pricing: z.object({
    price: z.number().describe("Suggested selling price in GBP"),
    compare_at_price: z.number().nullable().describe("Only if there is a genuine basis; otherwise null"),
    reasoning: z.string().describe("2–3 sentences on why this price"),
  }),
  flags: z.array(Flag),
});

const Page = z.object({ title: z.string(), body: z.string().describe("Plain text with blank lines between paragraphs and '## ' headings") });

export const PagesPart = z.object({
  pages: z.object({ shipping: Page, returns: Page, privacy: Page, terms: Page }),
  flags: z.array(Flag),
});

export const AdsPart = z.object({
  ads: z.object({
    hooks: z.array(z.string()).describe("Exactly 3"),
    primary_texts: z.array(z.string()).describe("Exactly 3"),
    headlines: z.array(z.string()).describe("Exactly 3, under 40 characters"),
    video_scripts: z.array(z.object({ title: z.string(), script: z.string() })).describe("Exactly 2, 15–30 seconds each"),
  }),
  flags: z.array(Flag),
});

export type FlagT = z.infer<typeof Flag>;
export type PageT = z.infer<typeof Page>;
export type StoreContent = {
  product: z.infer<typeof ProductPart>["product"];
  pricing: z.infer<typeof ProductPart>["pricing"];
  pages: z.infer<typeof PagesPart>["pages"];
  ads: z.infer<typeof AdsPart>["ads"];
  flags: FlagT[];
};

// What Logan gives the AI, saved with each version.
export type ContentInputs = {
  client_name: string;
  store_name: string | null;
  product: string | null;
  supplier_url: string | null;
  country: string | null;
  build_notes: string | null;
  supplier_cost: number | null;
  delivery_cost: number | null;
  supplier_facts: string | null;
  supplier_product?: SupplierProduct | null;
};

// The supplier's product as read from the AliExpress API: kept with each version for the Shopify push.
export type SupplierProduct = {
  source: "aliexpress";
  product_id: string;
  title: string;
  currency: string;
  images: string[];
  options: { name: string; values: string[] }[];
  variants: {
    sku_id: string;
    options: { name: string; value: string }[];
    image: string | null;
    price: number | null;
    stock: number | null;
  }[];
  weight_kg: number | null;
  fetched_at: string;
};
