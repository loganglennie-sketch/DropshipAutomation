"use client";

import { useCallback, useEffect, useState } from "react";

// The client's Shopify store: save the app's details, connect, and check the connection.
// Secrets go to the server once and are never shown again.

type Store = { shop_domain: string; app_client_id: string; status: "waiting" | "connected" | "needs_reconnect"; shop_name: string | null; scopes: string | null; connected_at: string | null };
type Info = { ready: boolean; reason?: string; store: Store | null };

export default function StorePanel({ clientId, onToast }: { clientId: string; onToast: (text: string) => void }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ shop: "", app_client_id: "", app_secret: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [origin, setOrigin] = useState("");

  const load = useCallback(async () => {
    const r = await fetch(`/api/clients/${clientId}/shopify`).then((x) => x.json()).catch(() => null);
    setInfo(r ?? { ready: false, reason: "Couldn’t check the store connection.", store: null });
  }, [clientId]);

  useEffect(() => {
    void Promise.resolve().then(() => {
      setOrigin(window.location.origin);
      const q = new URLSearchParams(window.location.search);
      const result = q.get("shopify");
      if (result) {
        if (result === "connected") onToast("Store connected.");
        else setNotice(q.get("message") || "Connecting the store didn’t work. Try again.");
        window.history.replaceState(null, "", window.location.pathname);
      }
      return load();
    });
  }, [load, onToast]);

  async function save() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/clients/${clientId}/shopify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(form) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Something went wrong. Try again.");
      setForm((f) => ({ ...f, app_secret: "" }));
      setEditing(false);
      onToast("Store details saved.");
      await load();
    } catch (e) {
      setError(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "Lost connection. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function check() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/clients/${clientId}/shopify`, { method: "PUT" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Something went wrong. Try again.");
      onToast(`Connection works: ${body.shop_name} (${body.currency}).`);
      await load();
    } catch (e) {
      setError(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "Lost connection. Try again.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (!info) return <section className="ed"><h2>Shopify store</h2><p className="sm">Checking…</p></section>;
  if (!info.ready) return <section className="ed"><h2>Shopify store</h2><p className="sm">{info.reason}</p></section>;

  const s = info.store;
  const showForm = editing || !s;
  const connect = `/api/shopify/install?client=${clientId}`;

  return (
    <section className="ed">
      <h2>Shopify store</h2>
      {notice && <p role="alert" className="err">{notice}</p>}

      {s && !showForm && (
        <>
          <p>
            {s.status === "connected" ? <>Connected to <b>{s.shop_name || s.shop_domain}</b> ({s.shop_domain}).</>
              : s.status === "waiting" ? <>Details saved for <b>{s.shop_domain}</b>. Now install the app on the store: open its install link from the Dev Dashboard <b>in this browser</b>. If it’s already installed, press Connect.</>
              : <>The connection to <b>{s.shop_domain}</b> has run out. Press Connect to sign in again.</>}
          </p>
          <div className="act">
            {s.status === "connected"
              ? <button onClick={check} disabled={busy}>{busy ? "Checking…" : "Check connection"}</button>
              : <a className="btn-link" href={connect}>Connect</a>}
            <button onClick={() => { setForm({ shop: s.shop_domain, app_client_id: s.app_client_id, app_secret: "" }); setEditing(true); }} disabled={busy}>Change details</button>
            {s.status === "connected" && <a className="btn-link" href={connect}>Reconnect</a>}
          </div>
        </>
      )}

      {showForm && (
        <div className="f">
          <label className="all">Store address
            <input value={form.shop} onChange={(e) => setForm({ ...form, shop: e.target.value })} placeholder="something.myshopify.com" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
          </label>
          <label>App Client ID
            <input value={form.app_client_id} onChange={(e) => setForm({ ...form, app_client_id: e.target.value })} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
          </label>
          <label>App Client secret
            <input type="password" value={form.app_secret} onChange={(e) => setForm({ ...form, app_secret: e.target.value })} autoComplete="off"
              placeholder={s ? "Saved. Leave empty to keep it" : ""} />
          </label>
          <div className="all act">
            <button className="yellow" onClick={save} disabled={busy || !form.shop || !form.app_client_id}>{busy ? "Saving…" : "Save store details"}</button>
            {s && <button onClick={() => setEditing(false)} disabled={busy}>Cancel</button>}
          </div>
        </div>
      )}
      {error && <p role="alert" className="err">{error}</p>}

      <details>
        <summary className="sm">Settings for this client’s app in the Dev Dashboard</summary>
        <div className="sm" style={{ display: "grid", gap: 6, marginTop: 8 }}>
          <span>App URL: <code>{origin}/api/shopify/install</code></span>
          <span>Allowed redirection URL: <code>{origin}/api/shopify/callback</code></span>
          <span>Scopes: <code>read_products, write_products, read_online_store_pages, write_online_store_pages, read_orders, read_files, write_files</code></span>
          <span>Embed app in Shopify admin: off. Full steps are in the README under “Shopify”.</span>
        </div>
      </details>
    </section>
  );
}
