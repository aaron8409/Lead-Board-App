import { useEffect, useMemo, useState } from "react";
import {
  Plus,
  Phone,
  Mail,
  MessageSquare,
  Camera,
  X,
  Clock,
  Search,
  Trash2,
  Loader2,
  ChevronDown,
} from "lucide-react";

// Set to false to hide screenshot import if you haven't wired up ANTHROPIC_API_KEY yet.
// See README.md > "Turn on screenshot import".
const SCREENSHOT_IMPORT_ENABLED = true;

const STORAGE_KEY = "leadboard.leads";

const SOURCES = ["Walk-in", "Phone", "Website", "Facebook", "Referral", "Text"];

const STAGES = ["New", "Contacted", "Follow-up", "Appointment", "Sold", "Lost"];

const STAGE_COLORS = {
  New: "#5b9bd5",
  Contacted: "#f2c14e",
  "Follow-up": "#f28c28",
  Appointment: "#9b6bd8",
  Sold: "#4cae7d",
  Lost: "#7d848c",
};

// Days until the next follow-up is due after a lead enters (or is touched in) a stage.
// null means the lead is done moving through the cadence.
const FOLLOW_UP_DAYS = {
  New: 1,
  Contacted: 2,
  "Follow-up": 3,
  Appointment: 1,
  Sold: null,
  Lost: null,
};

const TEMPLATES = [
  {
    label: "First touch",
    text: "Hi {{name}}, this is the sales team — thanks for your interest! Do you have a few minutes today to chat about what you're looking for?",
  },
  {
    label: "Checking in",
    text: "Hi {{name}}, just checking in — still shopping around? Happy to answer any questions or set up a time to come see the vehicle.",
  },
  {
    label: "Appointment reminder",
    text: "Hi {{name}}, looking forward to seeing you soon! Let me know if you need to reschedule or have any questions before you come in.",
  },
  {
    label: "Last call",
    text: "Hi {{name}}, don't want to keep bugging you — just let me know if you'd still like help finding the right vehicle, or if now isn't a good time.",
  },
];

function uid() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function startOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function nextFollowUpFor(stage, from) {
  const days = FOLLOW_UP_DAYS[stage];
  if (days == null) return null;
  return addDays(from, days).toISOString();
}

function formatDue(iso) {
  if (!iso) return null;
  const today = startOfDay(new Date());
  const due = startOfDay(iso);
  const diffDays = Math.round((due - today) / 86400000);

  if (diffDays < 0) {
    return { label: diffDays === -1 ? "1 day overdue" : `${-diffDays} days overdue`, tone: "overdue" };
  }
  if (diffDays === 0) return { label: "Due today", tone: "today" };
  if (diffDays === 1) return { label: "Due tomorrow", tone: "upcoming" };
  return { label: `Due in ${diffDays} days`, tone: "upcoming" };
}

function fillTemplate(text, lead) {
  return text.replace(/\{\{name\}\}/g, lead.name || "there");
}

