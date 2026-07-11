import { useState, useEffect, useRef } from "react";
import {
  Plus,
  Phone,
  Mail,
  Clock,
  Trash2,
  Copy,
  Camera,
  X,
  Check,
  MessageCircle,
  Loader2,
  CircleUserRound,
  Sparkles,
} from "lucide-react";

// Set to false to hide screenshot import if you haven't wired up ANTHROPIC_API_KEY yet.
// See README.md > "Turn on screenshot import".
const SCREENSHOT_IMPORT_ENABLED = true;

const SOURCES = ["Website", "Facebook", "Walk-in", "Phone", "Referral", "Trade-in", "Other"];
const STATUSES = ["New", "Contacted", "Follow-up", "Won", "Lost"];
const ACTIVE_FILTERS = ["All", ...STATUSES];

// Days to wait before the next follow-up nudge, each time a lead is marked contacted.
const FOLLOW_UP_CADENCE = [1, 3, 7, 14];

const TEMPLATES = [
  {
    label: "Just checking in",
    body: "Hi {name}, just checking in — still shopping for a vehicle? Happy to answer any questions whenever you're ready.",
  },
  {
    label: "New inventory",
    body: "Hi {name}, we just got some new inventory in that matches what you were looking for. Want me to send a few options over?",
  },
  {
    label: "Special offer",
    body: "Hi {name}, we've got a special offer running this week that might be a great fit for you. Let me know if you'd like the details!",
  },
  {
    label: "Trade-in reminder",
    body: "Hi {name}, don't forget we can give you a quick trade-in estimate any time — just bring the vehicle by or send a few photos.",
  },
];

const STORAGE_KEY = "leadboard:leads";

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function daysFromNow(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString();
}

