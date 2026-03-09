import { useState, useEffect, useRef } from "react";

const STATUSES = {
  UNPAID: "unpaid",
  PAID: "paid",
  AWAITING_DELIVERY: "awaiting_delivery",
  IN_TRANSIT: "in_transit",
  COLLECTED: "collected",
  RECEIVED: "received",
};

const STATUS_META = {
  unpaid:            { label: "Awaiting Payment",  color: "#c0392b", bg: "#fdf0ef" },
  paid:              { label: "Paid",               color: "#7f6000", bg: "#fdf9e3" },
  awaiting_delivery: { label: "Arranging Delivery", color: "#1a5276", bg: "#eaf4fb" },
  in_transit:        { label: "In Transit",         color: "#1e8449", bg: "#eafaf1" },
  collected:         { label: "Collected",          color: "#6c3483", bg: "#f5eef8" },
  received:          { label: "Received ✓",         color: "#145a32", bg: "#d5f5e3" },
};

const EMPTY_FORM = {
  auctionHouse: "",
  auctionHouseFullName: "",
  pickupAddress: "",
  saleDate: "",
  lots: "",
  description: "",
  totalAmount: "",
  currency: "EUR",
  paymentInstructions: "",
  paymentDeadline: "",
};

function formatCurrency(amount, currency) {
  if (!amount) return "—";
  return new Intl.NumberFormat("fr-BE", { style: "currency", currency: currency || "EUR" }).format(amount);
}

function Badge({ status }) {
  const meta = STATUS_META[status] || STATUS_META.unpaid;
  return (
    <span style={{
      display: "inline-block", padding: "3px 10px", borderRadius: "20px",
      fontSize: "11px", fontWeight: 600, letterSpacing: "0.05em", textTransform: "uppercase",
      color: meta.color, background: meta.bg, border: `1px solid ${meta.color}30`,
    }}>{meta.label}</span>
  );
}

function Modal({ title, children, onClose, wide }) {
  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(20,15,10,0.55)",
      zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center",
      backdropFilter: "blur(3px)", padding: "20px"
    }} onClick={onClose}>
      <div style={{
        background: "#fdf8f2", borderRadius: "4px", maxWidth: wide ? 720 : 560, width: "100%",
        boxShadow: "0 20px 60px rgba(0,0,0,0.3)", border: "1px solid #e8ddd0",
        maxHeight: "90vh", overflowY: "auto"
      }} onClick={e => e.stopPropagation()}>
        <div style={{
          padding: "20px 28px 16px", borderBottom: "1px solid #e8ddd0",
          display: "flex", justifyContent: "space-between", alignItems: "center",
          position: "sticky", top: 0, background: "#fdf8f2", zIndex: 1,
        }}>
          <h2 style={{ margin: 0, fontSize: "16px", fontFamily: "'Playfair Display', Georgia, serif", color: "#2c1810" }}>{title}</h2>
          <button onClick={onClose} style={{
            background: "none", border: "none", cursor: "pointer", fontSize: "20px", color: "#8b7355", lineHeight: 1
          }}>×</button>
        </div>
        <div style={{ padding: "24px 28px" }}>{children}</div>
      </div>
    </div>
  );
}

function Field({ label, children, required }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <label style={{
        display: "block", fontSize: "11px", fontWeight: 700,
        letterSpacing: "0.08em", textTransform: "uppercase", color: "#8b7355", marginBottom: 6
      }}>{label}{required && <span style={{ color: "#c0392b" }}> *</span>}</label>
      {children}
    </div>
  );
}

const inputStyle = {
  width: "100%", boxSizing: "border-box", padding: "8px 12px", borderRadius: "3px",
  border: "1px solid #d5c9bb", background: "#fffdf9", fontSize: "14px",
  color: "#2c1810", fontFamily: "inherit", outline: "none",
};

