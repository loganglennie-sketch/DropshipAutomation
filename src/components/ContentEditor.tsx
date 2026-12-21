"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { gbp } from "@/lib/clients";
import type { ContentInputs, StoreContent, SupplierProduct } from "@/lib/ai/schema";
import Toast, { type ToastState } from "./Toast";
import StorePanel from "./StorePanel";

let sbCache: SupabaseClient | null = null;
const sb = () => (sbCache ??= createClient());

type Version = {
  id: string;
  version: number;
  inputs: ContentInputs;
  generated: StoreContent;
  content: StoreContent;
  approved: boolean;
  model: string;
  input_tokens: number | null;
  output_tokens: number | null;
  cost_usd: number | null;
  created_at: string;
};
type ClientInfo = { name: string; product: string | null; country: string | null; supplier_url: string | null };
type Path = (string | number)[];

const PAGE_NAMES = { shipping: "Shipping", returns: "Returns", privacy: "Privacy", terms: "Terms" } as const;
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
const isAli = (url: string | null) => !!url && /(^|[/.])aliexpress\.[a-z]+/i.test(url);
type AliStatus = { configured: boolean; connected: boolean; account?: string | null; tableMissing?: boolean };
const usd = (n: number | null) => (n == null ? "cost not reported" : "$" + Number(n).toFixed(2));

// Sets a value deep inside the content, returning a new copy.
function setIn<T>(obj: T, path: Path, value: unknown): T {
  const copy = structuredClone(obj) as Record<string | number, unknown>;
  let cur = copy;
  for (const k of path.slice(0, -1)) cur = cur[k] as Record<string | number, unknown>;
  const last = path[path.length - 1];
  if (value === undefined && Array.isArray(cur)) cur.splice(last as number, 1);
  else cur[last] = value;
  return copy as T;
}

// Every text field as "where it is" → "what it says", for comparing two versions.
function flatten(c: StoreContent): [string, string][] {
  const out: [string, string][] = [
    ["Product title", c.product.title],
    ["Description", c.product.description],
    ...c.product.benefits.map((b, i): [string, string] => [`Benefit ${i + 1}`, b]),
    ...c.product.faq.flatMap((f, i): [string, string][] => [[`FAQ ${i + 1} question`, f.question], [`FAQ ${i + 1} answer`, f.answer]]),
    ["SEO title", c.product.seo_title],
    ["Meta description", c.product.meta_description],
    ["Price", gbp(c.pricing.price)],
    ["Compare-at price", c.pricing.compare_at_price == null ? "none" : gbp(c.pricing.compare_at_price)],
    ...Object.entries(PAGE_NAMES).flatMap(([k, n]): [string, string][] => {
      const p = c.pages[k as keyof typeof PAGE_NAMES];
      return [[`${n} page title`, p.title], [`${n} page`, p.body]];
    }),
    ...c.ads.hooks.map((t, i): [string, string] => [`Hook ${i + 1}`, t]),
    ...c.ads.primary_texts.map((t, i): [string, string] => [`Primary text ${i + 1}`, t]),
    ...c.ads.headlines.map((t, i): [string, string] => [`Headline ${i + 1}`, t]),
    ...c.ads.video_scripts.flatMap((v, i): [string, string][] => [[`Video ${i + 1} title`, v.title], [`Video ${i + 1} script`, v.script]]),
  ];
  return out;
}

