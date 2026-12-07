import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";

const emptyProduct = {
  sku: "",
  title: "",
  brand: "",
  condition: "NEW",
  price: "",
  floorPrice: "",
  ceilingPrice: "",
  mpn: "",
  imageUrl: "",
};

const emptySuspect = {
  legacyItemId: "",
  title: "",
  brand: "",
  condition: "NEW",
  price: "",
  mpn: "",
  imageUrl: "",
};

function Thumb({ src, alt = "" }) {
  if (!src) return null;
  return <img className="thumb" src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" />;
}

function savedLabel(isCompetitor) {
  if (isCompetitor === true) return <span className="pill compete">Compete</span>;
  if (isCompetitor === false) return <span className="pill dont_compete">Don't</span>;
  return <span className="pill null">Null</span>;
}

function proposedLabel(decision) {
  if (decision === "compete") return <span className="pill compete">Compete</span>;
  if (decision === "dont_compete") return <span className="pill dont_compete">Don't</span>;
  if (decision === "review") return <span className="pill review">Review</span>;
  return <span className="pill null">—</span>;
}

function agreementBadge(agreement) {
  const map = {
    agree: ["ok", "Match"],
    disagree: ["bad", "Diff"],
    unlabeled: ["muted", "New"],
    review_vs_labeled: ["warn", "Review vs saved"],
  };
  const [cls, text] = map[agreement] || ["muted", agreement || "—"];
  return <span className={`tag ${cls}`}>{text}</span>;
}

function reasonText(item) {
  // Live/mock photo stage: show classifier explanation, not stale seed talkTrack
  if (item.stage === "photo" && item.explanations?.length) {
    return item.explanations[item.explanations.length - 1];
  }
  if (item.photo?.v && item.explanations?.length) {
    return item.explanations[item.explanations.length - 1];
  }
  if (item.talkTrack) return item.talkTrack;
  if (item.explanations?.length) return item.explanations.join(" · ");
  if (item.reasons?.length) return item.reasons.map((r) => String(r).replace(/_/g, " ")).join(" · ");
  return "—";
}