const btnStyle = (variant = "primary") => ({
  padding: "9px 20px", borderRadius: "3px", cursor: "pointer",
  fontSize: "13px", fontWeight: 600, letterSpacing: "0.04em",
  border: variant === "primary" ? "none" : "1px solid #d5c9bb",
  background: variant === "primary" ? "#2c1810" : "#fdf8f2",
  color: variant === "primary" ? "#fdf8f2" : "#5a4535",
  transition: "opacity 0.15s", fontFamily: "inherit",
});

// ── PDF parsing via Claude API ──────────────────────────────────────────────
async function parseBillPdf(base64Data) {
  const systemPrompt = `You are an assistant that extracts information from auction house invoices and bills.
Extract the following fields and return ONLY valid JSON (no markdown, no explanation):
{
  "auctionHouse": "short common name of the auction house",
  "auctionHouseFullName": "full legal/official name if present, else empty string",
  "pickupAddress": "address where lots can be collected, else empty string",
  "saleDate": "date of the sale in YYYY-MM-DD format, else empty string",
  "lots": "lot number(s) purchased, e.g. '42' or '107, 108, 109', else empty string",
  "description": "brief description of items purchased, else empty string",
  "totalAmount": "total amount due as a number (no currency symbol), else empty string",
  "currency": "ISO currency code: EUR, GBP, USD, CHF etc. Default EUR if unclear",
  "paymentInstructions": "bank details, payment reference, IBAN, BIC, bank name, portal URL — include everything",
  "paymentDeadline": "payment due date in YYYY-MM-DD format, else empty string"
}
Be thorough extracting payment instructions — include IBAN, BIC, bank name, reference number, and any payment portal URLs.`;

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1000,
      system: systemPrompt,
      messages: [{
        role: "user",
        content: [
          {
            type: "document",
            source: { type: "base64", media_type: "application/pdf", data: base64Data }
          },
          { type: "text", text: "Please extract the auction bill information from this document." }
        ]
      }]
    })
  });

  if (!response.ok) throw new Error(`API error: ${response.status}`);
  const data = await response.json();
  const text = data.content.map(b => b.text || "").join("");
  const clean = text.replace(/```json|```/g, "").trim();
  return JSON.parse(clean);
}