export default function ContentEditor({ clientId }: { clientId: string }) {
  const [client, setClient] = useState<ClientInfo | null>(null);
  const [versions, setVersions] = useState<Version[]>([]);
  const [status, setStatus] = useState<"loading" | "ok" | "error" | "missing">("loading");
  const [selId, setSelId] = useState<string | null>(null);
  const [compareId, setCompareId] = useState("");
  const [toast, setToast] = useState<ToastState | null>(null);
  const hideToast = useCallback(() => setToast(null), []);
  const showToast = useCallback((text: string) => setToast({ text }), []);
  const [saveState, setSaveState] = useState<"" | "saving" | "saved" | "failed">("");

  // The "Generate" form.
  const [costs, setCosts] = useState({ supplier_cost: "", delivery_cost: "", supplier_facts: "" });
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [genError, setGenError] = useState("");
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState("");

  // ---- AliExpress API ------------------------------------------------------
  const [ali, setAli] = useState<AliStatus | null>(null);
  const [aliProduct, setAliProduct] = useState<SupplierProduct | null>(null);
  const autoFetched = useRef(false);

  async function fetchAli(auto = false) {
    if (!auto && costs.supplier_facts.trim() && !confirm("Replace what’s in the supplier box with the AliExpress product details?")) return;
    setReading(true);
    setReadError("");
    try {
      const res = await fetch(`/api/clients/${clientId}/aliexpress`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (res.status === 409) setAli((a) => (a ? { ...a, connected: false } : a));
      if (!res.ok) throw new Error(body.error || "Something went wrong. Try again.");
      const p = body.product as SupplierProduct;
      const min = body.costs?.min as number | null;
      const gbpCost = p.currency === "GBP" && min != null;
      setAliProduct(p);
      setCosts((f) => ({
        ...f,
        supplier_facts: body.facts,
        supplier_cost: !f.supplier_cost && gbpCost ? String(min) : f.supplier_cost,
      }));
      setToast({ text: `AliExpress product read: ${p.images.length} photos, ${p.variants.length} variants${gbpCost ? `, cheapest £${min!.toFixed(2)}` : ""}. Check the box.` });
    } catch (e) {
      setReadError(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "Lost connection. Check your connection and try again.");
    } finally {
      setReading(false);
    }
  }

  async function readLink() {
    if (costs.supplier_facts.trim() && !confirm("Replace what’s in the supplier box with what’s on the supplier page?")) return;
    setReading(true);
    setReadError("");
    try {
      const res = await fetch(`/api/clients/${clientId}/read-supplier`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Something went wrong. Try again.");
      setCosts((f) => ({ ...f, supplier_facts: "From the supplier listing (check before using):\n" + body.facts }));
      setToast({ text: `Supplier page read (${usd(body.cost)}). Check the box and fix anything wrong.` });
    } catch (e) {
      setReadError(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "Lost connection. Check your connection and try again.");
    } finally {
      setReading(false);
    }
  }

  const load = useCallback(async (select?: string) => {
    const [c, v] = await Promise.all([
      sb().from("clients").select("name, product, country, supplier_url").eq("id", clientId).is("deleted_at", null).maybeSingle(),
      sb().from("content_versions").select("*").eq("client_id", clientId).order("version", { ascending: false }),
    ]);
    if (c.error || v.error) return setStatus("error");
    if (!c.data) return setStatus("missing");
    const list = (v.data as Version[]).map((x) => ({ ...x, cost_usd: x.cost_usd == null ? null : Number(x.cost_usd) }));
    setClient(c.data);
    setVersions(list);
    setSelId(select ?? list.find((x) => x.approved)?.id ?? list[0]?.id ?? null);
    const latest = list[0]?.inputs;
    // Reuse the AliExpress product from the last version only if the supplier link hasn't changed since.
    if (latest?.supplier_product && latest.supplier_url === c.data.supplier_url) setAliProduct((p) => p ?? latest.supplier_product ?? null);
    if (latest)
      setCosts((f) => ({
        supplier_cost: f.supplier_cost || (latest.supplier_cost?.toString() ?? ""),
        delivery_cost: f.delivery_cost || (latest.delivery_cost?.toString() ?? ""),
        supplier_facts: f.supplier_facts || (latest.supplier_facts ?? ""),
      }));
    setStatus("ok");
  }, [clientId]);

  useEffect(() => { void Promise.resolve().then(() => load()); }, [load]);

  // AliExpress: show the result of connecting, then check whether it's connected.
  const aliLink = isAli(client?.supplier_url ?? null);
  useEffect(() => {
    if (!aliLink) return;
    const q = new URLSearchParams(window.location.search);
    const result = q.get("aliexpress");
    if (result) {
      const text = result === "connected" ? "AliExpress connected." : result === "not-set-up"
        ? "AliExpress isn’t set up yet: the app key, secret and encryption key need adding in Vercel."
        : q.get("message") || "Connecting AliExpress didn’t work. Try again.";
      void Promise.resolve().then(() => setToast({ text }));
      window.history.replaceState(null, "", window.location.pathname);
    }
    fetch("/api/aliexpress/status").then((r) => r.json()).then(setAli).catch(() => setAli(null));
  }, [aliLink]);

  // Once connected, fill the supplier box automatically the first time (the API is free; only writing costs money).
  useEffect(() => {
    if (status !== "ok" || !ali?.connected || autoFetched.current || costs.supplier_facts.trim() || aliProduct) return;
    autoFetched.current = true;
    void fetchAli(true);
  });

  // ---- Generating ---------------------------------------------------------
  useEffect(() => {
    if (!busy) return;
    const start = Date.now();
    const t = setInterval(() => setElapsed(Math.round((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(t);
  }, [busy]);

  async function generate() {
    setBusy(true);
    setElapsed(0);
    setGenError("");
    try {
      const res = await fetch(`/api/clients/${clientId}/generate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...costs, supplier_product: aliProduct }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Something went wrong. Try again.");
      await load(body.id);
      setToast({ text: "New version ready." });
    } catch (e) {
      setGenError(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "Lost connection while writing. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  // ---- Editing (saved 0.8 seconds after you stop typing) ------------------
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSave = useRef<(() => Promise<void>) | null>(null);
  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const run = pendingSave.current;
    pendingSave.current = null;
    return run?.();
  }, []);
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") void flush(); };
    document.addEventListener("visibilitychange", onHide);
    return () => { document.removeEventListener("visibilitychange", onHide); void flush(); };
  }, [flush]);

  const sel = versions.find((v) => v.id === selId) ?? null;

  const save = (id: string, content: StoreContent) => {
    setVersions((vs) => vs.map((v) => (v.id === id ? { ...v, content } : v)));
    setSaveState("saving");
    if (timer.current) clearTimeout(timer.current);
    pendingSave.current = async () => {
      const { error } = await sb().from("content_versions").update({ content }).eq("id", id);
      setSaveState(error ? "failed" : "saved");
      if (error) setToast({ text: "That didn’t save. Check your connection and try again." });
    };
    timer.current = setTimeout(() => void flush(), 800);
  };
  const edit = (path: Path, value: unknown) => { if (sel) save(sel.id, setIn(sel.content, path, value)); };

  const pick = async (id: string) => {
    await flush();
    setSelId(id);
    setSaveState("");
    if (compareId === id) setCompareId("");
  };

  const approve = async () => {
    if (!sel) return;
    await flush();
    const { error } = await sb().rpc("approve_content_version", { version_id: sel.id });
    if (error) return setToast({ text: "Couldn’t approve. Check your connection and try again." });
    setVersions((vs) => vs.map((v) => ({ ...v, approved: v.id === sel.id })));
    setToast({ text: `Version ${sel.version} approved.` });
  };

  const unapprove = async () => {
    if (!sel) return;
    await flush();
    const { error } = await sb().from("content_versions").update({ approved: false, approved_at: null }).eq("id", sel.id);
    if (error) return setToast({ text: "Couldn’t change that. Try again." });
    setVersions((vs) => vs.map((v) => (v.id === sel.id ? { ...v, approved: false } : v)));
  };

  const resetEdits = () => {
    if (!sel || !confirm(`Undo all your edits to version ${sel.version} and go back to what the AI wrote?`)) return;
    save(sel.id, structuredClone(sel.generated));
  };

  // ---- Screens -------------------------------------------------------------
  if (status === "loading") return <Shell><p className="sm">Loading…</p></Shell>;
  if (status === "error") return <Shell><p>This page couldn’t load. Check your connection, then reload.</p></Shell>;
  if (status === "missing" || !client) return <Shell><p>That client doesn’t exist any more.</p></Shell>;

  const cmp = versions.find((v) => v.id === compareId) ?? null;
  const c = sel?.content;
  const supplier = sel?.inputs.supplier_cost ?? null, delivery = sel?.inputs.delivery_cost ?? null;

  return (
    <Shell title={client.name}>
      <StorePanel clientId={clientId} onToast={showToast} />

      <section className="ed">
        <h2>Write new content</h2>
        <p className="sm">
          The AI writes from the client’s product, supplier link, country and build instructions on the dashboard
          {client.product ? <> (product: <b>{client.product}</b>)</> : <> — <b>add a product there first</b></>}.
        </p>
        <div className="f">
          <label>Supplier cost per unit (£)
            <input type="number" min={0} step="any" inputMode="decimal" value={costs.supplier_cost} onChange={(e) => setCosts({ ...costs, supplier_cost: e.target.value })} />
          </label>
          <label>Delivery cost per order (£)
            <input type="number" min={0} step="any" inputMode="decimal" value={costs.delivery_cost} onChange={(e) => setCosts({ ...costs, delivery_cost: e.target.value })} />
          </label>
          {aliLink ? (
            <div className="all act">
              {ali?.connected ? (
                <button onClick={() => fetchAli()} disabled={reading || busy}>
                  {reading ? "Reading AliExpress…" : aliProduct ? "Read AliExpress again" : "Read from AliExpress"}
                </button>
              ) : ali?.configured && !ali.tableMissing ? (
                <a className="btn-link" href={`/api/aliexpress/connect?back=${encodeURIComponent(`/clients/${clientId}/content`)}`}>Connect AliExpress (one time)</a>
              ) : null}
              <span className="sm" style={{ alignSelf: "center" }}>
                {!ali ? "Checking AliExpress…"
                  : ali.tableMissing ? "Run supabase/migrations/0003_aliexpress_connection.sql in Supabase to use AliExpress."
                  : !ali.configured ? "AliExpress isn’t set up yet: see “AliExpress” in the README."
                  : !ali.connected ? "Sign in to AliExpress once, and products are read automatically after that."
                  : aliProduct ? `${aliProduct.images.length} photos and ${aliProduct.variants.length} variants found. They’re saved with the next version, ready for Shopify.`
                  : "Fills in the box below and the cost from the AliExpress product."}
              </span>
            </div>
          ) : (
          <div className="all act">
            <button onClick={readLink} disabled={reading || busy || !client.supplier_url}>
              {reading ? "Reading the supplier page…" : "Read supplier link"}
            </button>
            <span className="sm" style={{ alignSelf: "center" }}>
              {client.supplier_url ? "Fills in the box below from the supplier page. Takes up to a minute." : "Add a supplier link on the dashboard to use this."}
            </span>
          </div>
          )}
          {readError && <p role="alert" className="err all">{readError}</p>}
          <label className="all">What the supplier confirms
            <textarea rows={5} value={costs.supplier_facts} onChange={(e) => setCosts({ ...costs, supplier_facts: e.target.value })}
              placeholder="Paste facts from the supplier: materials, sizes, colours, what's in the box, delivery times, returns. The AI only states product facts from here." />
          </label>
        </div>
        <div className="act">
          <button className="yellow" onClick={generate} disabled={busy || reading || !client.product}>
            {busy ? `Writing… ${elapsed}s` : versions.length ? "Write a new version" : "Write the content"}
          </button>
          <span className="sm" style={{ alignSelf: "center" }}>{busy ? "This usually takes 1–2 minutes. Keep this page open." : "Each version usually costs a few pence."}</span>
        </div>
        {genError && <p role="alert" className="err">{genError}</p>}
      </section>

      {versions.length > 0 && sel && c && (
        <>
          <section className="ed">
            <h2>Versions</h2>
            <div className="vers">
              {versions.map((v) => (
                <button key={v.id} className={v.id === sel.id ? "on" : ""} aria-pressed={v.id === sel.id} onClick={() => pick(v.id)}>
                  <b>Version {v.version}</b>{v.approved && " · Approved"}
                  <span className="sm">{when(v.created_at)} · {usd(v.cost_usd)}</span>
                </button>
              ))}
            </div>
            <div className="act">
              {sel.approved
                ? <button onClick={unapprove}>Un-approve version {sel.version}</button>
                : <button className="yellow" onClick={approve}>Approve version {sel.version}</button>}
              <button onClick={resetEdits}>Undo my edits</button>
              {versions.length > 1 && (
                <label className="sm cmp">Compare with
                  <select value={compareId} onChange={(e) => setCompareId(e.target.value)}>
                    <option value="">—</option>
                    {versions.filter((v) => v.id !== sel.id).map((v) => <option key={v.id} value={v.id}>Version {v.version}</option>)}
                  </select>
                </label>
              )}
            </div>
            <p className="sm">
              {saveState === "saving" ? "Saving…" : saveState === "saved" ? "All changes saved." : saveState === "failed" ? "Last change didn’t save." : "Edits save as you type."}{" "}
              Written by {sel.model}; {(sel.input_tokens ?? 0).toLocaleString()} tokens in, {(sel.output_tokens ?? 0).toLocaleString()} out.
            </p>
          </section>

          {cmp && <Compare a={sel} b={cmp} />}

          {c.flags.length > 0 && (
            <section className="ed flags">
              <h2>Check these before using ({c.flags.length})</h2>
              <p className="sm">The AI marked these because they need confirming. Press “Checked” once you have.</p>
              {c.flags.map((f, i) => (
                <div key={i} className="flag">
                  <div><b>{f.where}:</b> “{f.claim}”<br /><span className="sm">{f.why}</span></div>
                  <button onClick={() => edit(["flags", i], undefined)}>Checked</button>
                </div>
              ))}
            </section>
          )}

          <section className="ed">
            <h2>Product page</h2>
            <div className="f">
              <Field className="all" label="Product title" value={c.product.title} onChange={(v) => edit(["product", "title"], v)} />
              <Field className="all" label="Description" rows={8} value={c.product.description} onChange={(v) => edit(["product", "description"], v)} />
            </div>
            <List label="Benefits" items={c.product.benefits} path={["product", "benefits"]} edit={edit} />
            <h3 className="sub">FAQ</h3>
            {c.product.faq.map((q, i) => (
              <div className="f item" key={i}>
                <Field className="all" label={`Question ${i + 1}`} value={q.question} onChange={(v) => edit(["product", "faq", i, "question"], v)} />
                <Field className="all" label="Answer" rows={3} value={q.answer} onChange={(v) => edit(["product", "faq", i, "answer"], v)} />
                <button className="all" onClick={() => edit(["product", "faq", i], undefined)}>Remove question</button>
              </div>
            ))}
            <button onClick={() => edit(["product", "faq", c.product.faq.length], { question: "", answer: "" })}>Add a question</button>
            <div className="f" style={{ marginTop: 20 }}>
              <Field className="all" label="SEO title" max={60} value={c.product.seo_title} onChange={(v) => edit(["product", "seo_title"], v)} />
              <Field className="all" label="Meta description" max={155} rows={3} value={c.product.meta_description} onChange={(v) => edit(["product", "meta_description"], v)} />
            </div>
          </section>

          <section className="ed">
            <h2>Price</h2>
            <div className="f">
              <Money label="Selling price (£)" value={c.pricing.price} onChange={(v) => edit(["pricing", "price"], v ?? 0)} />
              <Money label="Compare-at price (£)" value={c.pricing.compare_at_price} onChange={(v) => edit(["pricing", "compare_at_price"], v)} />
              <p className="all sm">{c.pricing.reasoning}</p>
              <Margin price={c.pricing.price} supplier={supplier} delivery={delivery} />
              <p className="all sm">Only use a compare-at (“was”) price if the product was genuinely sold at that price. UK law treats made-up “was” prices as misleading.</p>
            </div>
          </section>

          <section className="ed">
            <h2>Store pages <span className="sm">(drafts for the client to check)</span></h2>
            {(Object.keys(PAGE_NAMES) as (keyof typeof PAGE_NAMES)[]).map((k) => (
              <div className="f item" key={k}>
                <Field className="all" label={`${PAGE_NAMES[k]} page title`} value={c.pages[k].title} onChange={(v) => edit(["pages", k, "title"], v)} />
                <Field className="all" label={`${PAGE_NAMES[k]} page`} rows={14} value={c.pages[k].body} onChange={(v) => edit(["pages", k, "body"], v)} />
              </div>
            ))}
          </section>

          <section className="ed">
            <h2>Ad copy</h2>
            <List label="Hooks" items={c.ads.hooks} path={["ads", "hooks"]} edit={edit} />
            <List label="Primary texts" items={c.ads.primary_texts} path={["ads", "primary_texts"]} edit={edit} rows={4} />
            <List label="Headlines" items={c.ads.headlines} path={["ads", "headlines"]} edit={edit} max={40} />
            <h3 className="sub">Video scripts</h3>
            {c.ads.video_scripts.map((s, i) => (
              <div className="f item" key={i}>
                <Field className="all" label={`Video ${i + 1} title`} value={s.title} onChange={(v) => edit(["ads", "video_scripts", i, "title"], v)} />
                <Field className="all" label="Script" rows={8} value={s.script} onChange={(v) => edit(["ads", "video_scripts", i, "script"], v)} />
              </div>
            ))}
          </section>
        </>
      )}
      <Toast state={toast} onDone={hideToast} />
    </Shell>
  );
}

function Shell({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <>
      <header><div className="w"><div><Link href="/" className="sm">← All clients</Link><h1>{title ? `${title}: store content` : "Store content"}</h1></div></div></header>
      <main className="w content">{children}</main>
    </>
  );
}

function Field({ label, value, onChange, rows, max, className }: { label: string; value: string; onChange: (v: string) => void; rows?: number; max?: number; className?: string }) {
  return (
    <label className={className}>
      {label}{max && <span className={value.length > max ? "over" : ""}> · {value.length}/{max}</span>}
      {rows ? <textarea rows={rows} value={value} onChange={(e) => onChange(e.target.value)} /> : <input type="text" value={value} onChange={(e) => onChange(e.target.value)} />}
    </label>
  );
}

function List({ label, items, path, edit, rows, max }: { label: string; items: string[]; path: Path; edit: (p: Path, v: unknown) => void; rows?: number; max?: number }) {
  return (
    <>
      <h3 className="sub">{label}</h3>
      {items.map((t, i) => (
        <div className="row" key={i}>
          <Field label={`${i + 1}`} value={t} rows={rows ?? 2} max={max} onChange={(v) => edit([...path, i], v)} />
          <button aria-label={`Remove ${label.toLowerCase()} ${i + 1}`} onClick={() => edit([...path, i], undefined)}>Remove</button>
        </div>
      ))}
      <button onClick={() => edit([...path, items.length], "")}>Add one</button>
    </>
  );
}

function Money({ label, value, onChange }: { label: string; value: number | null; onChange: (v: number | null) => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <label>{label}
      <input type="number" min={0} step="any" inputMode="decimal" value={text ?? (value ?? "")}
        onFocus={() => setText(value == null ? "" : String(value))}
        onBlur={() => setText(null)}
        onChange={(e) => { setText(e.target.value); const n = e.target.value === "" ? null : Number(e.target.value); if (n == null || n >= 0) onChange(n); }} />
    </label>
  );
}

function Margin({ price, supplier, delivery }: { price: number; supplier: number | null; delivery: number | null }) {
  if (supplier == null || delivery == null)
    return <p className="all sm">Enter the supplier and delivery cost above, then write a new version, to see the margin.</p>;
  const profit = price - supplier - delivery;
  const pct = price > 0 ? (profit / price) * 100 : 0;
  return (
    <p className="all margin">
      {profit > 0 ? (
        <>
          <b>{gbp(profit)} profit per sale</b> ({pct.toFixed(0)}% of the price) after the {gbp(supplier)} supplier cost and {gbp(delivery)} delivery, before ads and payment fees.
          {" "}To break even on ads you need at least <b>{gbp(price / profit)} in sales for every £1 of ad spend</b>.
        </>
      ) : (
        <b>This price doesn’t cover the supplier and delivery costs ({gbp(supplier + delivery)}).</b>
      )}
    </p>
  );
}

function Compare({ a, b }: { a: Version; b: Version }) {
  const A = flatten(a.content), B = new Map(flatten(b.content));
  const diff = A.filter(([k, v]) => B.get(k) !== v).map(([k, v]) => [k, v, B.get(k) ?? "—"] as const);
  const onlyB = [...B.keys()].filter((k) => !A.some(([x]) => x === k));
  return (
    <section className="ed">
      <h2>Version {a.version} compared with version {b.version}</h2>
      {diff.length + onlyB.length === 0 && <p className="sm">They’re the same.</p>}
      {diff.map(([k, va, vb]) => (
        <div className="diff" key={k}>
          <h3>{k}</h3>
          <div><span className="sm">Version {a.version}</span><p>{va || "—"}</p></div>
          <div><span className="sm">Version {b.version}</span><p>{vb}</p></div>
        </div>
      ))}
      {onlyB.map((k) => (
        <div className="diff" key={k}>
          <h3>{k}</h3>
          <div><span className="sm">Version {a.version}</span><p>—</p></div>
          <div><span className="sm">Version {b.version}</span><p>{B.get(k)}</p></div>
        </div>
      ))}
    </section>
  );
}
