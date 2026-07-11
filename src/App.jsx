import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Phone,
  MessageSquareText,
  Mail,
  Plus,
  X,
  Camera,
  Trash2,
  Car,
  Pencil,
  Search,
  Loader2,
  UserPlus,
} from "lucide-react";

/* ------------------------------------------------------------------ *
 * Your details — used to sign every built-in text and email.
 * Change these once here and they update everywhere in the app.
 * ------------------------------------------------------------------ */
const REP = {
  name: "Aaron Wilson",
  position: "Sales & Finance Manager",
  dealership: "Rochester Ford",
};

// Set to false if you haven't configured the ANTHROPIC_API_KEY env var yet.
const SCREENSHOT_IMPORT_ENABLED = true;

const SOURCES = [
  "Facebook",
  "Website",
  "Text",
  "Email",
  "Phone Call",
  "Walk-in",
  "Referral",
];

const STAGES = [
  { key: "new", label: "New" },
  { key: "working", label: "Working" },
  { key: "appointment", label: "Appointment" },
  { key: "sold", label: "Sold" },
  { key: "lost", label: "Lost" },
];

const STORAGE_KEY = "leadboard.leads.v1";

/* ------------------------------------------------------------------ *
 * Built-in message templates
 * ------------------------------------------------------------------ */
function firstName(name) {
  const n = (name || "").trim();
  if (!n) return "there";
  return n.split(/\s+/)[0];
}

// How the vehicle is referred to in a sentence.
function vehiclePhrase(vehicle) {
  const v = (vehicle || "").trim();
  return v ? `the ${v}` : "the vehicle you were looking at";
}

function buildTextBody(lead) {
  return (
    `Hi ${firstName(lead.name)}, this is ${REP.name}, ${REP.position} from ` +
    `${REP.dealership} — thanks for your interest in ${vehiclePhrase(lead.vehicle)}! ` +
    `Do you have a few minutes today to chat via text about what you're looking ` +
    `for or do you prefer email?`
  );
}

function buildEmailSubject(lead) {
  const v = (lead.vehicle || "").trim();
  return v
    ? `Your interest in the ${v} — ${REP.dealership}`
    : `Following up from ${REP.dealership}`;
}

function buildEmailBody(lead) {
  return (
    `Hi ${firstName(lead.name)},\n\n` +
    `This is ${REP.name}, ${REP.position} at ${REP.dealership}. ` +
    `Thanks for your interest in ${vehiclePhrase(lead.vehicle)}!\n\n` +
    `I'd be glad to answer any questions, put together numbers, and help you find ` +
    `the right fit and the right financing. When is a good time for a quick call ` +
    `or text?\n\n` +
    `Best regards,\n` +
    `${REP.name}\n` +
    `${REP.position}\n` +
    `${REP.dealership}`
  );
}

// tel:/sms:/mailto: link builders
function digitsOnly(phone) {
  return (phone || "").replace(/[^\d+]/g, "");
}

function textHref(lead) {
  return `sms:${digitsOnly(lead.phone)}?&body=${encodeURIComponent(buildTextBody(lead))}`;
}

function emailHref(lead) {
  const to = encodeURIComponent((lead.email || "").trim());
  return (
    `mailto:${to}?subject=${encodeURIComponent(buildEmailSubject(lead))}` +
    `&body=${encodeURIComponent(buildEmailBody(lead))}`
  );
}

/* ------------------------------------------------------------------ *
 * Storage helpers (window.storage shim lives in main.jsx)
 * ------------------------------------------------------------------ */