export default function App() {
  const [health, setHealth] = useState(null);
  const [products, setProducts] = useState([]);
  const [selectedSku, setSelectedSku] = useState("");
  const [suspects, setSuspects] = useState([]);
  const [productForm, setProductForm] = useState(emptyProduct);
  const [suspectForm, setSuspectForm] = useState(emptySuspect);
  const [preview, setPreview] = useState(null);
  const [applyResult, setApplyResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [filterDecision, setFilterDecision] = useState("all");

  const selectedProduct = useMemo(
    () => products.find((p) => p.sku === selectedSku) || null,
    [products, selectedSku],
  );

  const suspectStats = useMemo(() => {
    let unlabeled = 0;
    let compete = 0;
    let dont = 0;
    for (const s of suspects) {
      if (s.isCompetitor === true) compete += 1;
      else if (s.isCompetitor === false) dont += 1;
      else unlabeled += 1;
    }
    return { total: suspects.length, unlabeled, compete, dont };
  }, [suspects]);

  const previewRows = useMemo(() => {
    const items = preview?.items || [];
    if (filterDecision === "all") return items;
    return items.filter((i) => i.proposedDecision === filterDecision);
  }, [preview, filterDecision]);

  const refreshHealth = useCallback(async () => {
    const h = await api.health();
    setHealth(h);
  }, []);

  const refreshProducts = useCallback(async () => {
    const res = await api.listProducts();
    setProducts(res.data || []);
  }, []);

  const loadSuspects = useCallback(async (sku) => {
    if (!sku) {
      setSuspects([]);
      return;
    }
    const res = await api.listSuspects(sku);
    setSuspects(res.data || []);
  }, []);

  const bootstrap = useCallback(async () => {
    setError("");
    try {
      await refreshHealth();
      await refreshProducts();
    } catch (err) {
      setError(err.message || String(err));
      setHealth(null);
    }
  }, [refreshHealth, refreshProducts]);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    if (!selectedSku && products.length) {
      const preferred =
        products.find((p) => p.sku === "POC-NEW-001") ||
        products.find((p) => p.sku === "POC-USED-001") ||
        products[0];
      setSelectedSku(preferred.sku);
    }
  }, [products, selectedSku]);

  useEffect(() => {
    setPreview(null);
    setApplyResult(null);
    loadSuspects(selectedSku).catch((err) => setError(err.message || String(err)));
  }, [selectedSku, loadSuspects]);

  async function run(fn) {
    setBusy(true);
    setError("");
    setInfo("");
    try {
      await fn();
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  }

  async function onCreateProduct(e) {
    e.preventDefault();
    await run(async () => {
      const body = {
        ...productForm,
        price: Number(productForm.price) || 0,
        floorPrice: productForm.floorPrice === "" ? null : Number(productForm.floorPrice),
        ceilingPrice:
          productForm.ceilingPrice === "" ? null : Number(productForm.ceilingPrice),
        imageUrl: productForm.imageUrl?.trim() || null,
      };
      const res = await api.createProduct(body);
      setInfo(`Created ${res.data.sku}`);
      setProductForm(emptyProduct);
      await refreshProducts();
      setSelectedSku(res.data.sku);
    });
  }

  async function onAddSuspect(e) {
    e.preventDefault();
    if (!selectedSku) return;
    await run(async () => {
      const body = {
        ...suspectForm,
        price: Number(suspectForm.price),
        totalPrice: Number(suspectForm.price),
        legacyItemId: suspectForm.legacyItemId || `ui-${Date.now()}`,
        imageUrl: suspectForm.imageUrl?.trim() || null,
        isCompetitor: null,
      };
      await api.addSuspects(selectedSku, body);
      setInfo(`Added ${body.legacyItemId}`);
      setSuspectForm(emptySuspect);
      await loadSuspects(selectedSku);
      await refreshProducts();
    });
  }

  async function onPreview() {
    if (!selectedSku) return;
    await run(async () => {
      setApplyResult(null);
      const res = await api.preview({ sku: selectedSku });
      setPreview(res.data);
      setInfo(
        res.data?.skipped
          ? res.data.message || "Product not eligible — skipped"
          : "Preview only — nothing written",
      );
    });
  }

  async function onApply() {
    if (!selectedSku) return;
    await run(async () => {
      const res = await api.apply({
        sku: selectedSku,
        dryRun: false,
        onlyUnlabeled: true,
      });
      setApplyResult(res.data);
      setInfo(res.data.message || "Apply finished");
      await loadSuspects(selectedSku);
      await refreshProducts();
      await refreshHealth();
      const prev = await api.preview({ sku: selectedSku });
      setPreview(prev.data);
    });
  }

  async function onResetDemo() {
    if (!window.confirm("Reset demo? Reloads NEW + USED coverage (all unlabeled).")) return;
    await run(async () => {
      const res = await api.resetSuspects();
      setInfo(res.data.message);
      setPreview(null);
      setApplyResult(null);
      await refreshProducts();
      await loadSuspects(selectedSku);
    });
  }

  async function onUnlabelAll() {
    await run(async () => {
      const res = await api.unlabelAll();
      setInfo(res.data.message);
      setPreview(null);
      setApplyResult(null);
      await loadSuspects(selectedSku);
      await refreshProducts();
    });
  }

  const applyEnabled = String(health?.applyEnabled || "false") === "true";

  return (
    <div className="app">
      <header className="header">
        <div>
          <h1>Compete / Don't Compete POC</h1>
          <p className="sub">
            Atlas <code>repricer-poc</code>
            {" · "}
            <span className={health ? "ok-text" : "bad-text"}>
              {health
                ? `${health.db} · APPLY=${health.applyEnabled} · PHOTO=${health.photoEnabled}/${health.photoMode || "mock"}/${health.photoProvider || "gemini"}`
                : "API offline"}
            </span>
          </p>
        </div>
        <div className="row tight">
          <button type="button" className="secondary" disabled={busy} onClick={onUnlabelAll}>
            Unlabel
          </button>
          <button type="button" className="secondary" disabled={busy} onClick={onResetDemo}>
            Reset data
          </button>
          <button type="button" className="secondary" disabled={busy} onClick={bootstrap}>
            Refresh
          </button>
        </div>
      </header>

      <p className="banner">
        <b>P1</b> eligibility · <b>P3</b> cheap · <b>P4</b> typed IDs · <b>P7</b> photo (Compete only,
        short JSON) · <b>P6</b> price · <b>Preview</b> → <b>Apply</b>
      </p>

      {error ? <div className="error">{error}</div> : null}
      {info ? <div className="okmsg">{info}</div> : null}

      <div className="grid">
        <aside className="stack">
          <section className="panel">
            <h2>Products</h2>
            <ul className="product-list">
              {products.map((p) => (
                <li key={p._id}>
                  <button
                    type="button"
                    className={p.sku === selectedSku ? "active" : ""}
                    onClick={() => setSelectedSku(p.sku)}
                  >
                    <span className="product-row">
                      <Thumb src={p.imageUrl || p.imageUrls?.[0]} alt={p.sku} />
                      <span>
                        <span className="sku">
                          {p.sku} <span className="chip">{p.condition}</span>
                        </span>
                        <span className="meta">
                          {p.brand || "—"} · ${p.price}
                        </span>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
              {!products.length ? <li className="muted">No products</li> : null}
            </ul>
          </section>

          <details className="panel collapsible">
            <summary>Add product / suspect</summary>
            <form className="stack compact" onSubmit={onCreateProduct}>
              <div className="row">
                {["sku", "brand", "mpn"].map((key) => (
                  <label key={key} style={{ flex: 1 }}>
                    {key}
                    <input
                      value={productForm[key]}
                      onChange={(e) => setProductForm({ ...productForm, [key]: e.target.value })}
                      required={key === "sku"}
                    />
                  </label>
                ))}
              </div>
              <label>
                title
                <input
                  value={productForm.title}
                  onChange={(e) => setProductForm({ ...productForm, title: e.target.value })}
                />
              </label>
              <label>
                imageUrl
                <input
                  value={productForm.imageUrl}
                  placeholder="https://…"
                  onChange={(e) => setProductForm({ ...productForm, imageUrl: e.target.value })}
                />
              </label>
              <div className="row">
                <label>
                  cond
                  <select
                    value={productForm.condition}
                    onChange={(e) => setProductForm({ ...productForm, condition: e.target.value })}
                  >
                    <option value="NEW">NEW</option>
                    <option value="USED">USED</option>
                  </select>
                </label>
                {["price", "floorPrice", "ceilingPrice"].map((key) => (
                  <label key={key} style={{ flex: 1 }}>
                    {key.replace("Price", "")}
                    <input
                      type="number"
                      step="0.01"
                      value={productForm[key]}
                      onChange={(e) => setProductForm({ ...productForm, [key]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
              <button type="submit" disabled={busy}>
                Add product
              </button>
            </form>

            <form className="stack compact" onSubmit={onAddSuspect} style={{ marginTop: 8 }}>
              <div className="row">
                <label style={{ flex: 2 }}>
                  title
                  <input
                    value={suspectForm.title}
                    required
                    onChange={(e) => setSuspectForm({ ...suspectForm, title: e.target.value })}
                  />
                </label>
                <label style={{ flex: 1 }}>
                  price
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={suspectForm.price}
                    onChange={(e) => setSuspectForm({ ...suspectForm, price: e.target.value })}
                  />
                </label>
              </div>
              <div className="row">
                <label style={{ flex: 1 }}>
                  brand
                  <input
                    value={suspectForm.brand}
                    onChange={(e) => setSuspectForm({ ...suspectForm, brand: e.target.value })}
                  />
                </label>
                <label style={{ flex: 1 }}>
                  mpn
                  <input
                    value={suspectForm.mpn}
                    onChange={(e) => setSuspectForm({ ...suspectForm, mpn: e.target.value })}
                  />
                </label>
                <label style={{ flex: 2 }}>
                  imageUrl
                  <input
                    value={suspectForm.imageUrl}
                    placeholder="https://…"
                    onChange={(e) => setSuspectForm({ ...suspectForm, imageUrl: e.target.value })}
                  />
                </label>
                <label>
                  cond
                  <select
                    value={suspectForm.condition}
                    onChange={(e) => setSuspectForm({ ...suspectForm, condition: e.target.value })}
                  >
                    <option value="NEW">NEW</option>
                    <option value="USED">USED</option>
                  </select>
                </label>
              </div>
              <button type="submit" disabled={busy || !selectedSku}>
                Add suspect
              </button>
            </form>
          </details>
        </aside>

        <main className="stack">
          <section className="panel">
            <div className="row between">
              <div className="row tight" style={{ alignItems: "flex-start", gap: 10 }}>
                <Thumb
                  src={selectedProduct?.imageUrl || selectedProduct?.imageUrls?.[0]}
                  alt={selectedProduct?.sku || ""}
                />
                <div>
                <h2 style={{ margin: 0 }}>{selectedProduct?.sku || "Select product"}</h2>
                {selectedProduct ? (
                  <p className="sub one-line">
                    {selectedProduct.condition} · MPN{" "}
                    <code>{String(selectedProduct.mpn || "—").split(",")[0] || "—"}</code> · floor{" "}
                    {selectedProduct.floorPrice ?? "—"} / ceil {selectedProduct.ceilingPrice ?? "—"}
                    {preview?.eligibility ? (
                      <>
                        {" · "}
                        <span className={preview.eligibility.eligible ? "ok-text" : "bad-text"}>
                          {preview.eligibility.eligible
                            ? `eligible (${preview.eligibility.path})`
                            : "NOT eligible"}
                        </span>
                      </>
                    ) : null}
                  </p>
                ) : null}
                </div>
              </div>
              <div className="stats-inline">
                <span>{suspectStats.total} total</span>
                <span>{suspectStats.unlabeled} null</span>
                <span>{suspectStats.compete} compete</span>
                <span>{suspectStats.dont} don't</span>
              </div>
            </div>

            <div className="row actions">
              <button type="button" disabled={busy || !selectedSku} onClick={onPreview}>
                Preview
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy || !selectedSku || !applyEnabled}
                onClick={onApply}
                title={!applyEnabled ? "Set APPLY_ENABLED=true in Testing/.env" : "Write labels to DB"}
              >
                Apply
              </button>
            </div>
            <p className="tip">
              Preview = proposed labels + price · Apply = write Compete/Don't + update price (skips
              Review)
            </p>
          </section>

          <section className="panel">
            <h2>Suspects (saved)</h2>
            <div className="table-wrap">
              <table className="dense">
                <thead>
                  <tr>
                    <th>Label</th>
                    <th></th>
                    <th>Item</th>
                    <th>C</th>
                    <th>$</th>
                  </tr>
                </thead>
                <tbody>
                  {suspects.map((s) => (
                    <tr key={s._id}>
                      <td>{savedLabel(s.isCompetitor)}</td>
                      <td>
                        <Thumb src={s.imageUrl || s.imageUrls?.[0]} alt="" />
                      </td>
                      <td>
                        <span className="item-title">{s.title}</span>
                      </td>
                      <td>{s.condition}</td>
                      <td>{s.totalPrice ?? s.price}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!suspects.length ? <p className="muted">No suspects</p> : null}
            </div>
          </section>

          {preview ? (
            <section className="panel">
              <div className="row between">
                <h2 style={{ margin: 0 }}>Classifier</h2>
                <div className="row tight">
                  <span className="stats-inline">
                    <span>C {preview.summary?.compete ?? 0}</span>
                    <span>D {preview.summary?.dont_compete ?? 0}</span>
                    <span>R {preview.summary?.review ?? 0}</span>
                    <span>cheap {preview.summary?.cheapFilterRejects ?? 0}</span>
                    <span>photo {preview.summary?.photoChecks ?? 0}</span>
                  </span>
                  <select
                    value={filterDecision}
                    onChange={(e) => setFilterDecision(e.target.value)}
                  >
                    <option value="all">All</option>
                    <option value="compete">Compete</option>
                    <option value="dont_compete">Don't</option>
                    <option value="review">Review</option>
                  </select>
                </div>
              </div>
              {preview.skipped ? (
                <p className="tip bad-text">{preview.message}</p>
              ) : (
                <div className="table-wrap">
                  <table className="dense preview-table">
                    <thead>
                      <tr>
                        <th>Out</th>
                        <th>Saved</th>
                        <th>✓</th>
                        <th>Conf</th>
                        <th>Stage</th>
                        <th></th>
                        <th>Item</th>
                        <th>Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {previewRows.map((item) => (
                        <tr key={item.legacyItemId}>
                          <td>{proposedLabel(item.proposedDecision)}</td>
                          <td>{savedLabel(item.currentIsCompetitor)}</td>
                          <td>{agreementBadge(item.agreement)}</td>
                          <td>{item.confidence}</td>
                          <td className="tiny">{item.stage || "—"}</td>
                          <td>
                            <Thumb
                              src={item.imageUrl || item.photo?.imageUrl}
                              alt=""
                            />
                          </td>
                          <td>
                            <span className="item-title">{item.title}</span>
                            <span className="tiny">
                              {item.condition} · ${item.totalPrice ?? item.price ?? "—"}
                              {item.photo?.v
                                ? ` · photo ${item.photo.v}/${item.photo.c}`
                                : item.photo?.skipped
                                  ? " · photo skip"
                                  : ""}
                            </span>
                          </td>
                          <td className={`reason ${item.proposedDecision || ""}`}>
                            {reasonText(item)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {preview.pricing?.fromProposedCompete ? (
                <div className="pricing-box">
                  <h2>Phase 6 pricing (from proposed Compete)</h2>
                  <p className="sub" style={{ margin: "4px 0 6px" }}>
                    ${preview.pricing.fromProposedCompete.currentPrice}
                    {" → "}
                    <b className="ok-text">
                      ${preview.pricing.fromProposedCompete.proposedPrice}
                    </b>
                    {preview.pricing.fromProposedCompete.changed ? " (change)" : " (no change)"}
                    {preview.pricing.fromProposedCompete.ignoredOutlier ? (
                      <>
                        {" · ignored outlier $"}
                        {preview.pricing.fromProposedCompete.ignoredOutlier.totalPrice}
                      </>
                    ) : null}
                  </p>
                  <ul className="pricing-steps">
                    {(preview.pricing.fromProposedCompete.steps || []).map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>
          ) : null}

          {applyResult ? (
            <section className="panel">
              <p className="sub" style={{ margin: 0 }}>
                Apply · wrote=<b>{String(applyResult.wrote)}</b> · labels=
                {applyResult.applySummary?.modified ?? 0} · priceUpdated=
                {String(applyResult.applySummary?.priceUpdated)} · skipped=
                {applyResult.applySummary?.skipped ?? 0}
                {applyResult.message ? ` — ${applyResult.message}` : ""}
              </p>
            </section>
          ) : null}
        </main>
      </div>
    </div>
  );
}
