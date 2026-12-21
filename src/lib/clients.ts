import { ADS_BY_OPTIONS, type AdsBy, type Checks, type Deal } from "./checklists";

export type Result = {
  sales: number | null;
  ad_spend: number | null;
  orders: number | null;
  sales_source: "manual" | "shopify";
  sales_synced_at: string | null;
};

export type ClientRow = {
  id: string;
  name: string;
  store_name: string | null;
  store_url: string | null;
  country: string | null;
  product: string | null;
  supplier_url: string | null;
  build_notes: string | null;
  deal: Deal;
  build_fee: number | null;
  monthly_fee: number | null;
  daily_ad_budget: number | null;
  ads_by: AdsBy;
  pay_day: number | null;
  created_at: string;
};

export type Client = ClientRow & { checks: Checks; results: Record<string, Result> };

export type FieldKey = Exclude<keyof ClientRow, "id" | "deal" | "created_at">;
export type Field = { key: FieldKey; label: string; wide?: boolean; kind: "text" | "number" | "area" | "select" };

// The client form, in the same order as the reference dashboard.
export const FIELDS: Field[] = [
  { key: "name", label: "Client name", kind: "text" },
  { key: "store_name", label: "Store name", kind: "text" },
  { key: "store_url", label: "Store link", kind: "text" },
  { key: "country", label: "Selling to", kind: "text" },
  { key: "product", label: "Product", kind: "text", wide: true },
  { key: "supplier_url", label: "Supplier link", kind: "text", wide: true },
  { key: "build_notes", label: "Instructions for the build", kind: "area", wide: true },
  { key: "build_fee", label: "Build fee (£)", kind: "number" },
  { key: "monthly_fee", label: "Monthly fee (£)", kind: "number" },
  { key: "daily_ad_budget", label: "Daily ad budget (£)", kind: "number" },
  { key: "ads_by", label: "Ads after launch", kind: "select" },
  { key: "pay_day", label: "Monthly payment day (1–28)", kind: "number" },
];

// £1,500 for whole pounds, £1,499.50 when there are pence.
export const gbp = (n: number | null | undefined) => {
  const v = Number(n) || 0;
  const dp = Number.isInteger(Math.round(v * 100) / 100) ? 0 : 2;
  return "£" + v.toLocaleString("en-GB", { minimumFractionDigits: dp, maximumFractionDigits: 2 });
};

export const adsByLabel = (v: AdsBy) => ADS_BY_OPTIONS.find((o) => o.value === v)?.label ?? "";

// Turns "mystore.com" into "https://mystore.com" so links open.
export const href = (s: string | null) => {
  const t = (s ?? "").trim();
  if (!t) return null;
  return /^https?:\/\//i.test(t) ? t : "https://" + t;
};

// The text the "Copy build brief" button puts on the clipboard.
export function buildBrief(c: Client) {
  const skip: FieldKey[] = ["build_fee", "monthly_fee", "pay_day"];
  const lines = FIELDS.filter((f) => !skip.includes(f.key)).map((f) => {
    const v = f.key === "ads_by" ? adsByLabel(c.ads_by) : c[f.key];
    return `${f.label}: ${v ?? ""}`;
  });
  const after =
    ({
      handover: "hand over to the client",
      managed: "I maintain the store for a monthly fee; the client fulfils orders and handles customers",
    } as Record<string, string>)[c.deal] ?? "not decided";
  return [
    "Build a Shopify dropshipping store for this client.",
    "",
    ...lines,
    "After launch: " + after,
    "",
    "Make: store design, product page, pricing, policy pages, ad images, ad copy and a draft campaign. Show me the store before anything goes live.",
  ].join("\n");
}
