"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { built, due, groups, left, monthKey, type Deal } from "@/lib/checklists";
import { gbp, type Client, type ClientRow, type FieldKey, type Result } from "@/lib/clients";
import ClientPanel from "./ClientPanel";
import Toast, { type ToastState } from "./Toast";

let sbCache: SupabaseClient | null = null;
const sb = () => (sbCache ??= createClient());

const SAVE_FAILED = "That didn’t save. Check your connection and try again.";
const emptyResult: Result = { sales: null, ad_spend: null, orders: null, sales_source: "manual", sales_synced_at: null };

export default function Dashboard() {
  const [rows, setRows] = useState<Client[]>([]);
  const [status, setStatus] = useState<"loading" | "ok" | "error">("loading");
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [justAdded, setJustAdded] = useState(false);
  // Today's month (e.g. 2026-12). Worked out in the browser, and again when you come back to the tab.
  const [month, setMonth] = useState("");
  const [toast, setToast] = useState<ToastState | null>(null);
  const hideToast = useCallback(() => setToast(null), []);

  // Saves run one after another, so they reach the database in the order you made them.
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const write = useCallback((fn: () => PromiseLike<{ error: unknown }>) => {
    chain.current = chain.current
      .then(fn)
      .then((r) => { if (r.error) throw r.error; })
      .catch(() => setToast({ text: SAVE_FAILED }));
  }, []);

  // Typing is saved 0.6 seconds after you stop.
  const pending = useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; run: () => void }>());
  const later = useCallback((key: string, run: () => void) => {
    const p = pending.current;
    clearTimeout(p.get(key)?.timer);
    p.set(key, { run, timer: setTimeout(() => { p.delete(key); run(); }, 600) });
  }, []);
  const flush = useCallback(() => {
    for (const [key, { timer, run }] of pending.current) {
      clearTimeout(timer);
      pending.current.delete(key);
      run();
    }
  }, []);

  // Save anything still waiting if the tab is closed or hidden.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
      else setMonth(monthKey());
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [flush]);

  // ---- Load ---------------------------------------------------------------
  useEffect(() => {
    (async () => {
      try {
        const [c, k, r] = await Promise.all([
          sb().from("clients").select("*").is("deleted_at", null).order("created_at"),
          sb().from("checklist_items").select("client_id,key").eq("done", true),
          sb().from("monthly_results").select("client_id,month,sales,ad_spend,orders,sales_source,sales_synced_at"),
        ]);
        if (c.error || k.error || r.error) throw c.error ?? k.error ?? r.error;
        const num = (v: unknown) => (v == null ? null : Number(v));
        const byId = new Map<string, Client>();
        for (const row of c.data as ClientRow[]) {
          byId.set(row.id, {
            ...row,
            build_fee: num(row.build_fee), monthly_fee: num(row.monthly_fee),
            daily_ad_budget: num(row.daily_ad_budget), pay_day: num(row.pay_day),
            checks: {}, results: {},
          });
        }
        for (const i of k.data) { const x = byId.get(i.client_id); if (x) x.checks[i.key] = true; }
        for (const m of r.data) {
          const x = byId.get(m.client_id);
          if (x) x.results[m.month] = { ...m, sales: num(m.sales), ad_spend: num(m.ad_spend), orders: num(m.orders) } as Result;
        }
        setRows([...byId.values()]);
        setMonth(monthKey());
        setStatus("ok");
      } catch {
        setStatus("error");
      }
    })();
  }, []);

  // ---- Changes ------------------------------------------------------------
  const local = (id: string, fn: (c: Client) => Client) => setRows((rs) => rs.map((c) => (c.id === id ? fn(c) : c)));

  const setField = (id: string, key: FieldKey, value: string | number | null) => {
    local(id, (c) => ({ ...c, [key]: value }));
    later(id + key, () => {
      if (key === "pay_day" && value != null && !(Number.isInteger(value) && +value >= 1 && +value <= 28))
        return setToast({ text: "Payment day must be a whole number from 1 to 28." });
      if (typeof value === "number" && value < 0) return setToast({ text: "Amounts can’t be below zero." });
      write(() => sb().from("clients").update({ [key]: value }).eq("id", id));
    });
  };

  const setDeal = (c: Client, deal: Deal) => {
    flush();
    const p = { deal, ...(deal === "managed" && c.monthly_fee == null ? { monthly_fee: 150 } : {}) };
    local(c.id, (x) => ({ ...x, ...p }));
    write(() => sb().from("clients").update(p).eq("id", c.id));
  };

  const setCheck = (id: string, key: string, done: boolean) => {
    local(id, (c) => ({ ...c, checks: { ...c.checks, [key]: done } }));
    write(() =>
      sb().from("checklist_items").upsert(
        { client_id: id, key, done, done_at: done ? new Date().toISOString() : null },
        { onConflict: "client_id,key" },
      ),
    );
  };

  const setResult = (id: string, key: "sales" | "ad_spend", value: number | null) => {
    local(id, (c) => ({
      ...c,
      results: { ...c.results, [month]: { ...(c.results[month] ?? emptyResult), [key]: value, ...(key === "sales" ? { sales_source: "manual" } : {}) } },
    }));
    later(id + key, () => {
      if (value != null && value < 0) return setToast({ text: "Amounts can’t be below zero." });
      write(() =>
        sb().from("monthly_results").upsert(
          { client_id: id, month, [key]: value, ...(key === "sales" ? { sales_source: "manual" } : {}) },
          { onConflict: "client_id,month" },
        ),
      );
    });
  };

  const add = () => {
    if (status !== "ok") return setToast({ text: "Still connecting. Try again in a moment." });
    const id = crypto.randomUUID();
    const c: Client = {
      id, name: "New client", store_name: null, store_url: null, country: null, product: null,
      supplier_url: null, build_notes: null, deal: "undecided", build_fee: null, monthly_fee: null,
      daily_ad_budget: null, ads_by: null, pay_day: null, created_at: new Date().toISOString(),
      checks: {}, results: {},
    };
    setRows((rs) => [...rs, c]);
    write(() => sb().from("clients").insert({ id, name: c.name, created_at: c.created_at }));
    setJustAdded(true);
    setOpenId(id);
  };

  const remove = (c: Client) => {
    flush();
    setRows((rs) => rs.filter((r) => r.id !== c.id));
    setOpenId(null);
    write(() => sb().from("clients").update({ deleted_at: new Date().toISOString() }).eq("id", c.id));
    setToast({
      text: `${c.name || "Client"} removed.`,
      undo: () => {
        setRows((rs) => [...rs, c].sort((a, b) => a.created_at.localeCompare(b.created_at)));
        write(() => sb().from("clients").update({ deleted_at: null }).eq("id", c.id));
      },
    });
  };

  const copyBrief = async (text: string) => {
    flush();
    try {
      await navigator.clipboard.writeText(text);
      setToast({ text: "Build brief copied." });
    } catch {
      setToast({ text: "Copying was blocked here. Try again, or copy the details by hand." });
    }
  };

  const router = useRouter();
  // Save everything first, so the content page sees the latest product and supplier link.
  const openContent = async (id: string) => {
    flush();
    await chain.current;
    router.push(`/clients/${id}/content`);
  };
  const signOut = async () => {
    flush();
    await chain.current;
    await sb().auth.signOut();
    router.replace("/login");
    router.refresh();
  };

  // ---- Figures and list ---------------------------------------------------
  const managed = rows.filter((c) => c.deal === "managed");
  const live = managed.filter(built);
  const sum = (l: Client[], k: "monthly_fee" | "build_fee") => l.reduce((a, c) => a + (Number(c[k]) || 0), 0);

  const term = q.trim().toLowerCase();
  const visible = useMemo(
    () => rows.filter((c) => !term || [c.name, c.product, c.store_name].join(" ").toLowerCase().includes(term)),
    [rows, term],
  );
  const sections: [string, Client[]][] = [
    ["Being built", visible.filter((c) => !built(c))],
    ["Managed monthly", visible.filter((c) => built(c) && c.deal === "managed")],
    ["Handed over", visible.filter((c) => built(c) && c.deal === "handover")],
  ];

  const msg =
    status === "loading" ? "Loading your clients…"
    : status === "error" ? "Your clients couldn’t be loaded. Check your connection, then reload this page."
    : !rows.length ? "No clients yet. Press Add client to start the first store."
    : !visible.length ? "No client matches that search."
    : "";

  const openClient = rows.find((c) => c.id === openId) ?? null;

  return (
    <>
      <header>
        <div className="w">
          <h1>Client stores</h1>
          <div className="btns">
            <button onClick={signOut}>Sign out</button>
            <button className="yellow" onClick={add}>Add client</button>
          </div>
        </div>
      </header>
      <section id="sum">
        <div className="w">
          <div><b>{status === "ok" ? gbp(sum(managed, "monthly_fee")) : "–"}</b><span className="sm">a month from managed stores</span></div>
          <div><b>{status === "ok" ? gbp(sum(rows, "build_fee")) : "–"}</b><span className="sm">in build fees</span></div>
          <div><b>{status === "ok" ? `${live.filter((c) => due(c).length).length} of ${live.length}` : "–"}</b><span className="sm">managed stores with jobs due</span></div>
        </div>
      </section>
      <main className="w">
        <input id="q" type="search" placeholder="Search client or product" aria-label="Search client or product" value={q} onChange={(e) => setQ(e.target.value)} />
        {msg && <p id="msg">{msg}</p>}
        <div>
          {sections.filter(([, l]) => l.length).map(([title, l]) => (
            <section key={title}>
              <h2>{title} ({l.length})</h2>
              {l.map((c) => <Row key={c.id} c={c} month={month} onOpen={() => { setJustAdded(false); setOpenId(c.id); }} />)}
            </section>
          ))}
        </div>
      </main>
      <ClientPanel
        client={openClient}
        month={month}
        justAdded={justAdded}
        onClose={() => { flush(); setOpenId(null); }}
        onField={setField}
        onDeal={setDeal}
        onCheck={setCheck}
        onResult={setResult}
        onRemove={remove}
        onCopy={copyBrief}
        onOpenContent={openContent}
      >
        {openClient && <Toast state={toast} onDone={hideToast} />}
      </ClientPanel>
      {!openClient && <Toast state={toast} onDone={hideToast} />}
    </>
  );
}