async function loadLeads() {
  try {
    const res = await window.storage.get(STORAGE_KEY);
    if (!res || !res.value) return [];
    const parsed = JSON.parse(res.value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function saveLeads(leads) {
  try {
    await window.storage.set(STORAGE_KEY, JSON.stringify(leads));
  } catch {
    /* ignore quota / private-mode errors */
  }
}

function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      resolve(result.split(",")[1] || "");
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

const EMPTY_LEAD = {
  name: "",
  phone: "",
  email: "",
  vehicle: "",
  source: "Referral",
  note: "",
  stage: "new",
};

/* ------------------------------------------------------------------ */
export default function App() {
  const [leads, setLeads] = useState([]);
  const [ready, setReady] = useState(false);
  const [query, setQuery] = useState("");
  const [stageFilter, setStageFilter] = useState("all");
  const [editor, setEditor] = useState(null); // lead being added/edited, or null
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState("");
  const fileRef = useRef(null);

  useEffect(() => {
    let alive = true;
    loadLeads().then((l) => {
      if (alive) {
        setLeads(l);
        setReady(true);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (ready) saveLeads(leads);
  }, [leads, ready]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return leads
      .filter((l) => (stageFilter === "all" ? true : l.stage === stageFilter))
      .filter((l) => {
        if (!q) return true;
        return [l.name, l.phone, l.email, l.vehicle, l.source, l.note]
          .join(" ")
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }, [leads, query, stageFilter]);

  function upsertLead(draft) {
    setLeads((prev) => {
      if (draft.id) {
        return prev.map((l) => (l.id === draft.id ? { ...l, ...draft } : l));
      }
      return [{ ...draft, id: newId(), createdAt: Date.now() }, ...prev];
    });
    setEditor(null);
  }

  function removeLead(id) {
    setLeads((prev) => prev.filter((l) => l.id !== id));
  }

  function setStage(id, stage) {
    setLeads((prev) => prev.map((l) => (l.id === id ? { ...l, stage } : l)));
  }

  async function onPickScreenshot(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = ""; // allow re-selecting the same file
    if (!file) return;
    setImportError("");
    setImporting(true);
    try {
      const imageBase64 = await fileToBase64(file);
      const res = await fetch("/.netlify/functions/extract-lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64,
          mediaType: file.type || "image/png",
          sourceList: SOURCES,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Import failed");
      }
      setEditor({
        ...EMPTY_LEAD,
        name: data.name || "",
        phone: data.phone || "",
        email: data.email || "",
        vehicle: data.vehicle || "",
        source: data.source || "Referral",
        note: data.note || "",
      });
    } catch (err) {
      setImportError(String(err.message || err));
    } finally {
      setImporting(false);
    }
  }

  const counts = useMemo(() => {
    const c = { all: leads.length };
    for (const s of STAGES) c[s.key] = 0;
    for (const l of leads) c[l.stage] = (c[l.stage] || 0) + 1;
    return c;
  }, [leads]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-mark">{REP.dealership}</span>
            <h1>Lead Board</h1>
          </div>
          <button
            className="btn btn-primary btn-add"
            onClick={() => setEditor({ ...EMPTY_LEAD })}
          >
            <UserPlus size={18} strokeWidth={2.25} />
            <span>New lead</span>
          </button>
        </div>

        <div className="tools">
          <label className="search">
            <Search size={16} />
            <input
              type="search"
              inputMode="search"
              placeholder="Search leads, vehicles, notes…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>

          {SCREENSHOT_IMPORT_ENABLED && (
            <>
              <button
                className="btn btn-ghost"
                onClick={() => fileRef.current && fileRef.current.click()}
                disabled={importing}
                title="Import a lead from a screenshot"
              >
                {importing ? (
                  <Loader2 size={18} className="spin" />
                ) : (
                  <Camera size={18} />
                )}
                <span>{importing ? "Reading…" : "Screenshot"}</span>
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                hidden
                onChange={onPickScreenshot}
              />
            </>
          )}
        </div>

        {importError && (
          <p className="import-error" role="alert">
            {importError}
          </p>
        )}

        <nav className="stage-tabs" aria-label="Filter by stage">
          <StageTab
            active={stageFilter === "all"}
            label="All"
            count={counts.all}
            onClick={() => setStageFilter("all")}
          />
          {STAGES.map((s) => (
            <StageTab
              key={s.key}
              active={stageFilter === s.key}
              label={s.label}
              count={counts[s.key] || 0}
              stage={s.key}
              onClick={() => setStageFilter(s.key)}
            />
          ))}
        </nav>
      </header>

      <main className="board">
        {!ready ? (
          <SkeletonList />
        ) : filtered.length === 0 ? (
          <EmptyState
            hasLeads={leads.length > 0}
            onAdd={() => setEditor({ ...EMPTY_LEAD })}
          />
        ) : (
          <ul className="lead-list">
            {filtered.map((lead) => (
              <LeadCard
                key={lead.id}
                lead={lead}
                onEdit={() => setEditor(lead)}
                onDelete={() => removeLead(lead.id)}
                onStage={(stage) => setStage(lead.id, stage)}
              />
            ))}
          </ul>
        )}
      </main>

      {editor && (
        <LeadEditor
          initial={editor}
          onCancel={() => setEditor(null)}
          onSave={upsertLead}
        />
      )}
    </div>
  );
}

function StageTab({ active, label, count, stage, onClick }) {
  return (
    <button
      className={`stage-tab${active ? " is-active" : ""}`}
      data-stage={stage || "all"}
      onClick={onClick}
    >
      {label}
      <span className="stage-count">{count}</span>
    </button>
  );
}

function LeadCard({ lead, onEdit, onDelete, onStage }) {
  const [confirming, setConfirming] = useState(false);
  const stageLabel =
    STAGES.find((s) => s.key === lead.stage)?.label || "New";

  return (
    <li className="lead-card" data-stage={lead.stage || "new"}>
      <div className="lead-head">
        <div className="lead-id">
          <h2>{lead.name || "Unnamed lead"}</h2>
          {lead.vehicle && (
            <p className="lead-vehicle">
              <Car size={14} strokeWidth={2.25} />
              {lead.vehicle}
            </p>
          )}
        </div>
        <div className="lead-tags">
          <span className={`chip chip-stage stage-${lead.stage || "new"}`}>
            {stageLabel}
          </span>
          {lead.source && <span className="chip chip-source">{lead.source}</span>}
        </div>
      </div>

      {lead.note && <p className="lead-note">{lead.note}</p>}

      <div className="lead-contact">
        {lead.phone && <span>{lead.phone}</span>}
        {lead.email && <span className="muted">{lead.email}</span>}
      </div>

      <div className="lead-actions">
        <a
          className={`btn action text${!lead.phone ? " is-disabled" : ""}`}
          href={lead.phone ? textHref(lead) : undefined}
          aria-disabled={!lead.phone}
        >
          <MessageSquareText size={17} strokeWidth={2.25} />
          Text
        </a>
        <a
          className={`btn action email${!lead.email ? " is-disabled" : ""}`}
          href={lead.email ? emailHref(lead) : undefined}
          aria-disabled={!lead.email}
        >
          <Mail size={17} strokeWidth={2.25} />
          Email
        </a>
        <a
          className={`btn action call${!lead.phone ? " is-disabled" : ""}`}
          href={lead.phone ? `tel:${digitsOnly(lead.phone)}` : undefined}
          aria-disabled={!lead.phone}
        >
          <Phone size={17} strokeWidth={2.25} />
          Call
        </a>
      </div>

      <div className="lead-foot">
        <label className="stage-select">
          Stage
          <select
            value={lead.stage || "new"}
            onChange={(e) => onStage(e.target.value)}
          >
            {STAGES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>

        <div className="lead-edit-btns">
          <button className="icon-btn" onClick={onEdit} title="Edit lead">
            <Pencil size={16} />
          </button>
          {confirming ? (
            <span className="confirm">
              <button className="icon-btn danger" onClick={onDelete}>
                Delete
              </button>
              <button className="icon-btn" onClick={() => setConfirming(false)}>
                Keep
              </button>
            </span>
          ) : (
            <button
              className="icon-btn"
              onClick={() => setConfirming(true)}
              title="Delete lead"
            >
              <Trash2 size={16} />
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

function LeadEditor({ initial, onCancel, onSave }) {
  const [draft, setDraft] = useState(initial);
  const set = (k) => (e) => setDraft((d) => ({ ...d, [k]: e.target.value }));

  function submit(e) {
    e.preventDefault();
    if (!draft.name.trim() && !draft.phone.trim() && !draft.email.trim()) return;
    onSave(draft);
  }

  return (
    <div className="sheet-backdrop" onClick={onCancel}>
      <form
        className="sheet"
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <div className="sheet-head">
          <h2>{draft.id ? "Edit lead" : "New lead"}</h2>
          <button
            type="button"
            className="icon-btn"
            onClick={onCancel}
            aria-label="Close"
          >
            <X size={20} />
          </button>
        </div>

        <div className="sheet-body">
          <Field label="Name">
            <input value={draft.name} onChange={set("name")} autoFocus />
          </Field>
          <div className="row">
            <Field label="Phone">
              <input
                value={draft.phone}
                onChange={set("phone")}
                inputMode="tel"
                placeholder="+1 (555) 000-0000"
              />
            </Field>
            <Field label="Email">
              <input
                value={draft.email}
                onChange={set("email")}
                inputMode="email"
                placeholder="name@email.com"
              />
            </Field>
          </div>
          <Field label="Vehicle of interest">
            <input
              value={draft.vehicle}
              onChange={set("vehicle")}
              placeholder="e.g. 2025 Ford Maverick"
            />
          </Field>
          <div className="row">
            <Field label="Source">
              <select value={draft.source} onChange={set("source")}>
                {SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Stage">
              <select value={draft.stage} onChange={set("stage")}>
                {STAGES.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Note">
            <textarea
              value={draft.note}
              onChange={set("note")}
              rows={3}
              placeholder="What are they looking for?"
            />
          </Field>
        </div>

        <div className="sheet-foot">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            {draft.id ? "Save changes" : "Add lead"}
          </button>
        </div>
      </form>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

function EmptyState({ hasLeads, onAdd }) {
  return (
    <div className="empty">
      <div className="empty-mark">
        <Car size={30} strokeWidth={1.75} />
      </div>
      <h2>{hasLeads ? "No leads match" : "No leads yet"}</h2>
      <p>
        {hasLeads
          ? "Try clearing the search or switching stage filters."
          : "Add a lead by hand, or snap a screenshot of a text, form, or message to import it automatically."}
      </p>
      {!hasLeads && (
        <button className="btn btn-primary" onClick={onAdd}>
          <Plus size={18} strokeWidth={2.25} />
          Add your first lead
        </button>
      )}
    </div>
  );
}

function SkeletonList() {
  return (
    <ul className="lead-list">
      {[0, 1, 2].map((i) => (
        <li key={i} className="lead-card skeleton" aria-hidden="true">
          <div className="sk sk-title" />
          <div className="sk sk-line" />
          <div className="sk sk-actions" />
        </li>
      ))}
    </ul>
  );
}
