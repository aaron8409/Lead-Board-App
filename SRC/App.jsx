import React, { useState, useEffect, useMemo } from "react";
import { Phone, Mail, Plus, Clock, X, ChevronDown, Car, Wrench, Users, Repeat, Globe, MapPin, PhoneCall, Star, Check, AlertTriangle, MessageCircle, Image as ImageIcon } from "lucide-react";

const SOURCES = [
  { id: "AutoFi", label: "AutoFi", icon: Globe },
  { id: "AutoTrader", label: "AutoTrader", icon: Globe },
  { id: "Lot Up", label: "Lot Up", icon: MapPin },
  { id: "Phone Up", label: "Phone Up", icon: PhoneCall },
  { id: "Service Lane", label: "Service Lane", icon: Wrench },
  { id: "Referral", label: "Referral", icon: Star },
  { id: "Repeat Customer", label: "Repeat Customer", icon: Repeat },
];

const TEMPLATES = [
  {
    id: "new-inquiry",
    label: "New Inquiry",
    subject: "Following up on your inquiry",
    body: (lead) => `Hi ${lead.name.split(" ")[0]}, thanks for reaching out about the vehicle you saw on ${lead.source}. I'd love to help you find the right fit — when's a good time to connect?`,
  },
  {
    id: "follow-up",
    label: "Follow-Up",
    subject: "Checking in",
    body: (lead) => `Hi ${lead.name.split(" ")[0]}, just checking in — still happy to answer any questions or set up a test drive whenever works for you.`,
  },
  {
    id: "appointment",
    label: "Appointment Reminder",
    subject: "See you soon",
    body: (lead) => `Hi ${lead.name.split(" ")[0]}, looking forward to seeing you for your appointment. Let me know if anything changes on your end!`,
  },
  {
    id: "missed-you",
    label: "Missed You",
    subject: "Sorry we missed you",
    body: (lead) => `Hi ${lead.name.split(" ")[0]}, sorry we missed each other! Whenever you get a chance, give me a call or text back and I'll get you taken care of.`,
  },
  {
    id: "service-reminder",
    label: "Service Reminder",
    subject: "Time for your next service",
    body: (lead) => `Hi ${lead.name.split(" ")[0]}, it looks like you're about due for your next service visit. Want me to get you scheduled?`,
  },
];

const STAGES = [
  "New",
  "Contacted",
  "Appointment Set",
  "Showed",
  "Negotiating",
  "Sold / Delivered",
  "Owner (Service & Repeat)",
];

const STORAGE_KEY = "leads-v1";
const WISHLIST_KEY = "wishlist-v1";
const INVENTORY_KEY = "inventory-v1";

// Screenshot import calls Claude through a Netlify Function that holds your API key
// server-side. Set ANTHROPIC_API_KEY in Netlify's environment variables to enable it.
const SCREENSHOT_IMPORT_ENABLED = true;
// Suggested contact cadence for an active (pre-sale) lead: how many touches,
// which channel, and how many days after the lead first came in each one should happen.
// Grounded in widely-cited dealership/sales follow-up benchmarks (RAIN Group, Velocify,
// DealerRefresh dealer cadences, Kixie) — most converge on 6-8+ touches, first contact
// within minutes, mixing call/text/email over roughly a 3-week window. No single
// publicly-verifiable NADA document spells out an exact numbered sequence, so treat this
// as an evidence-based industry default, not an official NADA rule — adjust the DAY
// offsets below to match your own dealership's policy if it differs.
const CADENCE = [
  { touch: 1, day: 0, channel: "Call", note: "First contact — call within minutes of the lead coming in." },
  { touch: 2, day: 0.2, channel: "Text", note: "No answer on the call — send a text same day." },
  { touch: 3, day: 1, channel: "Email", note: "Next-day email with more detail." },
  { touch: 4, day: 3, channel: "Call", note: "Second call attempt." },
  { touch: 5, day: 5, channel: "Text", note: "Text check-in." },
  { touch: 6, day: 8, channel: "Email", note: "Email with new info or inventory update." },
  { touch: 7, day: 12, channel: "Call", note: "Call before the 2-week mark." },
  { touch: 8, day: 21, channel: "Email", note: "\"Breakup\" email — last scheduled touch." },
];

const CHANNEL_META = {
  Call: { icon: Phone, color: "#2E5266" },
  Text: { icon: MessageCircle, color: "#3C8558" },
  Email: { icon: Mail, color: "#B7790A" },
};

function ordinal(n) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// Returns the next suggested touch for an active, pre-sale lead based on how many
// contact attempts (notes) have been logged so far, or null if the cadence is
// complete, the lead isn't active, or it's already in the post-sale Owner stage.
function getSuggestedTouch(lead) {
  if (lead.status !== "Active") return null;
  if (lead.stage === "Owner (Service & Repeat)" || lead.stage === "Sold / Delivered") return null;
  const touchesMade = lead.notes ? lead.notes.length : 0;
  if (touchesMade >= CADENCE.length) return null;
  const step = CADENCE[touchesMade];
  const dueDate = new Date(new Date(lead.createdAt).getTime() + step.day * 24 * 3600 * 1000);
  return { ...step, dueDate: dueDate.toISOString() };
}

function uid() {
  return Math.random().toString(36).slice(2, 10);
}

function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function fmtDateTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

// Checks one newly-logged vehicle (trade-in or auction unit) against every open
// wishlist entry. A match requires the same make, an overlapping model name, and —
// only where the customer specified them — the vehicle to fall within their year
// range, max price, and max mileage.
function findWishlistMatches(vehicle, wishlist) {
  const norm = (s) => (s || "").trim().toLowerCase();
  return wishlist.filter((w) => {
    if (w.status !== "Open") return false;
    if (norm(w.make) !== norm(vehicle.make)) return false;
    const wModel = norm(w.model);
    const vModel = norm(vehicle.model);
    if (wModel && vModel && !vModel.includes(wModel) && !wModel.includes(vModel)) return false;
    if (w.yearMin && vehicle.year && Number(vehicle.year) < Number(w.yearMin)) return false;
    if (w.yearMax && vehicle.year && Number(vehicle.year) > Number(w.yearMax)) return false;
    if (w.maxPrice && vehicle.price && Number(vehicle.price) > Number(w.maxPrice)) return false;
    if (w.maxMileage && vehicle.mileage && Number(vehicle.mileage) > Number(w.maxMileage)) return false;
    return true;
  });
}

function urgency(lead) {
  if (lead.status === "Lost" || lead.status === "Archived") return "none";
  if (!lead.nextFollowUp) return "unscheduled";
  const now = new Date();
  const due = new Date(lead.nextFollowUp);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (due < startOfToday) return "overdue";
  if (due >= startOfToday && due < endOfToday) return "today";
  return "upcoming";
}

const URGENCY_META = {
  overdue: { label: "Overdue", color: "#C0392B", bg: "#FBEAE8" },
  today: { label: "Due Today", color: "#B7790A", bg: "#FCF2DC" },
  upcoming: { label: "Upcoming", color: "#2E5266", bg: "#E8EEF1" },
  unscheduled: { label: "Not Scheduled", color: "#6B7280", bg: "#EEF0EF" },
  none: { label: "", color: "#6B7280", bg: "#EEF0EF" },
};