function digitsOnly(phone) {
  return (phone || "").replace(/[^\d+]/g, "");
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function LeadForm({ initial, onCancel, onSave, submitLabel }) {
  const [name, setName] = useState(initial?.name || "");
  const [phone, setPhone] = useState(initial?.phone || "");
  const [email, setEmail] = useState(initial?.email || "");
  const [source, setSource] = useState(initial?.source || SOURCES[0]);
  const [note, setNote] = useState(initial?.note || "");

  const canSave = name.trim().length > 0;

  return (
    <div className="lead-form">
      <label className="field">
        <span>Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Jamie Rivera" autoFocus />
      </label>
      <div className="field-row">
        <label className="field">
          <span>Phone</span>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(555) 555-0100" inputMode="tel" />
        </label>
        <label className="field">
          <span>Email</span>
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="jamie@email.com" inputMode="email" />
        </label>
      </div>
      <label className="field">
        <span>Source</span>
        <div className="select-wrap">
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            {SOURCES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <ChevronDown size={16} />
        </div>
      </label>
      <label className="field">
        <span>Note</span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="What are they looking for?" rows={2} />
      </label>
      <div className="form-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!canSave}
          onClick={() => onSave({ name, phone, email, source, note })}
        >
          {submitLabel}
        </button>
      </div>
    </div>
  );
}

function AddLeadModal({ onClose, onAdd }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>New lead</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <LeadForm submitLabel="Add lead" onCancel={onClose} onSave={(data) => onAdd(data)} />
      </div>
    </div>
  );
}

function ScreenshotImportModal({ onClose, onAdd }) {
  const [preview, setPreview] = useState(null);
  const [dataUrl, setDataUrl] = useState(null);
  const [status, setStatus] = useState("idle"); // idle | loading | error | review
  const [error, setError] = useState("");
  const [extracted, setExtracted] = useState(null);

  async function handleFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = await readAsDataUrl(file);
    setDataUrl(url);
    setPreview(url);
    setStatus("idle");
    setError("");
  }

  async function extract() {
    if (!dataUrl) return;
    setStatus("loading");
    setError("");
    try {
      const [header, base64] = dataUrl.split(",");
      const mediaType = header.match(/data:(.*);base64/)?.[1] || "image/png";
      const res = await fetch("/.netlify/functions/extract-lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64: base64, mediaType, sourceList: SOURCES }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Extraction failed");
      setExtracted(data);
      setStatus("review");
    } catch (err) {
      setError(err.message || "Something went wrong reading that screenshot.");
      setStatus("error");
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Import from screenshot</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {status !== "review" && (
          <div className="import-body">
            <label className="dropzone">
              {preview ? (
                <img className="preview" src={preview} alt="Screenshot preview" />
              ) : (
                <>
                  <Camera size={28} />
                  <span>Tap to choose a screenshot</span>
                </>
              )}
              <input type="file" accept="image/*" onChange={handleFile} hidden />
            </label>

            {error && <p className="error-text">{error}</p>}

            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" disabled={!dataUrl || status === "loading"} onClick={extract}>
                {status === "loading" ? (
                  <>
                    <Loader2 size={16} className="spin" /> Reading...
                  </>
                ) : (
                  "Extract lead info"
                )}
              </button>
            </div>
          </div>
        )}

        {status === "review" && (
          <LeadForm
            initial={extracted}
            submitLabel="Add lead"
            onCancel={onClose}
            onSave={(data) => onAdd(data)}
          />
        )}
      </div>
    </div>
  );
}

function TemplateDrawer({ lead, onClose }) {
  const [text, setText] = useState(fillTemplate(TEMPLATES[0].text, lead));
  const [copied, setCopied] = useState(false);

  function pick(template) {
    setText(fillTemplate(template.text, lead));
    setCopied(false);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable, ignore
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Message {lead.name}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="template-list">
          {TEMPLATES.map((t) => (
            <button key={t.label} className="chip" onClick={() => pick(t)}>
              {t.label}
            </button>
          ))}
        </div>
        <textarea className="template-text" value={text} onChange={(e) => setText(e.target.value)} rows={4} />
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={copy}>
            {copied ? "Copied!" : "Copy text"}
          </button>
          {lead.phone && (
            <a className="btn btn-primary" href={`sms:${digitsOnly(lead.phone)}?&body=${encodeURIComponent(text)}`}>
              <MessageSquare size={16} /> Text
            </a>
          )}
          {lead.email && (
            <a
              className="btn btn-primary"
              href={`mailto:${lead.email}?subject=${encodeURIComponent("Following up")}&body=${encodeURIComponent(text)}`}
            >
              <Mail size={16} /> Email
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

function LeadCard({ lead, onStageChange, onLogContact, onRemove, onMessage }) {
  const due = lead.stage === "Sold" || lead.stage === "Lost" ? null : formatDue(lead.nextFollowUpAt);

  return (
    <div className="lead-card">
      <div className="lead-card-top">
        <div>
          <h3>{lead.name}</h3>
          <div className="lead-meta">
            <span className="source-badge">{lead.source}</span>
            {due && <span className={`due-badge due-${due.tone}`}>{due.label}</span>}
          </div>
        </div>
        <div className="select-wrap stage-select" style={{ "--stage-color": STAGE_COLORS[lead.stage] }}>
          <select value={lead.stage} onChange={(e) => onStageChange(lead.id, e.target.value)}>
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <ChevronDown size={14} />
        </div>
      </div>

      {lead.note && <p className="lead-note">{lead.note}</p>}

      <div className="lead-actions">
        {lead.phone && (
          <a className="icon-btn" href={`tel:${digitsOnly(lead.phone)}`} aria-label="Call">
            <Phone size={16} />
          </a>
        )}
        <button className="icon-btn" onClick={() => onMessage(lead)} aria-label="Message">
          <MessageSquare size={16} />
        </button>
        {lead.email && (
          <a className="icon-btn" href={`mailto:${lead.email}`} aria-label="Email">
            <Mail size={16} />
          </a>
        )}
        <button className="icon-btn" onClick={() => onLogContact(lead.id)} aria-label="Log contact">
          <Clock size={16} />
        </button>
        <button className="icon-btn icon-btn-danger" onClick={() => onRemove(lead.id)} aria-label="Delete lead">
          <Trash2 size={16} />
        </button>
      </div>
    </div>
  );
}

export default function App() {
  const [leads, setLeads] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [stageFilter, setStageFilter] = useState("All");
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [messageLead, setMessageLead] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const record = await window.storage.get(STORAGE_KEY);
      if (cancelled) return;
      if (record?.value) {
        try {
          setLeads(JSON.parse(record.value));
        } catch {
          // ignore corrupt storage, start fresh
        }
      }
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!loaded) return;
    window.storage.set(STORAGE_KEY, JSON.stringify(leads));
  }, [leads, loaded]);

  function addLead(data) {
    const now = new Date();
    const stage = "New";
    const lead = {
      id: uid(),
      name: data.name.trim(),
      phone: data.phone?.trim() || "",
      email: data.email?.trim() || "",
      source: data.source || SOURCES[0],
      note: data.note?.trim() || "",
      stage,
      createdAt: now.toISOString(),
      lastContactAt: null,
      nextFollowUpAt: nextFollowUpFor(stage, now),
    };
    setLeads((prev) => [lead, ...prev]);
    setShowAdd(false);
    setShowImport(false);
  }

  function changeStage(id, stage) {
    const now = new Date();
    setLeads((prev) =>
      prev.map((l) => (l.id === id ? { ...l, stage, nextFollowUpAt: nextFollowUpFor(stage, now) } : l))
    );
  }

  function logContact(id) {
    const now = new Date();
    setLeads((prev) =>
      prev.map((l) =>
        l.id === id
          ? { ...l, lastContactAt: now.toISOString(), nextFollowUpAt: nextFollowUpFor(l.stage, now) }
          : l
      )
    );
  }

  function removeLead(id) {
    if (!window.confirm("Delete this lead?")) return;
    setLeads((prev) => prev.filter((l) => l.id !== id));
  }

  const filteredLeads = useMemo(() => {
    const q = query.trim().toLowerCase();
    return leads
      .filter((l) => stageFilter === "All" || l.stage === stageFilter)
      .filter((l) => !q || l.name.toLowerCase().includes(q) || l.phone.includes(q))
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }, [leads, stageFilter, query]);

  const stageCounts = useMemo(() => {
    const counts = { All: leads.length };
    STAGES.forEach((s) => (counts[s] = 0));
    leads.forEach((l) => (counts[l.stage] = (counts[l.stage] || 0) + 1));
    return counts;
  }, [leads]);

  return (
    <div className="app">
      <header className="app-header">
        <h1>Lead Board</h1>
        <div className="search-box">
          <Search size={16} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or phone" />
        </div>
      </header>

      <nav className="stage-tabs">
        {["All", ...STAGES].map((s) => (
          <button
            key={s}
            className={`stage-tab ${stageFilter === s ? "active" : ""}`}
            onClick={() => setStageFilter(s)}
          >
            {s}
            <span className="count">{stageCounts[s] ?? 0}</span>
          </button>
        ))}
      </nav>

      <main className="board">
        {!loaded && <p className="empty-state">Loading leads...</p>}
        {loaded && filteredLeads.length === 0 && (
          <p className="empty-state">
            {leads.length === 0 ? "No leads yet — add your first one." : "No leads match this view."}
          </p>
        )}
        {filteredLeads.map((lead) => (
          <LeadCard
            key={lead.id}
            lead={lead}
            onStageChange={changeStage}
            onLogContact={logContact}
            onRemove={removeLead}
            onMessage={setMessageLead}
          />
        ))}
      </main>

      <div className="fab-group">
        {SCREENSHOT_IMPORT_ENABLED && (
          <button className="fab fab-secondary" onClick={() => setShowImport(true)} aria-label="Import from screenshot">
            <Camera size={20} />
          </button>
        )}
        <button className="fab" onClick={() => setShowAdd(true)} aria-label="Add lead">
          <Plus size={22} />
        </button>
      </div>

      {showAdd && <AddLeadModal onClose={() => setShowAdd(false)} onAdd={addLead} />}
      {showImport && <ScreenshotImportModal onClose={() => setShowImport(false)} onAdd={addLead} />}
      {messageLead && <TemplateDrawer lead={messageLead} onClose={() => setMessageLead(null)} />}
    </div>
  );
}
