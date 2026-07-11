import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import "./index.css";

// Lightweight localStorage-backed stand-in for the window.storage API that
// Claude's artifact sandbox provides for free. Same shape, same call signature,
// so App.jsx (copied straight from the Claude artifact) doesn't need to change.
// Note: this only persists per-browser, per-device — clearing Safari's site data
// or switching phones will lose the board. Swap this for a real backend
// (Supabase, Firebase, a small API, etc.) if you need it to sync across devices.
window.storage = {
  async get(key) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return null;
      return { key, value: raw, shared: false };
    } catch (e) {
      return null;
    }
  },
  async set(key, value) {
    try {
      localStorage.setItem(key, value);
      return { key, value, shared: false };
    } catch (e) {
      return null;
    }
  },
  async delete(key) {
    try {
      localStorage.removeItem(key);
      return { key, deleted: true, shared: false };
    } catch (e) {
      return null;
    }
  },
  async list(prefix) {
    try {
      const keys = Object.keys(localStorage).filter((k) => !prefix || k.startsWith(prefix));
      return { keys, prefix, shared: false };
    } catch (e) {
      return null;
    }
  },
};

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