function seedLeads() {
  const now = Date.now();
  const hrs = (h) => new Date(now + h * 3600 * 1000).toISOString();
  return [
    { id: uid(), name: "Marcus Webb", phone: "(555) 812-3391", email: "marcus.webb@email.com", source: "AutoTrader", stage: "New", status: "Active", createdAt: hrs(-2), lastContact: null, nextFollowUp: hrs(-3), notes: [{ ts: hrs(-2), text: "Inquired on 2022 F-150 listing." }] },
    { id: uid(), name: "Dana Ihrig", phone: "(555) 402-7710", email: "dana.i@email.com", source: "Phone Up", stage: "Contacted", status: "Active", createdAt: hrs(-26), lastContact: hrs(-24), nextFollowUp: hrs(1), notes: [{ ts: hrs(-24), text: "Called about trade-in value on her Civic." }] },
    { id: uid(), name: "Priya Chandra", phone: "(555) 990-2214", email: "", source: "Lot Up", stage: "Appointment Set", status: "Active", createdAt: hrs(-50), lastContact: hrs(-4), nextFollowUp: hrs(20), notes: [{ ts: hrs(-4), text: "Test drive booked Saturday 11am, wants the RAV4 hybrid." }] },
    { id: uid(), name: "Tom Aldrich", phone: "(555) 224-8871", email: "t.aldrich@email.com", source: "Service Lane", stage: "New", status: "Active", createdAt: hrs(-5), lastContact: null, nextFollowUp: hrs(-1), notes: [{ ts: hrs(-5), text: "In for 30k service, mentioned lease is up in 2 months." }] },
    { id: uid(), name: "Renee Salas", phone: "(555) 771-0038", email: "renee.salas@email.com", source: "Referral", stage: "Negotiating", status: "Active", createdAt: hrs(-100), lastContact: hrs(-20), nextFollowUp: hrs(4), notes: [{ ts: hrs(-20), text: "Referred by J. Ramos. Comparing numbers on Tucson vs Sportage." }] },
    { id: uid(), name: "J. Ramos", phone: "(555) 118-5522", email: "jramos@email.com", source: "Repeat Customer", stage: "Owner (Service & Repeat)", status: "Active", createdAt: hrs(-4000), lastContact: hrs(-200), nextFollowUp: hrs(200), notes: [{ ts: hrs(-200), text: "Sold 2021 Sorento. Check in before next service interval." }] },
  ];
}

function Avatar({ name }) {
  const initials = name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <div style={{ width: 34, height: 34, borderRadius: 4, background: "#1B1F23", color: "#EEF1F0", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, fontWeight: 600, flexShrink: 0 }}>
      {initials}
    </div>
  );
}

function SourceTag({ source }) {
  const meta = SOURCES.find((s) => s.id === source);
  const Icon = meta ? meta.icon : Globe;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, letterSpacing: 0.3, textTransform: "uppercase", color: "#5B6660", fontFamily: "'IBM Plex Mono', monospace" }}>
      <Icon size={11} strokeWidth={2} /> {source}
    </span>
  );
}

