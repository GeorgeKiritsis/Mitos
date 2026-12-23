// Projects and circuit files: open a folder, list and open its circuits, make new ones, and the
// recent projects the welcome screen offers.
import { invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { circuitPath, emptyCircuit, invalidName, parse, serialize, type CircuitFile } from "./circuit";
import { appEl, baseName, current, describeError, inTauri, notifyChange, root, setCurrent, setRoot, setStatus, store, stored, welcomeEl } from "./core";
import { promptInput } from "./palette";

const RECENT_KEY = "mitos.recent";
const RECENT_MAX = 8;
/** The circuit each project had open last, by project folder. */
const LAST_KEY = "mitos.lastCircuit";

export let circuits: string[] = [];
/** The open circuit, as read from its file. */
export let circuit: CircuitFile | null = null;

export const recentProjects = (): string[] => stored<string[]>(RECENT_KEY, []).filter((p) => typeof p === "string");

export function forgetRecent(path: string) {
  store(RECENT_KEY, recentProjects().filter((p) => p !== path));
}

function remember(path: string) {
  store(RECENT_KEY, [path, ...recentProjects().filter((p) => p !== path)].slice(0, RECENT_MAX));
}

export function showWelcome(show: boolean) {
  welcomeEl.hidden = !show;
  appEl.hidden = show;
  window.dispatchEvent(new Event(show ? "mitos:welcome" : "mitos:app"));
}

/** The welcome screen's error line; empty hides it. */
export function welcomeError(text: string) {
  const el = document.getElementById("welcome-error")!;
  el.textContent = text;
  el.hidden = !text;
}

/** Asks for a folder and opens it. A folder without circuits becomes a project with one. */
export async function openFolder() {
  if (!inTauri) {
    welcomeError("Open the app with npm run tauri dev to open a folder; the browser can't reach your files.");
    return;
  }
  const picked = await openDialog({ directory: true, title: "Open a folder as a Mitos project" });
  if (typeof picked === "string") await openProject(picked);
}

export async function openProject(path: string) {
  try {
    const first = await invoke<string>("init_project", { root: path });
    setRoot(path);
    remember(path);
    await refreshCircuits();
    const last = stored<Record<string, string>>(LAST_KEY, {})[path];
    showWelcome(false);
    await openCircuit(last && circuits.includes(last) ? last : first);
  } catch (e) {
    const err = describeError(e);
    if (err.code === "no-project") forgetRecent(path);
    welcomeError(err.text);
    if (!appEl.hidden) setStatus(err.message, "err");
  }
}

export async function refreshCircuits() {
  circuits = root ? await invoke<string[]>("list_circuits", { root }) : [];
  notifyChange();
}

export async function openCircuit(rel: string) {
  if (!root) return;
  try {
    const result = parse(await invoke<string>("read_text", { root, rel }));
    if ("error" in result) {
      setStatus(`${rel}: ${result.error}`, "err");
      return;
    }
    circuit = result.file;
    setCurrent(rel);
    store(LAST_KEY, { ...stored<Record<string, string>>(LAST_KEY, {}), [root]: rel });
    setStatus("");
    notifyChange();
  } catch (e) {
    setStatus(describeError(e).message, "err");
  }
}

export function newCircuit() {
  if (!root) return;
  promptInput({
    placeholder: "Name of the new circuit",
    hint: "A file in the project, e.g. alu or cpu/registers. Enter to create it.",
    validate: (name) => invalidName(name, circuits),
    submit: async (name) => {
      const rel = circuitPath(name);
      try {
        await invoke("write_text", { root, rel, contents: serialize(emptyCircuit()) });
        await refreshCircuits();
        await openCircuit(rel);
        setStatus(`Created ${rel}`, "ok");
      } catch (e) {
        setStatus(describeError(e).message, "err");
      }
    },
  });
}

export function closeProject() {
  setRoot(null);
  setCurrent(null);
  circuit = null;
  circuits = [];
  notifyChange();
  showWelcome(true);
}

export const projectName = () => (root ? baseName(root) : "");
export const circuitName = () => (current ? current.replace(/\.mitos$/i, "") : "");
