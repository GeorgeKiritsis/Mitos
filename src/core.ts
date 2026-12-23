// Leaf module: DOM handles, shared state, the status line and small helpers. It imports no other
// app module, so anything may depend on it, including at load time.

export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
export const welcomeEl = $("welcome");
export const appEl = $("app");
export const layoutEl = $("layout");

// ---------- shared state ----------
// Read these directly (imports are live); write them through the setters.
/** The open project's folder. */
export let root: string | null = null;
/** The open circuit file, relative to `root`. */
export let current: string | null = null;

export const setRoot = (value: string | null) => { root = value; };
export const setCurrent = (value: string | null) => { current = value; };

/** Run whenever the project or the open circuit changes. */
export const changeListeners: (() => void)[] = [];
export const notifyChange = () => { for (const fn of changeListeners) fn(); };

/** Whether a key press is meant for a text field. */
export const typing = (e: Event) => (e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]") != null;

/** The key pressed, in lower case. On a Greek or other non-Latin layout, the Latin letter that is
 *  printed on it, so shortcuts work there too. */
export const keyName = (e: KeyboardEvent) => (/^[^\x00-\x7f]$/.test(e.key) && /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : e.key).toLowerCase();

/** An error from the backend in words for the user. Commands that fail in a way the user can fix
 *  return `{code, message, hint}` as JSON (`user_error` in lib.rs); anything else is shown as is. */
export function describeError(e: unknown): { code: string; message: string; hint: string; text: string } {
  const raw = e instanceof Error ? e.message : String(e);
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.message === "string") {
      const hint = typeof parsed.hint === "string" ? parsed.hint : "";
      return { code: String(parsed.code ?? ""), message: parsed.message, hint, text: hint ? `${parsed.message} ${hint}` : parsed.message };
    }
  } catch {}
  return { code: "", message: raw.split("\n")[0], hint: "", text: raw };
}

export type StatusKind = "" | "busy" | "ok" | "err";

export function setStatus(msg: string, kind: StatusKind = "") {
  const el = $("status");
  $("status-text").textContent = msg;
  el.className = "status " + kind;
  el.hidden = !msg;
}

export const baseName = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;

export const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

export const svg = (body: string, size = 16) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

// In `tauri dev`, localStorage `mitos.platform` = "pc" shows the Windows/Linux labels on a Mac.
const pcPreview = import.meta.env.DEV && (() => { try { return localStorage.getItem("mitos.platform") === "pc"; } catch { return false; } })();
export const isMac = /Mac/.test(navigator.platform || navigator.userAgent) && !pcPreview;

/** Whether the page runs inside the app (and not in a plain browser during `npm run dev`). */
export const inTauri = "__TAURI_INTERNALS__" in window;

/** Reads a stored JSON value, or `fallback` on first run or a broken entry. */
export function stored<T>(key: string, fallback: T): T {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    return saved ?? fallback;
  } catch {
    return fallback;
  }
}

export function store(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private window */ }
}