function Odometer({ value, label, color }) {
  const digits = String(value).padStart(2, "0").split("");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", gap: 2 }}>
        {digits.map((d, i) => (
          <div key={i} style={{ width: 22, height: 30, background: "#1B1F23", borderRadius: 3, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'IBM Plex Mono', monospace", fontSize: 18, fontWeight: 600, color: color || "#EEF1F0" }}>
            {d}
          </div>
        ))}
      </div>
      <span style={{ fontSize: 10, textTransform: "uppercase", letterSpacing: 0.8, color: "#5B6660", fontFamily: "'IBM Plex Mono', monospace" }}>{label}</span>
    </div>
  );
}

function LeadCard({ lead, onOpen, onDelete }) {
  const u = urgency(lead);
  const meta = URGENCY_META[u];
  const suggestion = getSuggestedTouch(lead);
  const ChannelIcon = suggestion ? CHANNEL_META[suggestion.channel].icon : null;

  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startRef = React.useRef({ x: 0, baseX: 0 });
  const DELETE_WIDTH = 84;

  const clamp = (v) => Math.min(0, Math.max(-DELETE_WIDTH, v));

  const onTouchStart = (e) => {
    startRef.current = { x: e.touches[0].clientX, baseX: dragX };
    setDragging(true);
  };
  const onTouchMove = (e) => {
    const delta = e.touches[0].clientX - startRef.current.x;
    setDragX(clamp(startRef.current.baseX + delta));
  };
  const onTouchEnd = () => {
    setDragging(false);
    setDragX((x) => (x < -DELETE_WIDTH / 2 ? -DELETE_WIDTH : 0));
  };

  const handleCardClick = () => {
    if (dragX !== 0) {
      setDragX(0);
      return;
    }
    onOpen(lead);
  };

  return (
    <div style={{ position: "relative", marginBottom: 8, borderRadius: 6, overflow: "hidden" }}>
      <button
        onClick={() => onDelete(lead.id)}
        style={{
          position: "absolute", top: 0, right: 0, bottom: 0, width: DELETE_WIDTH,
          background: "#C0392B", color: "#FFF", border: "none", cursor: "pointer",
          fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, textTransform: "uppercase", letterSpacing: 0.4,
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4,
        }}
      >
        <X size={16} />
        Delete
      </button>
      <button
        onClick={handleCardClick}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        style={{
          display: "flex", gap: 10, width: "100%", textAlign: "left", background: "#FFFFFF",
          border: "1px solid #D8DCDA", borderLeft: `4px solid ${meta.color}`, borderRadius: 6,
          padding: "10px 12px", cursor: "pointer", fontFamily: "'IBM Plex Sans', sans-serif",
          transform: `translateX(${dragX}px)`, transition: dragging ? "none" : "transform 0.2s ease", position: "relative",
        }}
      >
        <Avatar name={lead.name} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
            <span style={{ fontWeight: 600, fontSize: 14, color: "#1B1F23" }}>{lead.name}</span>
            <span style={{ fontSize: 11, fontFamily: "'IBM Plex Mono', monospace", color: meta.color, fontWeight: 600, whiteSpace: "nowrap" }}>
              {lead.nextFollowUp ? fmtDateTime(lead.nextFollowUp) : "unscheduled"}
            </span>
          </div>
          <div style={{ marginTop: 2 }}><SourceTag source={lead.source} /></div>
          <div style={{ fontSize: 12, color: "#3A423E", marginTop: 4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {lead.notes.length ? lead.notes[lead.notes.length - 1].text : "No notes yet."}
          </div>
          {suggestion && (
            <div style={{ display: "inline-flex", alignItems: "center", gap: 4, marginTop: 6, padding: "2px 8px", borderRadius: 10, background: `${CHANNEL_META[suggestion.channel].color}1A`, color: CHANNEL_META[suggestion.channel].color, fontSize: 10, fontFamily: "'IBM Plex Mono', monospace", textTransform: "uppercase", letterSpacing: 0.3 }}>
              <ChannelIcon size={10} /> {ordinal(suggestion.touch)} touch · {suggestion.channel}
            </div>
          )}
        </div>
      </button>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label style={{ display: "block", marginBottom: 12 }}>
      <span style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.5, color: "#5B6660", fontFamily: "'IBM Plex Mono', monospace", display: "block", marginBottom: 4 }}>{label}</span>
      {children}
    </label>
  );
}

const inputStyle = {
  width: "100%", padding: "8px 10px", border: "1px solid #D8DCDA", borderRadius: 4,
  fontFamily: "'IBM Plex Sans', sans-serif", fontSize: 14, color: "#1B1F23", boxSizing: "border-box",
};

function AddLeadModal({ onClose, onAdd }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [source, setSource] = useState(SOURCES[0].id);
  const [note, setNote] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState("");
  const [imported, setImported] = useState(false);

  const fileToBase64 = (file) =>
    new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result.split(",")[1]);
      r.onerror = () => reject(new Error("Could not read file"));
      r.readAsDataURL(file);
    });

  const handleScreenshot = async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    setExtracting(true);
    setExtractError("");
    setImported(false);
    try {
      const base64 = await fileToBase64(file);
      const mediaType = file.type || "image/png";
      const sourceList = SOURCES.map((s) => s.id);
      const res = await fetch("/.netlify/functions/extract-lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64: base64, mediaType, sourceList }),
      });
      const parsed = await res.json();
      if (!res.ok) throw new Error(parsed.error || "Extraction failed");
      if (parsed.name) setName(parsed.name);
      if (parsed.phone) setPhone(parsed.phone);
      if (parsed.email) setEmail(parsed.email);
      if (parsed.source && SOURCES.some((s) => s.id === parsed.source)) setSource(parsed.source);
      if (parsed.note) setNote(parsed.note);
      setImported(true);
    } catch (err) {
      setExtractError("Couldn't read that screenshot — go ahead and fill it in below.");
    } finally {
      setExtracting(false);
      e.target.value = "";
    }
  };

  const submit = () => {
    if (!name.trim() || !phone.trim()) return;
    const now = new Date().toISOString();
    onAdd({
      id: uid(), name: name.trim(), phone: phone.trim(), email: email.trim(),
      source, stage: source === "Service Lane" ? "New" : "New", status: "Active",
      createdAt: now, lastContact: null,
      nextFollowUp: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      notes: note.trim() ? [{ ts: now, text: note.trim() }] : [],
    });
    onClose();
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(27,31,35,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 16 }} onClick={onClose}>
      <div style={{ background: "#FFFFFF", borderRadius: 8, padding: 24, width: 420, maxWidth: "100%", maxHeight: "90vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h2 style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: 22, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, margin: 0, color: "#1B1F23" }}>New Lead</h2>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", color: "#5B6660" }}><X size={20} /></button>
        </div>

        {SCREENSHOT_IMPORT_ENABLED && (
          <>
            <label style={{
              display: "flex", alignItems: "center", justifyContent: "center", gap: 8, width: "100%",
              padding: "12px 0", border: "1px dashed #2E5266", borderRadius: 6, background: "#E8EEF1",
              color: "#2E5266", fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, textTransform: "uppercase",
              letterSpacing: 0.4, cursor: "pointer", marginBottom: 8, boxSizing: "border-box",
            }}>
              <ImageIcon size={15} />
              {extracting ? "Reading screenshot…" : "Import From Screenshot"}
              <input type="file" accept="image/*" onChange={handleScreenshot} style={{ display: "none" }} disabled={extracting} />
            </label>
            {imported && <div style={{ fontSize: 12, color: "#3C8558", marginBottom: 12, fontFamily: "'IBM Plex Mono', monospace" }}>Pulled in below — check it over before adding.</div>}
            {extractError && <div style={{ fontSize: 12, color: "#C0392B", marginBottom: 12, fontFamily: "'IBM Plex Mono', monospace" }}>{extractError}</div>}
          </>
        )}

        <Field label="Name"><input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" /></Field>
        <Field label="Phone"><input style={inputStyle} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(555) 555-5555" /></Field>
        <Field label="Email (optional)"><input style={inputStyle} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@email.com" /></Field>
        <Field label="Source">
          <select style={inputStyle} value={source} onChange={(e) => setSource(e.target.value)}>
            {SOURCES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </Field>
        <Field label="Note (optional)"><textarea style={{ ...inputStyle, minHeight: 60, resize: "vertical" }} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What do they want, what did they ask..." /></Field>
        <button onClick={submit} style={{ width: "100%", padding: "10px 0", background: "#1B1F23", color: "#EEF1F0", border: "none", borderRadius: 4, fontFamily: "'IBM Plex Mono', monospace", fontSize: 13, textTransform: "uppercase", letterSpacing: 0.5, cursor: "pointer", marginTop: 4 }}>
          Add to Board
        </button>
      </div>
    </div>
  );
}

function AddWishlistModal({ onClose, onAdd }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [source, setSource] = useState(SOURCES[0].id);
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [yearMin, setYearMin] = useState("");
  const [yearMax, setYearMax] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [maxMileage, setMaxMileage] = useState("");
  const [notes, setNotes] = useState("");

  const submit = () => {
    if (!name.trim() || !phone.trim() || !make.trim() || !model.trim()) return;
    onAdd({
      id: uid(), name: name.trim(), phone: phone.trim(), source,
      make: make.trim(), model: model.trim(),
      yearMin: yearMin ? Number(yearMin) : null, yearMax: yearMax ? Number(yearMax) : null,
      maxPrice: maxPrice ? Number(maxPrice) : null, maxMileage: maxMileage ? Number(maxMileage) : null,
      notes: notes.trim(), status: "Open", matchedVehicle: null, createdAt: new Date().toISOString(),
    });
    onClose();
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(27,31,35,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 16 }} onClick={onClose}>
      <div style={{ background: "#FFFFFF", borderRadius: 8, padding: 24, width: 420, maxWidth: "100%", maxHeight: "90vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h2 style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: 22, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, margin: 0, color: "#1B1F23" }}>Wishlist Entry</h2>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", color: "#5B6660" }}><X size={20} /></button>
        </div>
        <Field label="Customer Name"><input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" /></Field>
        <Field label="Phone"><input style={inputStyle} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(555) 555-5555" /></Field>
        <Field label="How They Reached You">
          <select style={inputStyle} value={source} onChange={(e) => setSource(e.target.value)}>
            {SOURCES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </Field>
        <div style={{ display: "flex", gap: 10 }}>
          <div style={{ flex: 1 }}><Field label="Make"><input style={inputStyle} value={make} onChange={(e) => setMake(e.target.value)} placeholder="Toyota" /></Field></div>
          <div style={{ flex: 1 }}><Field label="Model"><input style={inputStyle} value={model} onChange={(e) => setModel(e.target.value)} placeholder="Tacoma" /></Field></div>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <div style={{ flex: 1 }}><Field label="Year From (optional)"><input style={inputStyle} type="number" value={yearMin} onChange={(e) => setYearMin(e.target.value)} placeholder="2018" /></Field></div>
          <div style={{ flex: 1 }}><Field label="Year To (optional)"><input style={inputStyle} type="number" value={yearMax} onChange={(e) => setYearMax(e.target.value)} placeholder="2024" /></Field></div>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <div style={{ flex: 1 }}><Field label="Max Price (optional)"><input style={inputStyle} type="number" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} placeholder="35000" /></Field></div>
          <div style={{ flex: 1 }}><Field label="Max Mileage (optional)"><input style={inputStyle} type="number" value={maxMileage} onChange={(e) => setMaxMileage(e.target.value)} placeholder="60000" /></Field></div>
        </div>
        <Field label="Notes (optional)"><textarea style={{ ...inputStyle, minHeight: 50, resize: "vertical" }} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Color preference, trim, must-haves..." /></Field>
        <button onClick={submit} style={{ width: "100%", padding: "10px 0", background: "#1B1F23", color: "#EEF1F0", border: "none", borderRadius: 4, fontFamily: "'IBM Plex Mono', monospace", fontSize: 13, textTransform: "uppercase", letterSpacing: 0.5, cursor: "pointer", marginTop: 4 }}>
          Add To Wishlist
        </button>
      </div>
    </div>
  );
}

function AddVehicleModal({ onClose, onAdd }) {
  const [year, setYear] = useState("");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [trim, setTrim] = useState("");
  const [color, setColor] = useState("");
  const [price, setPrice] = useState("");
  const [mileage, setMileage] = useState("");
  const [source, setSource] = useState("Trade-In");
  const [notes, setNotes] = useState("");

  const submit = () => {
    if (!make.trim() || !model.trim()) return;
    onAdd({
      id: uid(), year: year ? Number(year) : null, make: make.trim(), model: model.trim(),
      trim: trim.trim(), color: color.trim(), price: price ? Number(price) : null,
      mileage: mileage ? Number(mileage) : null, source, notes: notes.trim(),
      addedAt: new Date().toISOString(),
    });
    onClose();
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(27,31,35,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 16 }} onClick={onClose}>
      <div style={{ background: "#FFFFFF", borderRadius: 8, padding: 24, width: 420, maxWidth: "100%", maxHeight: "90vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h2 style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: 22, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, margin: 0, color: "#1B1F23" }}>Log New Vehicle</h2>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", color: "#5B6660" }}><X size={20} /></button>
        </div>
        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <button onClick={() => setSource("Trade-In")} style={{ flex: 1, padding: "6px 0", borderRadius: 4, border: source === "Trade-In" ? "1px solid #1B1F23" : "1px solid #D8DCDA", background: source === "Trade-In" ? "#1B1F23" : "#FFF", color: source === "Trade-In" ? "#EEF1F0" : "#5B6660", fontSize: 11, textTransform: "uppercase", letterSpacing: 0.5, cursor: "pointer", fontFamily: "'IBM Plex Mono', monospace" }}>Trade-In</button>
          <button onClick={() => setSource("Auction")} style={{ flex: 1, padding: "6px 0", borderRadius: 4, border: source === "Auction" ? "1px solid #1B1F23" : "1px solid #D8DCDA", background: source === "Auction" ? "#1B1F23" : "#FFF", color: source === "Auction" ? "#EEF1F0" : "#5B6660", fontSize: 11, textTransform: "uppercase", letterSpacing: 0.5, cursor: "pointer", fontFamily: "'IBM Plex Mono', monospace" }}>Auction</button>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <div style={{ width: 90 }}><Field label="Year"><input style={inputStyle} type="number" value={year} onChange={(e) => setYear(e.target.value)} placeholder="2021" /></Field></div>
          <div style={{ flex: 1 }}><Field label="Make"><input style={inputStyle} value={make} onChange={(e) => setMake(e.target.value)} placeholder="Toyota" /></Field></div>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <div style={{ flex: 1 }}><Field label="Model"><input style={inputStyle} value={model} onChange={(e) => setModel(e.target.value)} placeholder="Tacoma" /></Field></div>
          <div style={{ flex: 1 }}><Field label="Trim (optional)"><input style={inputStyle} value={trim} onChange={(e) => setTrim(e.target.value)} placeholder="TRD Off-Road" /></Field></div>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <div style={{ flex: 1 }}><Field label="Color (optional)"><input style={inputStyle} value={color} onChange={(e) => setColor(e.target.value)} placeholder="Black" /></Field></div>
          <div style={{ flex: 1 }}><Field label="Price"><input style={inputStyle} type="number" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="32995" /></Field></div>
        </div>
        <Field label="Mileage (optional)"><input style={inputStyle} type="number" value={mileage} onChange={(e) => setMileage(e.target.value)} placeholder="41000" /></Field>
        <Field label="Notes (optional)"><textarea style={{ ...inputStyle, minHeight: 50, resize: "vertical" }} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Condition, stock #..." /></Field>
        <button onClick={submit} style={{ width: "100%", padding: "10px 0", background: "#1B1F23", color: "#EEF1F0", border: "none", borderRadius: 4, fontFamily: "'IBM Plex Mono', monospace", fontSize: 13, textTransform: "uppercase", letterSpacing: 0.5, cursor: "pointer", marginTop: 4 }}>
          Log Vehicle &amp; Check Matches
        </button>
      </div>
    </div>
  );
}

function WishlistCard({ entry, onDelete, onClose }) {
  const isMatched = entry.status === "Matched";
  const mv = entry.matchedVehicle;
  return (
    <div style={{
      background: "#FFFFFF", border: `1px solid ${isMatched ? "#3C8558" : "#D8DCDA"}`,
      borderLeft: `4px solid ${isMatched ? "#3C8558" : "#2E5266"}`, borderRadius: 6,
      padding: "10px 12px", marginBottom: 8, fontFamily: "'IBM Plex Sans', sans-serif",
    }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
        <div>
          <span style={{ fontWeight: 600, fontSize: 14, color: "#1B1F23" }}>{entry.name}</span>
          <div style={{ fontSize: 11, color: "#5B6660", fontFamily: "'IBM Plex Mono', monospace" }}>{entry.phone}</div>
        </div>
        <button onClick={() => onDelete(entry.id)} style={{ background: "none", border: "none", cursor: "pointer", color: "#9CA3AF" }}><X size={16} /></button>
      </div>
      <div style={{ fontSize: 13, color: "#1B1F23", marginTop: 6 }}>
        Wants: <strong>{[entry.yearMin, entry.yearMax].filter(Boolean).join("–") || ""} {entry.make} {entry.model}</strong>
        {entry.maxPrice ? ` · under $${Number(entry.maxPrice).toLocaleString()}` : ""}
        {entry.maxMileage ? ` · under ${Number(entry.maxMileage).toLocaleString()} mi` : ""}
      </div>
      {entry.notes && <div style={{ fontSize: 12, color: "#5B6660", marginTop: 2 }}>{entry.notes}</div>}
      {isMatched && mv && (
        <div style={{ marginTop: 8, padding: "8px 10px", background: "#EAF4EE", borderRadius: 4 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: "#3C8558", marginBottom: 6 }}>
            Match: {mv.year} {mv.make} {mv.model} {mv.trim} {mv.price ? `· $${Number(mv.price).toLocaleString()}` : ""}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <a href={`tel:${entry.phone}`} style={{ display: "flex", alignItems: "center", gap: 4, padding: "5px 10px", borderRadius: 4, background: "#1B1F23", color: "#FFF", textDecoration: "none", fontSize: 11, fontFamily: "'IBM Plex Mono', monospace" }}><Phone size={11} /> Call</a>
            <a
              href={`sms:${entry.phone.replace(/[^\d+]/g, "")}${/iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent) ? "&" : "?"}body=${encodeURIComponent(`Hi ${entry.name.split(" ")[0]}, great news — we just got in a ${mv.year} ${mv.make} ${mv.model}${mv.trim ? " " + mv.trim : ""} that matches what you were looking for. Want me to hold it for you to see?`)}`}
              style={{ display: "flex", alignItems: "center", gap: 4, padding: "5px 10px", borderRadius: 4, background: "#2E5266", color: "#FFF", textDecoration: "none", fontSize: 11, fontFamily: "'IBM Plex Mono', monospace" }}
            >
              <MessageCircle size={11} /> Text
            </a>
            <button onClick={() => onClose(entry.id)} style={{ padding: "5px 10px", borderRadius: 4, border: "1px solid #D8DCDA", background: "#FFF", color: "#5B6660", fontSize: 11, fontFamily: "'IBM Plex Mono', monospace", cursor: "pointer" }}>
              Mark Handled
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function LeadDetail({ lead, onClose, onUpdate }) {
  const [noteText, setNoteText] = useState("");
  const [followUp, setFollowUp] = useState(lead.nextFollowUp ? lead.nextFollowUp.slice(0, 16) : "");
  const [templateId, setTemplateId] = useState(TEMPLATES[0].id);
  const [messageBody, setMessageBody] = useState(TEMPLATES[0].body(lead));

  const applyTemplate = (id) => {
    setTemplateId(id);
    const t = TEMPLATES.find((tpl) => tpl.id === id);
    if (t) setMessageBody(t.body(lead));
  };

  const activeTemplate = TEMPLATES.find((t) => t.id === templateId) || TEMPLATES[0];

  const addNoteAndContact = () => {
    if (!noteText.trim()) return;
    const now = new Date().toISOString();
    const updated = {
      ...lead,
      lastContact: now,
      notes: [...lead.notes, { ts: now, text: noteText.trim() }],
      nextFollowUp: followUp ? new Date(followUp).toISOString() : lead.nextFollowUp,
    };
    onUpdate(updated);
    setNoteText("");
  };

  const setStage = (stage) => onUpdate({ ...lead, stage });
  const setStatus = (status) => onUpdate({ ...lead, status });

  const suggestion = getSuggestedTouch(lead);
  const SuggestionIcon = suggestion ? CHANNEL_META[suggestion.channel].icon : null;
  const applySuggestedFollowUp = () => {
    if (!suggestion) return;
    setFollowUp(suggestion.dueDate.slice(0, 16));
    onUpdate({ ...lead, nextFollowUp: suggestion.dueDate });
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(27,31,35,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 16 }} onClick={onClose}>
      <div style={{ background: "#FFFFFF", borderRadius: 8, padding: 24, width: 480, maxWidth: "100%", maxHeight: "90vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 4 }}>
          <div>
            <h2 style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: 26, fontWeight: 700, margin: 0, color: "#1B1F23" }}>{lead.name}</h2>
            <SourceTag source={lead.source} />
          </div>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", color: "#5B6660" }}><X size={20} /></button>
        </div>

        {suggestion && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, background: `${CHANNEL_META[suggestion.channel].color}12`, border: `1px solid ${CHANNEL_META[suggestion.channel].color}40`, borderRadius: 6, padding: "10px 12px", margin: "12px 0" }}>
            <SuggestionIcon size={18} color={CHANNEL_META[suggestion.channel].color} />
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: "#1B1F23" }}>
                {ordinal(suggestion.touch)} touch · {suggestion.channel} · {fmtDateTime(suggestion.dueDate)}
              </div>
              <div style={{ fontSize: 11, color: "#5B6660" }}>{suggestion.note}</div>
            </div>
            <button onClick={applySuggestedFollowUp} style={{ padding: "6px 10px", borderRadius: 4, border: "none", background: CHANNEL_META[suggestion.channel].color, color: "#FFF", fontSize: 10, textTransform: "uppercase", letterSpacing: 0.3, fontFamily: "'IBM Plex Mono', monospace", cursor: "pointer", whiteSpace: "nowrap" }}>
              Set as Next
            </button>
          </div>
        )}
        {!suggestion && lead.status === "Active" && (lead.stage === "Sold / Delivered" || lead.stage === "Owner (Service & Repeat)") && (
          <div style={{ fontSize: 11, color: "#5B6660", margin: "12px 0", fontFamily: "'IBM Plex Mono', monospace" }}>Sold — on service/repeat cadence, not the new-lead touch sequence.</div>
        )}
        {!suggestion && lead.status === "Active" && lead.stage !== "Sold / Delivered" && lead.stage !== "Owner (Service & Repeat)" && (
          <div style={{ fontSize: 11, color: "#5B6660", margin: "12px 0", fontFamily: "'IBM Plex Mono', monospace" }}>8-touch suggested cadence complete — use your own judgment from here.</div>
        )}

        <div style={{ marginTop: 12 }}>
          <span style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.5, color: "#5B6660", fontFamily: "'IBM Plex Mono', monospace", display: "block", marginBottom: 6 }}>Quick Response</span>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
            {TEMPLATES.map((t) => (
              <button
                key={t.id}
                onClick={() => applyTemplate(t.id)}
                style={{
                  padding: "5px 10px", borderRadius: 12, fontSize: 11, cursor: "pointer",
                  fontFamily: "'IBM Plex Mono', monospace",
                  border: templateId === t.id ? "1px solid #2E5266" : "1px solid #D8DCDA",
                  background: templateId === t.id ? "#2E5266" : "#FFF",
                  color: templateId === t.id ? "#FFF" : "#3A423E",
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
          <textarea
            style={{ ...inputStyle, minHeight: 64, resize: "vertical", marginBottom: 10 }}
            value={messageBody}
            onChange={(e) => setMessageBody(e.target.value)}
          />
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, margin: "0 0 12px" }}>
          <a href={`tel:${lead.phone}`} style={{ display: "flex", alignItems: "center", gap: 6, padding: "7px 12px", borderRadius: 4, background: "#EEF1F0", color: "#1B1F23", textDecoration: "none", fontFamily: "'IBM Plex Mono', monospace", fontSize: 12 }}>
            <Phone size={13} /> Call
          </a>
          <a
            href={`sms:${lead.phone.replace(/[^\d+]/g, "")}${/iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent) ? "&" : "?"}body=${encodeURIComponent(messageBody)}`}
            style={{ display: "flex", alignItems: "center", gap: 6, padding: "7px 12px", borderRadius: 4, background: "#2E5266", color: "#FFF", textDecoration: "none", fontFamily: "'IBM Plex Mono', monospace", fontSize: 12 }}
          >
            <MessageCircle size={13} /> Text
          </a>
          {lead.email && (
            <a
              href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(lead.email)}&su=${encodeURIComponent(activeTemplate.subject)}&body=${encodeURIComponent(messageBody)}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{ display: "flex", alignItems: "center", gap: 6, padding: "7px 12px", borderRadius: 4, background: "#EEF1F0", color: "#1B1F23", textDecoration: "none", fontFamily: "'IBM Plex Mono', monospace", fontSize: 12 }}
            >
              <Mail size={13} /> Gmail
            </a>
          )}
        </div>
        <div style={{ fontSize: 12, color: "#5B6660", fontFamily: "'IBM Plex Mono', monospace", marginBottom: 8 }}>{lead.phone}</div>

        <Field label="Pipeline Stage">
          <select style={inputStyle} value={lead.stage} onChange={(e) => setStage(e.target.value)}>
            {STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>

        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <button onClick={() => setStatus("Active")} style={{ flex: 1, padding: "6px 0", borderRadius: 4, border: lead.status === "Active" ? "1px solid #1B1F23" : "1px solid #D8DCDA", background: lead.status === "Active" ? "#1B1F23" : "#FFF", color: lead.status === "Active" ? "#EEF1F0" : "#5B6660", fontSize: 11, textTransform: "uppercase", letterSpacing: 0.5, cursor: "pointer", fontFamily: "'IBM Plex Mono', monospace" }}>Active</button>
          <button onClick={() => setStatus("Lost")} style={{ flex: 1, padding: "6px 0", borderRadius: 4, border: lead.status === "Lost" ? "1px solid #C0392B" : "1px solid #D8DCDA", background: lead.status === "Lost" ? "#C0392B" : "#FFF", color: lead.status === "Lost" ? "#FFF" : "#5B6660", fontSize: 11, textTransform: "uppercase", letterSpacing: 0.5, cursor: "pointer", fontFamily: "'IBM Plex Mono', monospace" }}>Lost</button>
        </div>

        <Field label="Next Follow-Up">
          <input type="datetime-local" style={inputStyle} value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
        </Field>

        <div style={{ marginTop: 16 }}>
          <span style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.5, color: "#5B6660", fontFamily: "'IBM Plex Mono', monospace", display: "block", marginBottom: 6 }}>Activity Log</span>
          <div style={{ maxHeight: 160, overflowY: "auto", border: "1px solid #D8DCDA", borderRadius: 4, padding: 8, marginBottom: 8, background: "#F7F8F7" }}>
            {lead.notes.length === 0 && <div style={{ fontSize: 13, color: "#9CA3AF" }}>No activity logged yet.</div>}
            {[...lead.notes].reverse().map((n, i) => (
              <div key={i} style={{ marginBottom: 8, fontSize: 13 }}>
                <div style={{ fontSize: 10, fontFamily: "'IBM Plex Mono', monospace", color: "#9CA3AF" }}>{fmtDateTime(n.ts)}</div>
                <div style={{ color: "#1B1F23" }}>{n.text}</div>
              </div>
            ))}
          </div>
          <textarea style={{ ...inputStyle, minHeight: 50, resize: "vertical" }} value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Log this contact — what was said, what's next..." />
          <button onClick={addNoteAndContact} style={{ width: "100%", marginTop: 8, padding: "9px 0", background: "#1B1F23", color: "#EEF1F0", border: "none", borderRadius: 4, fontFamily: "'IBM Plex Mono', monospace", fontSize: 13, textTransform: "uppercase", letterSpacing: 0.5, cursor: "pointer" }}>
            Log Contact
          </button>
        </div>
      </div>
    </div>
  );
}

