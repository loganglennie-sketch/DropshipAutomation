// Every checklist and the "built / jobs due" rules, copied from the reference dashboard.
// Change the wording here and it changes everywhere. Don't change a key (b1, s2 …):
// ticked items are saved under their key.

export type Deal = "undecided" | "handover" | "managed";
export type AdsBy = "in_monthly_fee" | "extra_fee" | "client" | null;
export type Item = readonly [key: string, label: string];
export type Group = readonly [title: string, items: readonly Item[]];

export const BUILD: readonly Group[] = [
  ["Brief", [
    ["b1", "Product, country and budget agreed"],
    ["b2", "Scope, revisions and price in writing"],
    ["b3", "Build fee paid"],
  ]],
  ["Store", [
    ["s1", "Supplier checked: price, delivery time, returns"],
    ["s2", "Store designed"],
    ["s3", "Product page, price and photos added"],
    ["s4", "Delivery, returns and privacy pages added"],
    ["s5", "Supplier app connected"],
    ["s6", "Client approved the store"],
  ]],
  ["Ads", [
    ["a1", "Client set up their own Page and ad account"],
    ["a2", "I have partner access to the ad account"],
    ["a3", "Purchase tracking tested"],
    ["a4", "Ad images, videos and copy made"],
    ["a5", "Client approved the ads and budget"],
  ]],
];

export const END: Record<Deal, Group> = {
  undecided: ["Launch", [["u1", "Agree whether to hand over or manage"]]],
  handover: ["Hand over", [
    ["h1", "Store transferred and client chose a plan"],
    ["h2", "Client set up payments, ID checks and domain"],
    ["h3", "Test order placed and refunded"],
    ["h4", "Walkthrough given: orders, refunds, ads"],
    ["h5", "My access removed, or agreed in writing"],
  ]],
  managed: ["Go live", [
    ["m1", "Client owns the store and I have access"],
    ["m2", "Client’s cards pay for Shopify, apps and ads"],
    ["m3", "Client set up payments, ID checks and domain"],
    ["m4", "Test order placed and refunded"],
    ["m5", "Monthly agreement signed: jobs covered, limits, notice period"],
    ["m9", "Client shown how to fulfil orders and refund"],
    ["m6", "Client agreed in writing that they handle orders, customers and refunds"],
    ["m7", "Ad spend limit agreed in writing"],
    ["m8", "First monthly payment set up"],
  ]],
};

export const WEEK: readonly Item[] = [
  ["c1", "Store and checkout tested on a phone"],
  ["c2", "Prices, stock and product page correct"],
  ["c3", "Apps and tracking working"],
  ["c4", "Client’s change requests done"],
];
export const MON: readonly Item[] = [
  ["n1", "Monthly fee received"],
  ["n2", "Report sent to client"],
  ["n3", "One store improvement made"],
  ["n4", "App and theme updates checked"],
];
export const ADS: readonly Item[] = [["w3", "Ads checked: cost, results, tired creative"]];

export const ADS_BY_OPTIONS: { value: Exclude<AdsBy, null>; label: string }[] = [
  { value: "in_monthly_fee", label: "In my monthly fee" },
  { value: "extra_fee", label: "Extra fee" },
  { value: "client", label: "Client runs them" },
];

// ---------------------------------------------------------------------------
// Dates, in UK time. Weekly jobs are keyed by that week's Monday.
// ---------------------------------------------------------------------------
function londonParts(d: Date) {
  const p = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short",
  }).formatToParts(d);
  const get = (t: string) => p.find((x) => x.type === t)!.value;
  return { y: +get("year"), m: +get("month"), d: +get("day"), wd: get("weekday") };
}
const pad = (n: number) => String(n).padStart(2, "0");

export function monthKey(now = new Date()) {
  const { y, m } = londonParts(now);
  return `${y}-${pad(m)}`;
}
export function weekKey(now = new Date()) {
  const { y, m, d, wd } = londonParts(now);
  const back = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(wd);
  const monday = new Date(Date.UTC(y, m - 1, d - back));
  return `${monday.getUTCFullYear()}-${pad(monday.getUTCMonth() + 1)}-${pad(monday.getUTCDate())}`;
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------
export type Checks = Record<string, boolean>;
export type ClientLike = { deal: Deal; ads_by: AdsBy; checks: Checks };

export const runsAds = (c: ClientLike) => c.ads_by === "in_monthly_fee" || c.ads_by === "extra_fee";
export const weekly = (c: ClientLike): readonly Item[] => (runsAds(c) ? [...WEEK, ...ADS] : WEEK);
export const groups = (c: ClientLike): Group[] => [...BUILD, END[c.deal] ?? END.undecided];
export const left = (c: ClientLike, items: readonly Item[], prefix = "") =>
  items.filter((x) => !c.checks[prefix + x[0]]);
export const built = (c: ClientLike) =>
  c.deal !== "undecided" && groups(c).every((g) => left(c, g[1]).length === 0);
export const due = (c: ClientLike, now = new Date()) => [
  ...left(c, weekly(c), weekKey(now) + "_"),
  ...left(c, MON, monthKey(now) + "_"),
];
