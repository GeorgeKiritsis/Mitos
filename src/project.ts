// Projects and circuit files: open a folder, list and open its circuits, make new ones, and the
// recent projects the welcome screen offers.
import { invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { circuitPath, emptyCircuit, invalidName, parse, serialize, type CircuitFile, type Sheet } from "./circuit";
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
    if (!(await flush())) return;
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
  if (!root || !(await flush())) return;
  try {
    const text = await invoke<string>("read_text", { root, rel });
    const result = parse(text);
    if ("error" in result) {
      setStatus(`${rel}: ${result.error}`, "err");
      return;
    }
    circuit = result.file;
    onDisk = text;
    unsaved = false;
    setCurrent(rel);
    store(LAST_KEY, { ...stored<Record<string, string>>(LAST_KEY, {}), [root]: rel });
    setStatus("");
    notifyChange();
  } catch (e) {
    setStatus(describeError(e).message, "err");
  }
}

// ---------- saving ----------
// Edits save themselves a moment after they are made. The file may also change under the app (a
// git checkout, another editor): that is never overwritten without asking.
/** The open file's contents as last read or written. */
let onDisk = "";
let unsaved = false;
let timer = 0;
let saving: Promise<boolean> = Promise.resolve(true);

/** Takes an edited sheet and saves it soon. */
export function sheetChanged(sheet: Sheet) {
  if (!circuit) return;
  circuit = { ...circuit, circuits: { ...circuit.circuits, main: sheet } };
  unsaved = true;
  clearTimeout(timer);
  timer = window.setTimeout(flush, 400);
}

/** Saves what isn't saved yet. False if it couldn't, and the status line says why. */
export function flush(replace = false): Promise<boolean> {
  clearTimeout(timer);
  return (saving = saving.then(() => write(replace)));
}

async function write(replace: boolean): Promise<boolean> {
  if (!unsaved || !root || !current || !circuit) return true;
  const [rel, text] = [current, serialize(circuit)];
  try {
    if (!replace) {
      const there = await invoke<string>("read_text", { root, rel }).catch(() => onDisk); // deleted: write it again
      if (there !== onDisk && there !== text) {
        setStatus(`${rel} was changed by another program. File > Save keeps your version, File > Reload from Disk takes the other.`, "err");
        return false;
      }
    }
    unsaved = false;
    await invoke("write_text", { root, rel, contents: text });
    onDisk = text;
    return true;
  } catch (e) {
    unsaved = true;
    setStatus(`${rel} isn't saved: ${describeError(e).message}`, "err");
    return false;
  }
}

export async function saveNow() {
  if (await flush(true)) setStatus(`Saved ${current}`, "ok");
}

export async function reload() {
  if (!current) return;
  clearTimeout(timer);
  unsaved = false;
  await openCircuit(current);
}

window.addEventListener("blur", () => { flush(); });
window.addEventListener("focus", async () => {
  if (!root || !current || unsaved) return;
  const rel = current;
  const there = await invoke<string>("read_text", { root, rel }).catch(() => onDisk);
  if (there === onDisk || unsaved || current !== rel) return;
  await reload();
  setStatus(`${rel} changed on disk and was reloaded.`);
});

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

export async function closeProject() {
  if (!(await flush())) return;
  setRoot(null);
  setCurrent(null);
  circuit = null;
  circuits = [];
  notifyChange();
  showWelcome(true);
}

export const projectName = () => (root ? baseName(root) : "");
export const circuitName = () => (current ? current.replace(/\.mitos$/i, "") : "");