// ── PDF Upload Zone ─────────────────────────────────────────────────────────
function PdfUploadZone({ onParsed, onError }) {
  const [state, setState] = useState("idle"); // idle | parsing | done | error
  const [filename, setFilename] = useState("");
  const inputRef = useRef();

  const handleFile = async (file) => {
    if (!file || file.type !== "application/pdf") {
      onError("Please upload a PDF file.");
      return;
    }
    setFilename(file.name);
    setState("parsing");
    try {
      const base64 = await new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(r.result.split(",")[1]);
        r.onerror = () => rej(new Error("Could not read file"));
        r.readAsDataURL(file);
      });
      const parsed = await parseBillPdf(base64);
      setState("done");
      onParsed(parsed);
    } catch (err) {
      setState("error");
      onError("Could not parse the PDF automatically. Please fill in the fields manually.");
    }
  };

  const onDrop = (e) => {
    e.preventDefault();
    handleFile(e.dataTransfer.files[0]);
  };

  return (
    <div style={{ marginBottom: 24 }}>
      <style>{`@keyframes pulse { 0%,100% { opacity:1 } 50% { opacity:0.5 } }`}</style>

      {state === "idle" && (
        <div
          onDrop={onDrop} onDragOver={e => e.preventDefault()}
          onClick={() => inputRef.current.click()}
          style={{
            border: "2px dashed #c8baa8", borderRadius: 4, padding: "22px 16px",
            textAlign: "center", cursor: "pointer", background: "#fdf9f4", transition: "all 0.15s",
          }}
          onMouseEnter={e => { e.currentTarget.style.borderColor = "#8b6914"; e.currentTarget.style.background = "#fdf6e8"; }}
          onMouseLeave={e => { e.currentTarget.style.borderColor = "#c8baa8"; e.currentTarget.style.background = "#fdf9f4"; }}
        >
          <div style={{ fontSize: 30, marginBottom: 8 }}>📄</div>
          <div style={{ fontWeight: 700, color: "#2c1810", fontSize: 14 }}>Drop your auction bill PDF here</div>
          <div style={{ color: "#8b7355", fontSize: 12, marginTop: 4 }}>or click to browse — fields will be filled in automatically</div>
          <input ref={inputRef} type="file" accept="application/pdf" style={{ display: "none" }}
            onChange={e => handleFile(e.target.files[0])} />
        </div>
      )}

      {state === "parsing" && (
        <div style={{
          border: "2px dashed #8b6914", borderRadius: 4, padding: "22px 16px",
          textAlign: "center", background: "#fdf6e8",
        }}>
          <div style={{ fontSize: 24, marginBottom: 8, display: "inline-block", animation: "pulse 1.2s ease-in-out infinite" }}>📄</div>
          <div style={{ fontWeight: 700, color: "#8b6914", fontSize: 14 }}>Reading <em>{filename}</em>…</div>
          <div style={{ color: "#8b7355", fontSize: 12, marginTop: 4 }}>Extracting fields from your bill, just a moment</div>
        </div>
      )}

      {state === "done" && (
        <div style={{
          border: "2px solid #1e8449", borderRadius: 4, padding: "12px 16px",
          background: "#eafaf1", display: "flex", alignItems: "center", gap: 12,
        }}>
          <span style={{ fontSize: 20 }}>✅</span>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700, color: "#1e8449", fontSize: 13 }}>Bill parsed — fields pre-filled below</div>
            <div style={{ color: "#5a4535", fontSize: 12 }}>{filename} · Review and edit before saving</div>
          </div>
          <button onClick={() => { setState("idle"); setFilename(""); }} style={{
            background: "none", border: "1px solid #1e844950", borderRadius: 3,
            padding: "4px 10px", fontSize: 11, color: "#1e8449", cursor: "pointer", fontFamily: "inherit"
          }}>Replace PDF</button>
        </div>
      )}

      {state === "error" && (
        <div style={{
          border: "2px solid #c0392b", borderRadius: 4, padding: "12px 16px",
          background: "#fdf0ef", display: "flex", alignItems: "center", gap: 12,
        }}>
          <span style={{ fontSize: 20 }}>⚠️</span>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700, color: "#c0392b", fontSize: 13 }}>Could not parse PDF automatically</div>
            <div style={{ color: "#5a4535", fontSize: 12 }}>Please fill in the fields manually below</div>
          </div>
          <button onClick={() => { setState("idle"); setFilename(""); }} style={{
            background: "none", border: "1px solid #c0392b50", borderRadius: 3,
            padding: "4px 10px", fontSize: 11, color: "#c0392b", cursor: "pointer", fontFamily: "inherit"
          }}>Try again</button>
        </div>
      )}
    </div>
  );
}

