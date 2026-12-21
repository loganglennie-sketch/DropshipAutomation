"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ADS_BY_OPTIONS, MON, built, groups, left, weekKey, weekly, type Deal, type Item } from "@/lib/checklists";
import { FIELDS, buildBrief, gbp, href, type Client, type FieldKey } from "@/lib/clients";

type Props = {
  client: Client | null;
  month: string;
  justAdded: boolean;
  onClose: () => void;
  onField: (id: string, key: FieldKey, value: string | number | null) => void;
  onDeal: (c: Client, deal: Deal) => void;
  onCheck: (id: string, key: string, done: boolean) => void;
  onResult: (id: string, key: "sales" | "ad_spend", value: number | null) => void;
  onRemove: (c: Client) => void;
  onCopy: (text: string) => void;
  onOpenContent: (id: string) => void;
  children?: React.ReactNode;
};

const DEALS: [Deal, string][] = [
  ["undecided", "Not decided"],
  ["handover", "Hand it over"],
  ["managed", "I maintain it monthly"],
];

// The panel that slides in from the right when you open a client.
export default function ClientPanel(p: Props) {
  const { client: c } = p;
  const dlg = useRef<HTMLDialogElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  // What's typed in number boxes, kept as text so "12." doesn't jump about while typing.
  const id = c?.id;
  const [draftState, setDraftState] = useState<{ id?: string; v: Record<string, string> }>({ v: {} });
  const drafts = draftState.id === id ? draftState.v : {};

  useEffect(() => {
    const d = dlg.current!;
    if (id && !d.open) {
      d.showModal();
      d.scrollTop = 0;
      if (p.justAdded) { nameRef.current?.focus(); nameRef.current?.select(); }
    } else if (!id && d.open) d.close();
  }, [id, p.justAdded]);

  // Opening a different client while the panel is open: start fresh.
  useEffect(() => { if (dlg.current) dlg.current.scrollTop = 0; }, [id]);

  const numberBox = (key: string, stored: number | null, save: (v: number | null) => void) => ({
    type: "number", min: 0, step: "any", inputMode: "decimal" as const,
    value: drafts[key] ?? (stored ?? ""),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      const t = e.target.value;
      setDraftState({ id, v: { ...drafts, [key]: t } });
      save(t === "" ? null : Number(t));
    },
  });

  const { month } = p;
  const r = c?.results[month];
  const live = c ? built(c) : false;

  const box = (title: string, items: readonly Item[], prefix = "") => c && (
    <div className="k" key={title}>
      <h3>{title}<span className="sm">{items.length - left(c, items, prefix).length} of {items.length}</span></h3>
      {items.map(([k, label]) => (
        <label key={k}>
          <input type="checkbox" checked={!!c.checks[prefix + k]} onChange={(e) => p.onCheck(c.id, prefix + k, e.target.checked)} />
          <span>{label}</span>
        </label>
      ))}
    </div>
  );

  return (
    <dialog ref={dlg} aria-labelledby="dn" onClose={p.onClose}>
      {c && (
        <>
          <div className="top">
            <h2 id="dn">{c.name || "Unnamed client"}</h2>
            <button onClick={() => dlg.current?.close()}>Close</button>
          </div>
          <div className="in">
            <div className="act">
              <Link className="btn-link yellow" href={`/clients/${c.id}/content`} onClick={(e) => { e.preventDefault(); dlg.current?.close(); p.onOpenContent(c.id); }}>Store content (AI) →</Link>
            </div>
            <fieldset>
              <legend>After launch</legend>
              {DEALS.map(([v, label]) => (
                <label key={v}>
                  <input type="radio" name="deal" value={v} checked={c.deal === v} onChange={() => p.onDeal(c, v)} />
                  {label}
                </label>
              ))}
            </fieldset>

            {c.deal === "managed" && (
              <div className="f">
                <h3>{new Date(month + "-15T12:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "Europe/London" })}</h3>
                <label>Sales this month (£)
                  <input {...numberBox("sales", r?.sales ?? null, (v) => p.onResult(c.id, "sales", v))} />
                </label>
                <label>Ad spend this month (£)
                  <input {...numberBox("ad_spend", r?.ad_spend ?? null, (v) => p.onResult(c.id, "ad_spend", v))} />
                </label>
                <p className="all sm">
                  {r?.ad_spend
                    ? `${gbp((r.sales ?? 0) / r.ad_spend)} in sales for every £1 of ads, before product costs and fees.`
                    : "Type these in from Shopify and Ads Manager for now."}
                </p>
              </div>
            )}

            <div>
              {live && c.deal === "managed" ? (
                <>
                  {box("This week", weekly(c), weekKey() + "_")}
                  {box("This month", MON, month + "_")}
                  <details className="k">
                    <summary>Build checklist (done)</summary>
                    {groups(c).map((g) => box(g[0], g[1]))}
                  </details>
                </>
              ) : (
                groups(c).map((g) => box(g[0], g[1]))
              )}
            </div>

            <div className="f">
              <h3>Client and product</h3>
              {FIELDS.map((f) => (
                <label key={f.key} className={f.wide ? "all" : undefined}>
                  {f.label}
                  {f.kind === "area" ? (
                    <textarea rows={5} value={(c[f.key] as string) ?? ""} onChange={(e) => p.onField(c.id, f.key, e.target.value)} />
                  ) : f.kind === "select" ? (
                    <select value={c.ads_by ?? ""} onChange={(e) => p.onField(c.id, f.key, e.target.value || null)}>
                      <option value="">Not decided</option>
                      {ADS_BY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  ) : f.kind === "number" ? (
                    <input {...numberBox(f.key, c[f.key] as number | null, (v) => p.onField(c.id, f.key, v))} />
                  ) : (
                    <input
                      ref={f.key === "name" ? nameRef : undefined}
                      type={f.key.endsWith("_url") ? "url" : "text"}
                      value={(c[f.key] as string) ?? ""}
                      onChange={(e) => p.onField(c.id, f.key, e.target.value)}
                    />
                  )}
                </label>
              ))}
            </div>

            <div className="act">
              <button onClick={() => p.onCopy(buildBrief(c))}>Copy build brief</button>
              {href(c.store_url) && <a className="btn-link" href={href(c.store_url)!} target="_blank" rel="noreferrer">Open store</a>}
              {href(c.supplier_url) && <a className="btn-link" href={href(c.supplier_url)!} target="_blank" rel="noreferrer">Open supplier</a>}
              <button onClick={() => p.onRemove(c)}>Remove client</button>
            </div>
            <p className="sm">Don’t keep passwords or card details here. Get your own staff or collaborator access to each store.</p>
          </div>
          {p.children}
        </>
      )}
    </dialog>
  );
}