function formatDate(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function isOverdue(iso) {
  if (!iso) return false;
  return new Date(iso) < startOfToday();
}

function isDueToday(iso) {
  if (!iso) return false;
  const due = new Date(iso);
  const today = startOfToday();
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return due >= today && due < tomorrow;
}

async function loadLeads() {
  const res = await window.storage.get(STORAGE_KEY);
  if (!res || !res.value) return [];
  try {
    const parsed = JSON.parse(res.value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function saveLeads(leads) {
  await window.storage.set(STORAGE_KEY, JSON.stringify(leads));
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result || "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export default function App() {
  const [leads, setLeads] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState("All");
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [templateLead, setTemplateLead] = useState(null);

  useEffect(() => {
    loadLeads().then((data) => {
      setLeads(data);
      setLoaded(true);
    });
  }, []);

  useEffect(() => {
    if (loaded) saveLeads(leads);
  }, [leads, loaded]);

  function addLead(lead) {
    setLeads((prev) => [
      {
        id: uid(),
        name: lead.name || "",
        phone: lead.phone || "",
        email: lead.email || "",
        source: lead.source || "Referral",
        note: lead.note || "",
        status: "New",
        createdAt: new Date().toISOString(),
        lastContactedAt: null,
        followUpAt: null,
        cadenceStep: 0,
      },
      ...prev,
    ]);
  }

  function updateLead(id, patch) {
    setLeads((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  function removeLead(id) {
    setLeads((prev) => prev.filter((l) => l.id !== id));
  }

  function markContacted(lead) {
    const step = lead.cadenceStep || 0;
    const nextDays = FOLLOW_UP_CADENCE[Math.min(step, FOLLOW_UP_CADENCE.length - 1)];
    updateLead(lead.id, {
      status: "Follow-up",
      lastContactedAt: new Date().toISOString(),
      followUpAt: daysFromNow(nextDays),
      cadenceStep: step + 1,
    });
  }

  function setStatus(lead, status) {
    updateLead(lead.id, { status, followUpAt: status === "Won" || status === "Lost" ? null : lead.followUpAt });
  }

  const counts = STATUSES.reduce((acc, s) => {
    acc[s] = leads.filter((l) => l.status === s).length;
    return acc;
  }, {});

  const visibleLeads = leads
    .filter((l) => filter === "All" || l.status === filter)
    .sort((a, b) => {
      const aDue = a.followUpAt ? new Date(a.followUpAt).getTime() : Infinity;
      const bDue = b.followUpAt ? new Date(b.followUpAt).getTime() : Infinity;
      if (aDue !== bDue) return aDue - bDue;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });

  return (
    <div className="app">
      <header className="app-header">
        <div>
          <h1>Lead Board</h1>
          <p className="subtitle">{leads.length} lead{leads.length === 1 ? "" : "s"} tracked</p>
        </div>
        <div className="header-actions">
          {SCREENSHOT_IMPORT_ENABLED && (
            <button className="btn btn-ghost" onClick={() => setShowImport(true)}>
              <Camera size={18} />
              <span>Import</span>
            </button>
          )}
          <button className="btn btn-primary" onClick={() => setShowAdd(true)}>
            <Plus size={18} />
            <span>Add lead</span>
          </button>
        </div>
      </header>

      <nav className="filter-tabs">
        {ACTIVE_FILTERS.map((f) => (
          <button
            key={f}
            className={`filter-tab ${filter === f ? "active" : ""}`}
            onClick={() => setFilter(f)}
          >
            {f}
            {f !== "All" && counts[f] > 0 && <span className="count-badge">{counts[f]}</span>}
          </button>
        ))}
      </nav>

      <main className="lead-list">
        {!loaded && <p className="empty-state">Loading board…</p>}
        {loaded && visibleLeads.length === 0 && (
          <p className="empty-state">
            {filter === "All" ? "No leads yet — add your first one." : `No leads in "${filter}".`}
          </p>
        )}
        {visibleLeads.map((lead) => (
          <LeadCard
            key={lead.id}
            lead={lead}
            onContacted={() => markContacted(lead)}
            onStatus={(status) => setStatus(lead, status)}
            onDelete={() => removeLead(lead.id)}
            onMessage={() => setTemplateLead(lead)}
          />
        ))}
      </main>

      {showAdd && <AddLeadModal onClose={() => setShowAdd(false)} onSave={addLead} />}
      {showImport && (
        <ImportModal
          onClose={() => setShowImport(false)}
          onImported={(draft) => {
            setShowImport(false);
            addLead(draft);
          }}
        />
      )}
      {templateLead && <TemplateModal lead={templateLead} onClose={() => setTemplateLead(null)} />}
    </div>
  );
}

function LeadCard({ lead, onContacted, onStatus, onDelete, onMessage }) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const overdue = isOverdue(lead.followUpAt);
  const dueToday = isDueToday(lead.followUpAt);

  return (
    <div className={`lead-card status-${lead.status.toLowerCase().replace(/\s+/g, "-")}`}>
      <div className="lead-card-main">
        <div className="lead-identity">
          <CircleUserRound size={22} className="lead-avatar" />
          <div>
            <h3>{lead.name || "Unnamed lead"}</h3>
            <span className="lead-source">{lead.source}</span>
          </div>
        </div>

        <div className="lead-contacts">
          {lead.phone && (
            <a className="contact-pill" href={`tel:${lead.phone}`}>
              <Phone size={14} /> {lead.phone}
            </a>
          )}
          {lead.email && (
            <a className="contact-pill" href={`mailto:${lead.email}`}>
              <Mail size={14} /> {lead.email}
            </a>
          )}
        </div>

        {lead.note && <p className="lead-note">{lead.note}</p>}

        {lead.followUpAt && (
          <p className={`follow-up-badge ${overdue ? "overdue" : dueToday ? "due-today" : ""}`}>
            <Clock size={14} />
            {overdue ? "Follow-up overdue — " : dueToday ? "Follow-up due today — " : "Next follow-up "}
            {formatDate(lead.followUpAt)}
          </p>
        )}
      </div>

      <div className="lead-card-actions">
        <select
          className="status-select"
          value={lead.status}
          onChange={(e) => onStatus(e.target.value)}
        >
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <button className="icon-btn" title="Quick response" onClick={onMessage}>
          <MessageCircle size={17} />
        </button>

        {lead.status !== "Won" && lead.status !== "Lost" && (
          <button className="icon-btn" title="Mark contacted, schedule follow-up" onClick={onContacted}>
            <Check size={17} />
          </button>
        )}

        {confirmDelete ? (
          <button className="icon-btn danger" title="Confirm delete" onClick={onDelete}>
            <Trash2 size={17} />
          </button>
        ) : (
          <button
            className="icon-btn"
            title="Delete"
            onClick={() => setConfirmDelete(true)}
            onBlur={() => setConfirmDelete(false)}
          >
            <Trash2 size={17} />
          </button>
        )}
      </div>
    </div>
  );
}

function AddLeadModal({ onClose, onSave, initial }) {
  const [form, setForm] = useState({
    name: initial?.name || "",
    phone: initial?.phone || "",
    email: initial?.email || "",
    source: initial?.source || SOURCES[0],
    note: initial?.note || "",
  });

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  function submit(e) {
    e.preventDefault();
    if (!form.name.trim() && !form.phone.trim() && !form.email.trim()) return;
    onSave(form);
    onClose();
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="modal-header">
          <h2>{initial ? "Confirm lead" : "Add lead"}</h2>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <label>
          Name
          <input value={form.name} onChange={(e) => set("name", e.target.value)} autoFocus placeholder="Jane Smith" />
        </label>
        <label>
          Phone
          <input value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="(555) 123-4567" />
        </label>
        <label>
          Email
          <input value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="jane@example.com" />
        </label>
        <label>
          Source
          <select value={form.source} onChange={(e) => set("source", e.target.value)}>
            {SOURCES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label>
          Note
          <textarea value={form.note} onChange={(e) => set("note", e.target.value)} rows={3} placeholder="What are they looking for?" />
        </label>

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Save lead
          </button>
        </div>
      </form>
    </div>
  );
}

function ImportModal({ onClose, onImported }) {
  const [status, setStatus] = useState("idle"); // idle | loading | error | ready
  const [error, setError] = useState("");
  const [draft, setDraft] = useState(null);
  const fileInputRef = useRef(null);

  async function handleFile(file) {
    if (!file) return;
    setStatus("loading");
    setError("");
    try {
      const imageBase64 = await fileToBase64(file);
      const res = await fetch("/.netlify/functions/extract-lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64, mediaType: file.type || "image/png", sourceList: SOURCES }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Extraction failed");
      setDraft({
        name: data.name || "",
        phone: data.phone || "",
        email: data.email || "",
        source: SOURCES.includes(data.source) ? data.source : "Referral",
        note: data.note || "",
      });
      setStatus("ready");
    } catch (err) {
      setError(String(err.message || err));
      setStatus("error");
    }
  }

  if (draft) {
    return <AddLeadModal initial={draft} onClose={onClose} onSave={(lead) => onImported(lead)} />;
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Import from screenshot</h2>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <p className="modal-copy">
          Upload a screenshot of a text, email, form submission, or call log and Claude will pull out the lead
          details.
        </p>

        {status === "loading" && (
          <div className="import-status">
            <Loader2 size={20} className="spin" />
            <span>Reading screenshot…</span>
          </div>
        )}

        {status === "error" && <p className="import-error">{error}</p>}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => handleFile(e.target.files?.[0])}
        />

        <button
          type="button"
          className="btn btn-primary import-trigger"
          disabled={status === "loading"}
          onClick={() => fileInputRef.current?.click()}
        >
          <Sparkles size={18} />
          Choose screenshot
        </button>
      </div>
    </div>
  );
}

function TemplateModal({ lead, onClose }) {
  const [copiedIndex, setCopiedIndex] = useState(null);

  function fill(body) {
    return body.replace(/\{name\}/g, lead.name || "there");
  }

  async function copy(body, index) {
    try {
      await navigator.clipboard.writeText(fill(body));
      setCopiedIndex(index);
      setTimeout(() => setCopiedIndex(null), 1500);
    } catch {
      // clipboard API unavailable in this browser context; nothing to fall back to
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Message {lead.name || "lead"}</h2>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="template-list">
          {TEMPLATES.map((t, i) => (
            <div className="template-item" key={t.label}>
              <div>
                <strong>{t.label}</strong>
                <p>{fill(t.body)}</p>
              </div>
              <div className="template-actions">
                <button className="icon-btn" title="Copy" onClick={() => copy(t.body, i)}>
                  {copiedIndex === i ? <Check size={16} /> : <Copy size={16} />}
                </button>
                {lead.phone && (
                  <a
                    className="icon-btn"
                    title="Text"
                    href={`sms:${lead.phone}?body=${encodeURIComponent(fill(t.body))}`}
                  >
                    <MessageCircle size={16} />
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