function Row({ c, month, onOpen }: { c: Client; month: string; onOpen: () => void }) {
  const d = built(c);
  const n = d ? (c.deal === "managed" ? due(c) : []) : groups(c).flatMap((g) => left(c, g[1]));
  const next = n.length ? (d ? "Due: " : "Next: ") + n[0][1] : d && c.deal === "handover" ? "Handed over" : "All jobs done";
  const r = c.results[month];
  return (
    <button className="c" onClick={onOpen}>
      <span>
        <strong>{c.name || "Unnamed client"}</strong>
        <span className="sm">{c.product || "No product chosen"}</span>
      </span>
      <span>
        {d ? (
          c.deal === "managed" && <><span>{gbp(r?.sales)} sales, {gbp(r?.ad_spend)} ads this month</span><br /></>
        ) : (
          <span className="bar">
            {groups(c).map((g) => (
              <i key={g[0]} style={{ "--p": `${100 - (left(c, g[1]).length / g[1].length) * 100}%` } as React.CSSProperties} />
            ))}
          </span>
        )}
        <span className="sm">{next}</span>
      </span>
      <span className="fee">
        {c.deal === "managed" ? <>{gbp(c.monthly_fee)}<br /><span className="sm">a month</span></>
          : c.deal === "handover" ? <>{gbp(c.build_fee)}<br /><span className="sm">one-off</span></>
          : <span className="sm">Not decided</span>}
      </span>
    </button>
  );
}