export default function LeadBoard() {
  const [leads, setLeads] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState("board"); // board | pipeline | cadence | wishlist
  const [sourceFilter, setSourceFilter] = useState("All");
  const [showAdd, setShowAdd] = useState(false);
  const [openLead, setOpenLead] = useState(null);
  const [saveError, setSaveError] = useState(false);

  const [wishlist, setWishlist] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [wishlistLoaded, setWishlistLoaded] = useState(false);
  const [showAddWishlist, setShowAddWishlist] = useState(false);
  const [showAddVehicle, setShowAddVehicle] = useState(false);
  const [matchBanner, setMatchBanner] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await window.storage.get(STORAGE_KEY, false);
        if (res && res.value) {
          setLeads(JSON.parse(res.value));
        } else {
          const seed = seedLeads();
          setLeads(seed);
          await window.storage.set(STORAGE_KEY, JSON.stringify(seed), false);
        }
      } catch (e) {
        const seed = seedLeads();
        setLeads(seed);
      }
      setLoaded(true);
    })();
  }, []);

  useEffect(() => {
    if (!loaded) return;
    (async () => {
      try {
        const result = await window.storage.set(STORAGE_KEY, JSON.stringify(leads), false);
        setSaveError(!result);
      } catch (e) {
        setSaveError(true);
      }
    })();
  }, [leads, loaded]);

  useEffect(() => {
    (async () => {
      try {
        const [wRes, iRes] = await Promise.all([
          window.storage.get(WISHLIST_KEY, false).catch(() => null),
          window.storage.get(INVENTORY_KEY, false).catch(() => null),
        ]);
        setWishlist(wRes && wRes.value ? JSON.parse(wRes.value) : []);
        setInventory(iRes && iRes.value ? JSON.parse(iRes.value) : []);
      } catch (e) {
        setWishlist([]);
        setInventory([]);
      }
      setWishlistLoaded(true);
    })();
  }, []);

  useEffect(() => {
    if (!wishlistLoaded) return;
    window.storage.set(WISHLIST_KEY, JSON.stringify(wishlist), false).catch(() => {});
  }, [wishlist, wishlistLoaded]);

  useEffect(() => {
    if (!wishlistLoaded) return;
    window.storage.set(INVENTORY_KEY, JSON.stringify(inventory), false).catch(() => {});
  }, [inventory, wishlistLoaded]);

  const addLead = (lead) => setLeads((prev) => [lead, ...prev]);
  const deleteLead = (id) => setLeads((prev) => prev.filter((l) => l.id !== id));
  const updateLead = (updated) => {
    setLeads((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
    setOpenLead(updated);
  };

  const addWishlistEntry = (entry) => setWishlist((prev) => [entry, ...prev]);
  const deleteWishlistEntry = (id) => setWishlist((prev) => prev.filter((w) => w.id !== id));
  const closeWishlistEntry = (id) => setWishlist((prev) => prev.map((w) => (w.id === id ? { ...w, status: "Closed" } : w)));

  const addVehicle = (vehicle) => {
    setInventory((prev) => [vehicle, ...prev]);
    setWishlist((prevWishlist) => {
      const matches = findWishlistMatches(vehicle, prevWishlist);
      if (matches.length === 0) return prevWishlist;
      setMatchBanner({ vehicle, count: matches.length });
      const matchedIds = new Set(matches.map((m) => m.id));
      return prevWishlist.map((w) =>
        matchedIds.has(w.id) ? { ...w, status: "Matched", matchedVehicle: { ...vehicle, matchedAt: new Date().toISOString() } } : w
      );
    });
  };

  const filtered = useMemo(() => {
    return leads.filter((l) => sourceFilter === "All" || l.source === sourceFilter);
  }, [leads, sourceFilter]);

  const activeLeads = filtered.filter((l) => l.status !== "Lost");

  const groups = useMemo(() => {
    const g = { overdue: [], today: [], upcoming: [], unscheduled: [] };
    activeLeads.forEach((l) => {
      const u = urgency(l);
      if (g[u]) g[u].push(l);
    });
    Object.keys(g).forEach((k) => g[k].sort((a, b) => new Date(a.nextFollowUp || 0) - new Date(b.nextFollowUp || 0)));
    return g;
  }, [activeLeads]);

  const counts = useMemo(() => {
    const bySource = {};
    SOURCES.forEach((s) => (bySource[s.id] = 0));
    leads.forEach((l) => { if (l.status !== "Lost") bySource[l.source] = (bySource[l.source] || 0) + 1; });
    return bySource;
  }, [leads]);

  const overdueCount = groups.overdue.length;
  const todayCount = groups.today.length;

  return (
    <div style={{ minHeight: "100vh", background: "#EEF1F0", fontFamily: "'IBM Plex Sans', sans-serif" }}>
      <link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@500;600&display=swap" rel="stylesheet" />

      {/* Top bar */}
      <div style={{ background: "#1B1F23", color: "#EEF1F0", padding: "16px 20px" }}>
        <div style={{ maxWidth: 1100, margin: "0 auto", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Car size={26} strokeWidth={2} />
            <div>
              <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: 24, textTransform: "uppercase", letterSpacing: 0.5, lineHeight: 1 }}>Lead Board</div>
              <div style={{ fontSize: 11, color: "#9CA3AF", fontFamily: "'IBM Plex Mono', monospace" }}>full buying journey · every source, one board</div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 20 }}>
            <Odometer value={overdueCount} label="Overdue" color="#E8746A" />
            <Odometer value={todayCount} label="Due Today" color="#F0C25A" />
            <Odometer value={activeLeads.length} label="Active" color="#7FD1AE" />
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 1100, margin: "0 auto", padding: "20px 20px 60px" }}>
        {/* Controls */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", justifyContent: "space-between", marginBottom: 18 }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button onClick={() => setView("board")} style={{ padding: "7px 14px", borderRadius: 4, border: "1px solid #1B1F23", background: view === "board" ? "#1B1F23" : "#FFF", color: view === "board" ? "#EEF1F0" : "#1B1F23", fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, textTransform: "uppercase", letterSpacing: 0.4, cursor: "pointer" }}>Today's Board</button>
            <button onClick={() => setView("pipeline")} style={{ padding: "7px 14px", borderRadius: 4, border: "1px solid #1B1F23", background: view === "pipeline" ? "#1B1F23" : "#FFF", color: view === "pipeline" ? "#EEF1F0" : "#1B1F23", fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, textTransform: "uppercase", letterSpacing: 0.4, cursor: "pointer" }}>Pipeline</button>
            <button onClick={() => setView("cadence")} style={{ padding: "7px 14px", borderRadius: 4, border: "1px solid #1B1F23", background: view === "cadence" ? "#1B1F23" : "#FFF", color: view === "cadence" ? "#EEF1F0" : "#1B1F23", fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, textTransform: "uppercase", letterSpacing: 0.4, cursor: "pointer" }}>Cadence</button>
            <button onClick={() => setView("wishlist")} style={{ padding: "7px 14px", borderRadius: 4, border: "1px solid #1B1F23", background: view === "wishlist" ? "#1B1F23" : "#FFF", color: view === "wishlist" ? "#EEF1F0" : "#1B1F23", fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, textTransform: "uppercase", letterSpacing: 0.4, cursor: "pointer" }}>Wishlist</button>
          </div>
          {view === "wishlist" ? (
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={() => setShowAddWishlist(true)} style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 4, border: "none", background: "#2E5266", color: "#FFF", fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, textTransform: "uppercase", letterSpacing: 0.4, cursor: "pointer" }}>
                <Plus size={14} /> Wishlist
              </button>
              <button onClick={() => setShowAddVehicle(true)} style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 4, border: "none", background: "#1B1F23", color: "#FFF", fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, textTransform: "uppercase", letterSpacing: 0.4, cursor: "pointer" }}>
                <Car size={14} /> Log Vehicle
              </button>
            </div>
          ) : (
            <button onClick={() => setShowAdd(true)} style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 16px", borderRadius: 4, border: "none", background: "#2E5266", color: "#FFF", fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, textTransform: "uppercase", letterSpacing: 0.4, cursor: "pointer" }}>
              <Plus size={14} /> Add Lead
            </button>
          )}
        </div>

        {matchBanner && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, background: "#EAF4EE", border: "1px solid #3C855880", borderRadius: 6, padding: "10px 14px", marginBottom: 16 }}>
            <Star size={16} color="#3C8558" />
            <div style={{ flex: 1, fontSize: 13, color: "#1B1F23" }}>
              Match! Your new {matchBanner.vehicle.year} {matchBanner.vehicle.make} {matchBanner.vehicle.model} matches {matchBanner.count} wishlist {matchBanner.count === 1 ? "entry" : "entries"}.
            </div>
            <button onClick={() => { setView("wishlist"); setMatchBanner(null); }} style={{ padding: "5px 10px", borderRadius: 4, border: "none", background: "#3C8558", color: "#FFF", fontSize: 11, fontFamily: "'IBM Plex Mono', monospace", cursor: "pointer" }}>View</button>
            <button onClick={() => setMatchBanner(null)} style={{ background: "none", border: "none", cursor: "pointer", color: "#5B6660" }}><X size={16} /></button>
          </div>
        )}

        {/* Source filter chips */}
        {view !== "wishlist" && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 20 }}>
            <button onClick={() => setSourceFilter("All")} style={{ padding: "5px 10px", borderRadius: 12, border: "1px solid #D8DCDA", background: sourceFilter === "All" ? "#1B1F23" : "#FFF", color: sourceFilter === "All" ? "#EEF1F0" : "#3A423E", fontSize: 11, fontFamily: "'IBM Plex Mono', monospace", cursor: "pointer" }}>All ({activeLeads.length})</button>
            {SOURCES.map((s) => (
              <button key={s.id} onClick={() => setSourceFilter(s.id)} style={{ padding: "5px 10px", borderRadius: 12, border: "1px solid #D8DCDA", background: sourceFilter === s.id ? "#1B1F23" : "#FFF", color: sourceFilter === s.id ? "#EEF1F0" : "#3A423E", fontSize: 11, fontFamily: "'IBM Plex Mono', monospace", cursor: "pointer" }}>
                {s.label} ({counts[s.id] || 0})
              </button>
            ))}
          </div>
        )}

        {!loaded && <div style={{ color: "#5B6660", fontSize: 13 }}>Loading board…</div>}

        {loaded && view === "board" && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))", gap: 16 }}>
            {["overdue", "today", "upcoming", "unscheduled"].map((key) => (
              <div key={key}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
                  {key === "overdue" && <AlertTriangle size={14} color={URGENCY_META[key].color} />}
                  {key === "today" && <Clock size={14} color={URGENCY_META[key].color} />}
                  <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: 16, textTransform: "uppercase", letterSpacing: 0.4, color: "#1B1F23" }}>{URGENCY_META[key].label}</span>
                  <span style={{ fontSize: 11, color: "#9CA3AF", fontFamily: "'IBM Plex Mono', monospace" }}>({groups[key].length})</span>
                </div>
                {groups[key].length === 0 && <div style={{ fontSize: 12, color: "#9CA3AF", fontStyle: "italic" }}>Nothing here.</div>}
                {groups[key].map((lead) => <LeadCard key={lead.id} lead={lead} onOpen={setOpenLead} onDelete={deleteLead} />)}
              </div>
            ))}
          </div>
        )}

        {loaded && view === "pipeline" && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16 }}>
            {STAGES.map((stage) => {
              const stageLeads = activeLeads.filter((l) => l.stage === stage);
              return (
                <div key={stage}>
                  <div style={{ marginBottom: 8 }}>
                    <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: 15, textTransform: "uppercase", letterSpacing: 0.3, color: "#1B1F23" }}>{stage}</span>
                    <span style={{ fontSize: 11, color: "#9CA3AF", fontFamily: "'IBM Plex Mono', monospace", marginLeft: 6 }}>({stageLeads.length})</span>
                  </div>
                  {stageLeads.length === 0 && <div style={{ fontSize: 12, color: "#9CA3AF", fontStyle: "italic" }}>Empty.</div>}
                  {stageLeads.map((lead) => <LeadCard key={lead.id} lead={lead} onOpen={setOpenLead} onDelete={deleteLead} />)}
                </div>
              );
            })}
          </div>
        )}

        {loaded && view === "cadence" && (
          <div>
            <div style={{ background: "#FFFFFF", border: "1px solid #D8DCDA", borderRadius: 6, padding: 16, marginBottom: 20 }}>
              <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: 18, textTransform: "uppercase", letterSpacing: 0.4, color: "#1B1F23", marginBottom: 4 }}>
                Road to the Sale — Suggested Touch Sequence
              </div>
              <div style={{ fontSize: 11, color: "#5B6660", marginBottom: 14, lineHeight: 1.5 }}>
                An evidence-based default (RAIN Group, Velocify, and common dealership cadences all converge on 6-8+ touches, first contact within minutes, mixed call/text/email over ~3 weeks). No single public NADA document spells out an exact numbered sequence — treat this as an industry-standard starting point, not an official NADA rule. Adjust freely.
              </div>
              <div>
                {CADENCE.map((step) => {
                  const Icon = CHANNEL_META[step.channel].icon;
                  return (
                    <div key={step.touch} style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 0", borderTop: step.touch === 1 ? "none" : "1px solid #EEF1F0" }}>
                      <div style={{ width: 28, height: 28, borderRadius: "50%", background: "#1B1F23", color: "#EEF1F0", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, fontWeight: 600, flexShrink: 0 }}>
                        {step.touch}
                      </div>
                      <Icon size={16} color={CHANNEL_META[step.channel].color} style={{ flexShrink: 0 }} />
                      <div style={{ width: 64, flexShrink: 0, fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: "#3A423E" }}>
                        {step.day === 0 ? "Immediate" : `Day ${step.day}`}
                      </div>
                      <div style={{ fontSize: 12, color: "#3A423E" }}>{step.note}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: 16, textTransform: "uppercase", letterSpacing: 0.4, color: "#1B1F23", marginBottom: 10 }}>
              Leads On The Sequence
            </div>
            {activeLeads
              .map((l) => ({ lead: l, suggestion: getSuggestedTouch(l) }))
              .filter((x) => x.suggestion)
              .sort((a, b) => new Date(a.suggestion.dueDate) - new Date(b.suggestion.dueDate))
              .map(({ lead }) => <LeadCard key={lead.id} lead={lead} onOpen={setOpenLead} onDelete={deleteLead} />)}
            {activeLeads.filter((l) => getSuggestedTouch(l)).length === 0 && (
              <div style={{ fontSize: 12, color: "#9CA3AF", fontStyle: "italic" }}>No leads currently on the sequence — everyone's either sold, in service, or past all 8 touches.</div>
            )}
          </div>
        )}

        {wishlistLoaded && view === "wishlist" && (
          <div>
            <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: 16, textTransform: "uppercase", letterSpacing: 0.4, color: "#1B1F23", marginBottom: 10 }}>
              Matches ({wishlist.filter((w) => w.status === "Matched").length})
            </div>
            {wishlist.filter((w) => w.status === "Matched").length === 0 && (
              <div style={{ fontSize: 12, color: "#9CA3AF", fontStyle: "italic", marginBottom: 20 }}>No open matches right now.</div>
            )}
            {wishlist.filter((w) => w.status === "Matched").map((w) => (
              <WishlistCard key={w.id} entry={w} onDelete={deleteWishlistEntry} onClose={closeWishlistEntry} />
            ))}

            <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: 16, textTransform: "uppercase", letterSpacing: 0.4, color: "#1B1F23", margin: "24px 0 10px" }}>
              Open Wishlist ({wishlist.filter((w) => w.status === "Open").length})
            </div>
            {wishlist.filter((w) => w.status === "Open").length === 0 && (
              <div style={{ fontSize: 12, color: "#9CA3AF", fontStyle: "italic", marginBottom: 20 }}>Nobody's waiting on a specific vehicle right now.</div>
            )}
            {wishlist.filter((w) => w.status === "Open").map((w) => (
              <WishlistCard key={w.id} entry={w} onDelete={deleteWishlistEntry} onClose={closeWishlistEntry} />
            ))}

            {inventory.length > 0 && (
              <>
                <div style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 700, fontSize: 16, textTransform: "uppercase", letterSpacing: 0.4, color: "#1B1F23", margin: "24px 0 10px" }}>
                  Recently Logged Vehicles
                </div>
                {inventory.slice(0, 10).map((v) => (
                  <div key={v.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "#FFFFFF", border: "1px solid #D8DCDA", borderRadius: 6, padding: "8px 12px", marginBottom: 6, fontSize: 12 }}>
                    <span style={{ color: "#1B1F23" }}>{v.year} {v.make} {v.model} {v.trim}</span>
                    <span style={{ display: "flex", alignItems: "center", gap: 8, color: "#5B6660", fontFamily: "'IBM Plex Mono', monospace" }}>
                      {v.price ? `$${Number(v.price).toLocaleString()}` : ""}
                      <span style={{ padding: "2px 6px", borderRadius: 8, background: "#EEF1F0", fontSize: 10, textTransform: "uppercase" }}>{v.source}</span>
                    </span>
                  </div>
                ))}
              </>
            )}
          </div>
        )}

        {saveError && <div style={{ marginTop: 20, fontSize: 12, color: "#C0392B" }}>Couldn't save changes — your last edit may not persist.</div>}
      </div>

      {showAdd && <AddLeadModal onClose={() => setShowAdd(false)} onAdd={addLead} />}
      {openLead && <LeadDetail lead={leads.find((l) => l.id === openLead.id) || openLead} onClose={() => setOpenLead(null)} onUpdate={updateLead} />}
      {showAddWishlist && <AddWishlistModal onClose={() => setShowAddWishlist(false)} onAdd={addWishlistEntry} />}
      {showAddVehicle && <AddVehicleModal onClose={() => setShowAddVehicle(false)} onAdd={addVehicle} />}
    </div>
  );
}