// ── Main App ────────────────────────────────────────────────────────────────
export default function AuctionTracker() {
  const [lots, setLots] = useState([]);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [parseError, setParseError] = useState("");
  const [activeId, setActiveId] = useState(null);
  const [activeModal, setActiveModal] = useState(null);
  const [filter, setFilter] = useState("all");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await window.storage.get("auction_lots");
        if (res?.value) setLots(JSON.parse(res.value));
      } catch {}
      setLoaded(true);
    })();
  }, []);

  const persist = async (data) => {
    try { await window.storage.set("auction_lots", JSON.stringify(data)); } catch {}
  };

  const updateLot = (id, updates) => {
    setLots(prev => {
      const next = prev.map(l => l.id === id ? { ...l, ...updates } : l);
      persist(next);
      return next;
    });
  };

  const addLot = () => {
    if (!form.auctionHouse || !form.lots) return;
    const newLot = {
      id: Date.now().toString(),
      ...form,
      status: STATUSES.UNPAID,
      createdAt: new Date().toISOString(),
      paidAt: null,
      deliveryMethod: null,
      receivedAt: null,
    };
    setLots(prev => {
      const next = [newLot, ...prev];
      persist(next);
      return next;
    });
    setForm(EMPTY_FORM);
    setParseError("");
    setShowAdd(false);
  };

  const deleteLot = (id) => {
    setLots(prev => {
      const next = prev.filter(l => l.id !== id);
      persist(next);
      return next;
    });
    setActiveId(null);
    setActiveModal(null);
  };

  const handleParsed = (data) => {
    setParseError("");
    setForm(f => ({ ...f, ...data }));
  };

  const activeLot = lots.find(l => l.id === activeId);
  const filtered = filter === "all" ? lots
    : filter === "active" ? lots.filter(l => l.status !== STATUSES.RECEIVED)
    : lots.filter(l => l.status === filter);

  const counts = { unpaid: lots.filter(l => l.status === STATUSES.UNPAID).length };

  if (!loaded) return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", fontFamily: "Georgia, serif", color: "#8b7355" }}>Loading…</div>
  );

  return (
    <div style={{ minHeight: "100vh", background: "#f7f0e6", fontFamily: "'Crimson Text', Georgia, 'Times New Roman', serif", color: "#2c1810" }}>
      <link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;600;700&family=Crimson+Text:ital,wght@0,400;0,600;1,400&display=swap" rel="stylesheet" />

      {/* Header */}
      <div style={{
        background: "#2c1810", color: "#fdf8f2", padding: "0 32px",
        display: "flex", alignItems: "center", justifyContent: "space-between",
        height: 64, borderBottom: "3px solid #8b6914",
      }}>
        <div>
          <span style={{ fontFamily: "'Playfair Display', serif", fontSize: 20, letterSpacing: "0.02em" }}>Lot Journal</span>
          <span style={{ marginLeft: 12, fontSize: 12, opacity: 0.55, letterSpacing: "0.08em", textTransform: "uppercase" }}>Auction Tracker</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          {counts.unpaid > 0 && (
            <span style={{ background: "#c0392b", color: "white", borderRadius: "20px", padding: "3px 10px", fontSize: 12, fontWeight: 600 }}>
              {counts.unpaid} unpaid
            </span>
          )}
          <button onClick={() => { setShowAdd(true); setForm(EMPTY_FORM); setParseError(""); }}
            style={{ ...btnStyle("primary"), background: "#8b6914", color: "#fdf8f2" }}>
            + Add Purchase
          </button>
        </div>
      </div>

      <div style={{ maxWidth: 900, margin: "0 auto", padding: "32px 24px" }}>
        {/* Filter tabs */}
        <div style={{ display: "flex", gap: 4, marginBottom: 28, borderBottom: "1px solid #d5c9bb" }}>
          {[
            { key: "all", label: "All" }, { key: "active", label: "Active" },
            { key: "unpaid", label: "Unpaid" }, { key: "paid", label: "Paid" },
            { key: "in_transit", label: "In Transit" }, { key: "received", label: "Received" },
          ].map(tab => (
            <button key={tab.key} onClick={() => setFilter(tab.key)} style={{
              background: "none", border: "none", cursor: "pointer", padding: "8px 16px", fontSize: 14,
              color: filter === tab.key ? "#2c1810" : "#8b7355",
              fontWeight: filter === tab.key ? 700 : 400,
              borderBottom: filter === tab.key ? "2px solid #2c1810" : "2px solid transparent",
              marginBottom: -1, fontFamily: "inherit",
            }}>{tab.label}</button>
          ))}
        </div>

        {filtered.length === 0 ? (
          <div style={{ textAlign: "center", padding: "80px 0", color: "#b5a48a", fontStyle: "italic", fontSize: 16 }}>
            {lots.length === 0 ? "No purchases yet. Add your first auction lot above." : "No lots match this filter."}
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {filtered.map(lot => (
              <LotCard key={lot.id} lot={lot} onAction={(modal) => { setActiveId(lot.id); setActiveModal(modal); }} />
            ))}
          </div>
        )}
      </div>

      {/* ── ADD PURCHASE MODAL ── */}
      {showAdd && (
        <Modal title="New Auction Purchase" wide onClose={() => { setShowAdd(false); setForm(EMPTY_FORM); setParseError(""); }}>
          <PdfUploadZone onParsed={handleParsed} onError={setParseError} />
          {parseError && (
            <div style={{ background: "#fdf0ef", border: "1px solid #c0392b30", borderRadius: 3, padding: "8px 12px", marginBottom: 16, fontSize: 13, color: "#c0392b" }}>
              {parseError}
            </div>
          )}
          <div style={{ borderTop: "1px solid #e8ddd0", paddingTop: 20, marginBottom: 4 }}>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#8b7355", marginBottom: 16 }}>
              Details — review and edit as needed
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 16px" }}>
            <Field label="Auction House Name" required>
              <input style={inputStyle} placeholder="e.g. Drouot, Christie's…" value={form.auctionHouse}
                onChange={e => setForm(f => ({ ...f, auctionHouse: e.target.value }))} />
            </Field>
            <Field label="Full Legal Name">
              <input style={inputStyle} placeholder="Full official name (optional)" value={form.auctionHouseFullName}
                onChange={e => setForm(f => ({ ...f, auctionHouseFullName: e.target.value }))} />
            </Field>
            <div style={{ gridColumn: "1 / -1" }}>
              <Field label="Pick-up Address">
                <textarea style={{ ...inputStyle, minHeight: 56, resize: "vertical" }}
                  placeholder="Street, city, postcode…" value={form.pickupAddress}
                  onChange={e => setForm(f => ({ ...f, pickupAddress: e.target.value }))} />
              </Field>
            </div>
            <Field label="Sale Date">
              <input style={inputStyle} type="date" value={form.saleDate}
                onChange={e => setForm(f => ({ ...f, saleDate: e.target.value }))} />
            </Field>
            <Field label="Lot Number(s)" required>
              <input style={inputStyle} placeholder="e.g. 42, 107-109" value={form.lots}
                onChange={e => setForm(f => ({ ...f, lots: e.target.value }))} />
            </Field>
            <div style={{ gridColumn: "1 / -1" }}>
              <Field label="Description">
                <textarea style={{ ...inputStyle, minHeight: 64, resize: "vertical" }}
                  placeholder="Postcards, photographs, misc. notes…" value={form.description}
                  onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />
              </Field>
            </div>
            <Field label="Total Amount">
              <input style={inputStyle} type="number" placeholder="0.00" value={form.totalAmount}
                onChange={e => setForm(f => ({ ...f, totalAmount: e.target.value }))} />
            </Field>
            <Field label="Currency">
              <select style={inputStyle} value={form.currency}
                onChange={e => setForm(f => ({ ...f, currency: e.target.value }))}>
                <option>EUR</option><option>GBP</option><option>USD</option><option>CHF</option>
              </select>
            </Field>
            <div style={{ gridColumn: "1 / -1" }}>
              <Field label="Payment Instructions">
                <textarea style={{ ...inputStyle, minHeight: 80, resize: "vertical" }}
                  placeholder="Bank details, IBAN, BIC, reference, payment portal URL…" value={form.paymentInstructions}
                  onChange={e => setForm(f => ({ ...f, paymentInstructions: e.target.value }))} />
              </Field>
            </div>
            <Field label="Payment Deadline">
              <input style={inputStyle} type="date" value={form.paymentDeadline}
                onChange={e => setForm(f => ({ ...f, paymentDeadline: e.target.value }))} />
            </Field>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 8 }}>
            <button style={btnStyle("secondary")} onClick={() => { setShowAdd(false); setForm(EMPTY_FORM); setParseError(""); }}>Cancel</button>
            <button style={btnStyle("primary")} onClick={addLot} disabled={!form.auctionHouse || !form.lots}>
              Add to Journal
            </button>
          </div>
        </Modal>
      )}

      {/* ── PAYMENT MODAL ── */}
      {activeLot && activeModal === "payment" && (
        <Modal title="Mark as Paid" onClose={() => setActiveModal(null)}>
          <div style={{ background: "#fdf9e3", border: "1px solid #f0d060", borderRadius: 3, padding: "14px 16px", marginBottom: 20, fontSize: 14 }}>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>Payment Instructions</div>
            <div style={{ whiteSpace: "pre-wrap", color: "#5a4535", lineHeight: 1.6 }}>
              {activeLot.paymentInstructions || "No payment instructions recorded."}
            </div>
            {activeLot.totalAmount && (
              <div style={{ marginTop: 10, fontWeight: 700, fontSize: 16, color: "#2c1810" }}>
                Total: {formatCurrency(activeLot.totalAmount, activeLot.currency)}
              </div>
            )}
            {activeLot.paymentDeadline && (
              <div style={{ marginTop: 4, fontSize: 12, color: "#8b7355" }}>
                Deadline: {new Date(activeLot.paymentDeadline).toLocaleDateString("fr-BE", { day: "numeric", month: "long", year: "numeric" })}
              </div>
            )}
          </div>
          <p style={{ fontSize: 14, color: "#5a4535", marginTop: 0 }}>
            Confirm you have sent payment to <strong>{activeLot.auctionHouse}</strong> for lot(s) <strong>{activeLot.lots}</strong>?
          </p>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button style={btnStyle("secondary")} onClick={() => setActiveModal(null)}>Cancel</button>
            <button style={{ ...btnStyle("primary"), background: "#1e8449" }} onClick={() => {
              updateLot(activeLot.id, { status: STATUSES.PAID, paidAt: new Date().toISOString() });
              setActiveModal("delivery_choice");
            }}>Confirm Payment</button>
          </div>
        </Modal>
      )}

      {/* ── DELIVERY CHOICE MODAL ── */}
      {activeLot && activeModal === "delivery_choice" && (
        <Modal title="How will you receive this lot?" onClose={() => setActiveModal(null)}>
          <p style={{ fontSize: 14, color: "#5a4535", marginBottom: 24 }}>
            Payment confirmed for <strong>{activeLot.auctionHouse}</strong> — lot(s) <strong>{activeLot.lots}</strong>.
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            {[
              { method: "pickup", emoji: "🏛️", label: "Pick Up In Person", sub: "I'll collect from the auction house", status: STATUSES.AWAITING_DELIVERY },
              { method: "shipping", emoji: "📦", label: "Ship to Me", sub: "Arrange delivery to my address", status: STATUSES.IN_TRANSIT },
            ].map(opt => (
              <button key={opt.method} onClick={() => {
                updateLot(activeLot.id, { status: opt.status, deliveryMethod: opt.method });
                setActiveModal(null);
              }} style={{
                padding: "20px 16px", border: "2px solid #d5c9bb", borderRadius: 4,
                background: "#fffdf9", cursor: "pointer", textAlign: "center", fontFamily: "inherit",
              }}
                onMouseEnter={e => { e.currentTarget.style.borderColor = "#2c1810"; e.currentTarget.style.background = "#fdf8f2"; }}
                onMouseLeave={e => { e.currentTarget.style.borderColor = "#d5c9bb"; e.currentTarget.style.background = "#fffdf9"; }}
              >
                <div style={{ fontSize: 28, marginBottom: 8 }}>{opt.emoji}</div>
                <div style={{ fontWeight: 700, fontSize: 15, color: "#2c1810" }}>{opt.label}</div>
                <div style={{ fontSize: 12, color: "#8b7355", marginTop: 4 }}>{opt.sub}</div>
              </button>
            ))}
          </div>
        </Modal>
      )}

      {/* ── CONFIRM PICKUP MODAL ── */}
      {activeLot && activeModal === "confirm_pickup" && (
        <Modal title="Confirm Collection" onClose={() => setActiveModal(null)}>
          {activeLot.pickupAddress && (
            <div style={{ background: "#eaf4fb", border: "1px solid #aed6f170", borderRadius: 3, padding: "10px 14px", marginBottom: 16, fontSize: 13, color: "#1a5276" }}>
              <strong>Pick-up address:</strong><br />
              <span style={{ whiteSpace: "pre-wrap" }}>📍 {activeLot.pickupAddress}</span>
            </div>
          )}
          <p style={{ fontSize: 14, color: "#5a4535" }}>
            Confirm you have collected lot(s) <strong>{activeLot.lots}</strong> from <strong>{activeLot.auctionHouse}</strong> in person?
          </p>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button style={btnStyle("secondary")} onClick={() => setActiveModal(null)}>Not Yet</button>
            <button style={{ ...btnStyle("primary"), background: "#6c3483" }} onClick={() => {
              updateLot(activeLot.id, { status: STATUSES.RECEIVED, receivedAt: new Date().toISOString() });
              setActiveModal(null);
            }}>Yes, Collected</button>
          </div>
        </Modal>
      )}

      {/* ── CONFIRM RECEIVED MODAL ── */}
      {activeLot && activeModal === "confirm_received" && (
        <Modal title="Confirm Receipt" onClose={() => setActiveModal(null)}>
          <p style={{ fontSize: 14, color: "#5a4535" }}>
            Confirm you have received lot(s) <strong>{activeLot.lots}</strong> from <strong>{activeLot.auctionHouse}</strong> by post/courier?
          </p>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button style={btnStyle("secondary")} onClick={() => setActiveModal(null)}>Not Yet</button>
            <button style={{ ...btnStyle("primary"), background: "#1a5276" }} onClick={() => {
              updateLot(activeLot.id, { status: STATUSES.RECEIVED, receivedAt: new Date().toISOString() });
              setActiveModal(null);
            }}>Yes, Received</button>
          </div>
        </Modal>
      )}

      {/* ── DELETE CONFIRM MODAL ── */}
      {activeLot && activeModal === "delete_confirm" && (
        <Modal title="Delete Entry" onClose={() => setActiveModal(null)}>
          <p style={{ fontSize: 14, color: "#5a4535" }}>
            Permanently delete the entry for lot(s) <strong>{activeLot.lots}</strong> at <strong>{activeLot.auctionHouse}</strong>? This cannot be undone.
          </p>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button style={btnStyle("secondary")} onClick={() => setActiveModal(null)}>Cancel</button>
            <button style={{ ...btnStyle("primary"), background: "#c0392b" }} onClick={() => deleteLot(activeLot.id)}>Delete</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ── Lot Card ────────────────────────────────────────────────────────────────
function LotCard({ lot, onAction }) {
  const [expanded, setExpanded] = useState(false);

  const nextAction = () => {
    if (lot.status === STATUSES.UNPAID)            return { label: "Mark as Paid",      modal: "payment",          color: "#c0392b" };
    if (lot.status === STATUSES.PAID)              return { label: "Choose Delivery",    modal: "delivery_choice",  color: "#1a5276" };
    if (lot.status === STATUSES.AWAITING_DELIVERY) return { label: "Confirm Collection", modal: "confirm_pickup",   color: "#6c3483" };
    if (lot.status === STATUSES.IN_TRANSIT)        return { label: "Confirm Receipt",    modal: "confirm_received", color: "#1a5276" };
    return null;
  };

  const action = nextAction();
  const isOverdue = lot.paymentDeadline && lot.status === STATUSES.UNPAID && new Date(lot.paymentDeadline) < new Date();

  return (
    <div style={{
      background: "#fffdf9", border: "1px solid #e0d5c5",
      borderLeft: `4px solid ${STATUS_META[lot.status]?.color || "#8b7355"}`,
      borderRadius: "0 4px 4px 0", boxShadow: "0 1px 4px rgba(44,24,16,0.06)",
    }}>
      <div style={{ padding: "14px 18px", display: "flex", alignItems: "flex-start", gap: 16, cursor: "pointer" }}
        onClick={() => setExpanded(e => !e)}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span style={{ fontFamily: "'Playfair Display', serif", fontWeight: 700, fontSize: 16, color: "#2c1810" }}>
              {lot.auctionHouse}
            </span>
            <span style={{ fontSize: 13, color: "#8b7355" }}>· Lot {lot.lots}</span>
            {lot.saleDate && (
              <span style={{ fontSize: 12, color: "#b5a48a" }}>
                {new Date(lot.saleDate).toLocaleDateString("fr-BE", { day: "numeric", month: "short", year: "numeric" })}
              </span>
            )}
            {isOverdue && (
              <span style={{ background: "#fdf0ef", color: "#c0392b", border: "1px solid #c0392b40", borderRadius: 20, padding: "2px 8px", fontSize: 11, fontWeight: 700 }}>OVERDUE</span>
            )}
          </div>
          {lot.description && (
            <div style={{ fontSize: 13, color: "#7a6050", marginTop: 4, fontStyle: "italic", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: expanded ? "normal" : "nowrap" }}>
              {lot.description}
            </div>
          )}
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8, flexWrap: "wrap" }}>
            <Badge status={lot.status} />
            {lot.deliveryMethod && (
              <span style={{ fontSize: 12, color: "#8b7355" }}>
                {lot.deliveryMethod === "pickup" ? "🏛️ Pickup" : "📦 Shipping"}
              </span>
            )}
            {lot.totalAmount && (
              <span style={{ fontSize: 13, fontWeight: 700, color: "#2c1810" }}>
                {formatCurrency(lot.totalAmount, lot.currency)}
              </span>
            )}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexShrink: 0 }}>
          {action && (
            <button onClick={e => { e.stopPropagation(); onAction(action.modal); }} style={{
              ...btnStyle("primary"), background: action.color, fontSize: 12, padding: "7px 14px",
            }}>{action.label}</button>
          )}
          <span style={{ color: "#b5a48a", fontSize: 18, userSelect: "none" }}>{expanded ? "▲" : "▼"}</span>
        </div>
      </div>

      {expanded && (
        <div style={{ borderTop: "1px solid #e0d5c5", padding: "14px 18px", background: "#fdf8f2" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: "10px 24px", fontSize: 13 }}>
            {lot.auctionHouseFullName && <Detail label="Full Legal Name" value={lot.auctionHouseFullName} />}
            <Detail label="Payment Deadline" value={lot.paymentDeadline
              ? new Date(lot.paymentDeadline).toLocaleDateString("fr-BE", { day: "numeric", month: "long", year: "numeric" }) : "—"} />
            <Detail label="Paid On" value={lot.paidAt
              ? new Date(lot.paidAt).toLocaleDateString("fr-BE", { day: "numeric", month: "long", year: "numeric" }) : "—"} />
            <Detail label="Received On" value={lot.receivedAt
              ? new Date(lot.receivedAt).toLocaleDateString("fr-BE", { day: "numeric", month: "long", year: "numeric" }) : "—"} />
            <Detail label="Delivery" value={lot.deliveryMethod ? (lot.deliveryMethod === "pickup" ? "In-person pickup" : "Shipped") : "—"} />
          </div>
          {lot.pickupAddress && (
            <div style={{ marginTop: 12 }}>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#8b7355", marginBottom: 4 }}>Pick-up Address</div>
              <div style={{ fontSize: 13, color: "#5a4535", background: "#eaf4fb", padding: "10px 12px", borderRadius: 3, border: "1px solid #aed6f170", whiteSpace: "pre-wrap", lineHeight: 1.6 }}>
                📍 {lot.pickupAddress}
              </div>
            </div>
          )}
          {lot.paymentInstructions && (
            <div style={{ marginTop: 12 }}>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#8b7355", marginBottom: 4 }}>Payment Instructions</div>
              <div style={{ fontSize: 13, color: "#5a4535", background: "#fdf9e3", padding: "10px 12px", borderRadius: 3, border: "1px solid #e8d88070", whiteSpace: "pre-wrap", lineHeight: 1.6 }}>
                {lot.paymentInstructions}
              </div>
            </div>
          )}
          <div style={{ marginTop: 14, display: "flex", justifyContent: "flex-end" }}>
            <button onClick={() => onAction("delete_confirm")} style={{
              background: "none", border: "1px solid #e0d5c5", borderRadius: 3,
              padding: "5px 12px", fontSize: 12, color: "#c0392b", cursor: "pointer", fontFamily: "inherit"
            }}>Delete entry</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Detail({ label, value }) {
  return (
    <div>
      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase", color: "#8b7355" }}>{label}</div>
      <div style={{ color: "#2c1810", marginTop: 2 }}>{value}</div>
    </div>
  );
}