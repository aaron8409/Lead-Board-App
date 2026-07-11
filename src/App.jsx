import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, Clock, Loader2, Mail, MessageSquareText, Phone, Plus, X } from "lucide-react";

// Screenshot import calls a Netlify Function backed by the Anthropic API.
// Flip this to false if you haven't set the ANTHROPIC_API_KEY env var yet —
// the rest of the board works fine without it.
const SCREENSHOT_IMPORT_ENABLED = true;

const STORAGE_KEY = "leadboard.leads.v1";

const STATUSES = ["New", "Contacted", "Qualified", "Won", "Lost"];

const SOURCES = ["Walk-in", "Phone", "Website", "Facebook", "Referral", "Autotrader", "Cars.com"];

// Days until a lead's next follow-up is due, keyed by current status.
// Won/Lost leads are done, so they drop out of the follow-up cadence.
const FOLLOW_UP_CADENCE_DAYS = {
  New: 1,
  Contacted: 2,
  Qualified: 3,
  Won: null,
  Lost: null,
};

const TEMPLATES = [
  {
    label: "First response",
    body: (name) =>
      `Hi ${name || "there"}! Thanks for reaching out — I'd love to help you find the right vehicle. What are you looking for, and is there a good time to chat today?`,
  },
  {
    label: "Follow-up nudge",
    body: (name) =>
      `Hi ${name || "there"}, just checking in — still happy to answer any questions or set up a time to come see the vehicle. Let me know what works!`,
  },
  {
    label: "Financing / trade-in",
    body: (name) =>
      `Hi ${name || "there"}! If financing or a trade-in is part of the picture, I can run numbers ahead of time so your visit is quick. Want me to get that started?`,
  },
  {
    label: "Re-engage (cold)",
    body: (name) =>
      `Hi ${name || "there"}, it's been a bit since we last talked — still in the market? Happy to send updated pricing or new arrivals if it helps.`,
  },
];

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function addDays(fromIso, days) {
  const d = new Date(fromIso);
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

function nextFollowUpFor(status, fromIso) {
  const days = FOLLOW_UP_CADENCE_DAYS[status];
  return days == null ? null : addDays(fromIso, days);
}

function followUpState(lead) {
  if (!lead.nextFollowUpAt) return "none";
  const due = new Date(lead.nextFollowUpAt);
  const now = new Date();
  const dueDay = new Date(due.getFullYear(), due.getMonth(), due.getDate());
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (dueDay < today) return "overdue";
  if (dueDay.getTime() === today.getTime()) return "today";
  return "upcoming";
}

function formatDate(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

async function loadLeads() {
  const record = await window.storage.get(STORAGE_KEY);
  if (!record || !record.value) return [];
  try {
    const parsed = JSON.parse(record.value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function persistLeads(leads) {
  await window.storage.set(STORAGE_KEY, JSON.stringify(leads));
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result || "";
      const commaIndex = result.indexOf(",");
      resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function LeadForm({ initial, onCancel, onSave }) {
  const [name, setName] = useState(initial?.name || "");
  const [phone, setPhone] = useState(initial?.phone || "");
  const [email, setEmail] = useState(initial?.email || "");
  const [source, setSource] = useState(initial?.source || SOURCES[0]);
  const [note, setNote] = useState(initial?.note || "");

  function handleSubmit(e) {
    e.preventDefault();
    if (!name.trim() && !phone.trim() && !email.trim()) return;
    onSave({ name: name.trim(), phone: phone.trim(), email: email.trim(), source, note: note.trim() });
  }

  return (
    <form className="lead-form" onSubmit={handleSubmit}>
      <label>
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Jordan Smith" autoFocus />
      </label>
      <label>
        Phone
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(555) 555-0123" />
      </label>
      <label>
        Email
        <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="jordan@email.com" type="email" />
      </label>
      <label>
        Source
        <select value={source} onChange={(e) => setSource(e.target.value)}>
          {SOURCES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </label>
      <label>
        Note
        <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="What are they looking for?" rows={3} />
      </label>
      <div className="form-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary">
          Save lead
        </button>
      </div>
    </form>
  );
}

function AddLeadModal({ onClose, onSave }) {
  const [screenshotBusy, setScreenshotBusy] = useState(false);
  const [screenshotError, setScreenshotError] = useState("");
  const [prefill, setPrefill] = useState(null);
  const fileInputRef = useRef(null);

  async function handleScreenshot(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setScreenshotBusy(true);
    setScreenshotError("");
    try {
      const imageBase64 = await fileToBase64(file);
      const res = await fetch("/.netlify/functions/extract-lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64, mediaType: file.type || "image/png", sourceList: SOURCES }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Extraction failed");
      setPrefill({
        name: data.name || "",
        phone: data.phone || "",
        email: data.email || "",
        source: SOURCES.includes(data.source) ? data.source : SOURCES[0],
        note: data.note || "",
      });
    } catch (err) {
      setScreenshotError(err.message || "Couldn't read that screenshot. Try again or enter the lead manually.");
    } finally {
      setScreenshotBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>New lead</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {SCREENSHOT_IMPORT_ENABLED && (
          <div className="screenshot-import">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={handleScreenshot}
            />
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => fileInputRef.current?.click()}
              disabled={screenshotBusy}
            >
              {screenshotBusy ? <Loader2 size={16} className="spin" /> : <Camera size={16} />}
              {screenshotBusy ? "Reading screenshot..." : "Import from screenshot"}
            </button>
            {screenshotError && <p className="form-error">{screenshotError}</p>}
          </div>
        )}

        <LeadForm key={prefill ? "prefilled" : "blank"} initial={prefill} onCancel={onClose} onSave={onSave} />
      </div>
    </div>
  );
}

function TemplateDrawer({ lead, onClose, onSent }) {
  const [copiedLabel, setCopiedLabel] = useState("");

  async function handleCopy(template) {
    const text = template.body(lead.name);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLabel(template.label);
      setTimeout(() => setCopiedLabel(""), 1500);
    } catch {
      // Clipboard API can be unavailable (older Safari, non-HTTPS); user can still long-press to copy.
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Quick response — {lead.name || "Lead"}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="template-list">
          {TEMPLATES.map((t) => (
            <div key={t.label} className="template-card">
              <div className="template-card-header">
                <span className="template-label">{t.label}</span>
                <div className="template-actions">
                  <button className="btn btn-ghost btn-sm" onClick={() => handleCopy(t)}>
                    {copiedLabel === t.label ? <Check size={14} /> : null}
                    {copiedLabel === t.label ? "Copied" : "Copy"}
                  </button>
                  {lead.phone && (
                    <a
                      className="btn btn-ghost btn-sm"
                      href={`sms:${lead.phone}&body=${encodeURIComponent(t.body(lead.name))}`}
                      onClick={onSent}
                    >
                      Text
                    </a>
                  )}
                  {lead.email && (
                    <a
                      className="btn btn-ghost btn-sm"
                      href={`mailto:${lead.email}?body=${encodeURIComponent(t.body(lead.name))}`}
                      onClick={onSent}
                    >
                      Email
                    </a>
                  )}
                </div>
              </div>
              <p className="template-body">{t.body(lead.name)}</p>
            </div>
          ))}
        </div>
        <div className="form-actions">
          <button className="btn btn-primary" onClick={onSent}>
            Mark contacted now
          </button>
        </div>
      </div>
    </div>
  );
}

function LeadCard({ lead, onAdvance, onTemplates, onDelete }) {
  const state = followUpState(lead);
  const currentIndex = STATUSES.indexOf(lead.status);
  const nextStatus = STATUSES[currentIndex + 1];
  const isDone = lead.status === "Won" || lead.status === "Lost";

  return (
    <div className={`lead-card follow-up-${state}`}>
      <div className="lead-card-top">
        <span className="lead-name">{lead.name || "Unnamed lead"}</span>
        <button className="icon-btn icon-btn-subtle" onClick={() => onDelete(lead.id)} aria-label="Remove lead">
          <X size={14} />
        </button>
      </div>
      <div className="lead-meta">
        {lead.phone && (
          <span className="lead-meta-item">
            <Phone size={12} /> {lead.phone}
          </span>
        )}
        {lead.email && (
          <span className="lead-meta-item">
            <Mail size={12} /> {lead.email}
          </span>
        )}
      </div>
      <span className="lead-source">{lead.source}</span>
      {lead.note && <p className="lead-note">{lead.note}</p>}
      {!isDone && lead.nextFollowUpAt && (
        <div className="follow-up-badge">
          <Clock size={12} />
          {state === "overdue" ? "Overdue" : state === "today" ? "Due today" : `Follow up ${formatDate(lead.nextFollowUpAt)}`}
        </div>
      )}
      <div className="lead-card-actions">
        <button className="btn btn-ghost btn-sm" onClick={() => onTemplates(lead)}>
          <MessageSquareText size={14} />
          Respond
        </button>
        {!isDone && nextStatus && (
          <button className="btn btn-secondary btn-sm" onClick={() => onAdvance(lead.id, nextStatus)}>
            Move to {nextStatus}
          </button>
        )}
        {lead.status === "Qualified" && (
          <div className="lead-outcome">
            <button className="btn btn-sm btn-win" onClick={() => onAdvance(lead.id, "Won")}>
              Won
            </button>
            <button className="btn btn-sm btn-lose" onClick={() => onAdvance(lead.id, "Lost")}>
              Lost
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function App() {
  const [leads, setLeads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [templateLead, setTemplateLead] = useState(null);

  useEffect(() => {
    loadLeads().then((stored) => {
      setLeads(stored);
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    if (!loading) persistLeads(leads);
  }, [leads, loading]);

  const columns = useMemo(() => {
    const byStatus = Object.fromEntries(STATUSES.map((s) => [s, []]));
    for (const lead of leads) {
      (byStatus[lead.status] || byStatus.New).push(lead);
    }
    return byStatus;
  }, [leads]);

  function handleSaveLead(data) {
    const now = new Date().toISOString();
    const lead = {
      id: uid(),
      ...data,
      status: "New",
      createdAt: now,
      lastContactedAt: null,
      nextFollowUpAt: nextFollowUpFor("New", now),
    };
    setLeads((prev) => [lead, ...prev]);
    setShowAddModal(false);
  }

  function handleAdvance(id, status) {
    const now = new Date().toISOString();
    setLeads((prev) =>
      prev.map((l) =>
        l.id === id
          ? { ...l, status, lastContactedAt: now, nextFollowUpAt: nextFollowUpFor(status, now) }
          : l
      )
    );
  }

  function handleDelete(id) {
    setLeads((prev) => prev.filter((l) => l.id !== id));
  }

  function handleMarkContacted(lead) {
    const now = new Date().toISOString();
    setLeads((prev) =>
      prev.map((l) =>
        l.id === lead.id
          ? { ...l, lastContactedAt: now, nextFollowUpAt: nextFollowUpFor(l.status, now) }
          : l
      )
    );
    setTemplateLead(null);
  }

  const overdueCount = leads.filter((l) => followUpState(l) === "overdue").length;

  return (
    <div className="app">
      <header className="app-header">
        <div>
          <h1>Lead Board</h1>
          {overdueCount > 0 && <p className="overdue-summary">{overdueCount} follow-up{overdueCount === 1 ? "" : "s"} overdue</p>}
        </div>
        <button className="btn btn-primary" onClick={() => setShowAddModal(true)}>
          <Plus size={16} />
          New lead
        </button>
      </header>

      {loading ? (
        <div className="loading-state">
          <Loader2 size={20} className="spin" />
        </div>
      ) : (
        <div className="board">
          {STATUSES.map((status) => (
            <div className="board-column" key={status}>
              <div className="board-column-header">
                <span>{status}</span>
                <span className="board-column-count">{columns[status].length}</span>
              </div>
              <div className="board-column-body">
                {columns[status].length === 0 && <p className="empty-column">No leads</p>}
                {columns[status].map((lead) => (
                  <LeadCard
                    key={lead.id}
                    lead={lead}
                    onAdvance={handleAdvance}
                    onTemplates={setTemplateLead}
                    onDelete={handleDelete}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {showAddModal && <AddLeadModal onClose={() => setShowAddModal(false)} onSave={handleSaveLead} />}
      {templateLead && (
        <TemplateDrawer lead={templateLead} onClose={() => setTemplateLead(null)} onSent={() => handleMarkContacted(templateLead)} />
      )}
    </div>
  );
}
