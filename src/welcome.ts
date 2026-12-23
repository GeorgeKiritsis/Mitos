// The welcome screen: open or start a project, recent projects, shortcuts, and beside them a
// small circuit that shows what Mitos is for. The circuit draws itself, its inputs switch on,
// the values run through to the output, and then the "why" thread follows the output back to
// the inputs that decided it, passing over the one that didn't.
import { formatKeys, getCommand } from "./commands";
import { $, baseName, isMac, svg } from "./core";
import { forgetRecent, openProject, recentProjects } from "./project";

const FOLDER = svg('<path d="M2 4.25a1 1 0 011-1h3l1.5 1.5H13a1 1 0 011 1v6.5a1 1 0 01-1 1H3a1 1 0 01-1-1v-8z"/>', 14);
const CLOSE = svg('<path d="M4 4l8 8M12 4l-8 8"/>', 12);

export function renderRecent() {
  const paths = recentProjects();
  const list = $("recent-list");
  $("recent").hidden = !paths.length;
  list.replaceChildren();
  for (const path of paths) {
    const li = document.createElement("li");
    const open = document.createElement("button");
    open.className = "recent-open";
    open.title = path;
    open.innerHTML = FOLDER;
    const name = document.createElement("span");
    name.className = "recent-name";
    name.textContent = baseName(path);
    const where = document.createElement("span");
    where.className = "recent-path";
    where.textContent = path.replace(/^\/Users\/[^/]+/, "~");
    open.append(name, where);
    open.onclick = () => openProject(path);
    const remove = document.createElement("button");
    remove.className = "icon-btn";
    remove.title = "Remove from the list";
    remove.setAttribute("aria-label", `Remove ${baseName(path)} from recent projects`);
    remove.innerHTML = CLOSE;
    remove.onclick = () => {
      forgetRecent(path);
      renderRecent();
    };
    li.append(open, remove);
    list.appendChild(li);
  }
}

const SHORTCUTS = ["file.open", "file.newCircuit", "view.palette", "view.timeline"];

export function renderShortcuts() {
  const list = $("shortcut-list");
  list.replaceChildren();
  for (const id of SHORTCUTS) {
    const c = getCommand(id);
    if (!c?.keys) continue;
    const li = document.createElement("li");
    li.textContent = c.title;
    const keys = document.createElement("span");
    keys.className = "shortcut-keys";
    keys.textContent = formatKeys(c.keys);
    li.appendChild(keys);
    list.appendChild(li);
  }
  // the "why" query is a click, not a command
  const li = document.createElement("li");
  li.textContent = "Ask why a wire has its value";
  const keys = document.createElement("span");
  keys.className = "shortcut-keys";
  keys.textContent = isMac ? "⌥-click" : "Alt+click";
  li.appendChild(keys);
  list.appendChild(li);
}

// ---------- the demo circuit ----------
// A, B and C feed (A AND B) OR C. With A = B = 1 and C = 0 the output is 1 because of the AND
// alone, so the thread runs back through it to A and B and never touches C.
const STAGE = `
<svg class="demo" viewBox="0 0 520 290" role="img" aria-label="A small circuit: A and B into an AND gate, its output and C into an OR gate, lighting an LED. A thread traces back from the LED through the OR and AND gates to A and B.">
  <g class="wires">
    <path id="w-a" class="wire" d="M62 70 H140 V85 H200"/>
    <path id="w-b" class="wire" d="M62 130 H140 V115 H200"/>
    <path id="w-c" class="wire" d="M62 220 H300 V175 H338"/>
    <path id="w-and" class="wire" d="M260 100 H300 V145 H338"/>
    <path id="w-or" class="wire" d="M400 160 H456"/>
  </g>
  <g class="threads">
    <path id="t-or" class="thread" d="M400 160 H456"/>
    <path id="t-and" class="thread" d="M260 100 H300 V145 H338"/>
    <path id="t-a" class="thread" d="M62 70 H140 V85 H200"/>
    <path id="t-b" class="thread" d="M62 130 H140 V115 H200"/>
  </g>
  <path id="g-and" class="gate" d="M200 70 H230 A30 30 0 0 1 230 130 H200 Z"/>
  <path id="g-or" class="gate" d="M330 130 Q350 160 330 190 Q378 190 400 160 Q378 130 330 130 Z"/>
  <g class="pins">
    <g id="p-a" class="pin"><rect x="38" y="58" width="24" height="24" rx="4"/><text x="50" y="75">0</text></g>
    <g id="p-b" class="pin"><rect x="38" y="118" width="24" height="24" rx="4"/><text x="50" y="135">0</text></g>
    <g id="p-c" class="pin"><rect x="38" y="208" width="24" height="24" rx="4"/><text x="50" y="225">0</text></g>
    <text class="label" x="22" y="75">A</text>
    <text class="label" x="22" y="135">B</text>
    <text class="label" x="22" y="225">C</text>
  </g>
  <circle id="led" class="led" cx="470" cy="160" r="13"/>
  <text class="label" x="470" y="194">OUT</text>
  <g id="ask" class="callout"><text x="470" y="128">Why is OUT 1?</text></g>
  <g id="aside" class="callout aside"><text x="150" y="252">C doesn’t matter: the AND is already 1</text></g>
</svg>
<p id="why-crumbs" class="why-crumbs">
  <span>OUT = 1</span><i>←</i><span>OR, its input from AND is 1</span><i>←</i><span>AND, A = 1 and B = 1</span>
</p>`;

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((done, fail) => {
    const id = setTimeout(done, ms);
    signal.addEventListener("abort", () => { clearTimeout(id); fail(signal.reason); }, { once: true });
  });

const el = (id: string) => document.getElementById(id) as unknown as SVGElement;
const length = (id: string) => (document.getElementById(id) as unknown as SVGPathElement).getTotalLength();

function setValue(ids: string[], v: "0" | "1" | null) {
  for (const id of ids) {
    const node = el(id);
    if (v === null) node.removeAttribute("data-v");
    else node.setAttribute("data-v", v);
    const text = node.querySelector("text");
    if (text) text.textContent = v ?? "0";
  }
}

/** Draws a path from start to end (or end to start, as the thread does) over `ms`. */
function draw(id: string, ms: number, backwards = false) {
  const len = length(id);
  const node = el(id);
  node.style.strokeDasharray = `${len} ${len}`;
  return node.animate({ strokeDashoffset: [backwards ? -len : len, 0] }, { duration: ms, easing: "cubic-bezier(.45,0,.25,1)", fill: "forwards" }).finished;
}

function hideThreads() {
  for (const id of ["t-or", "t-and", "t-a", "t-b"]) {
    const node = el(id);
    node.getAnimations().forEach((a) => a.cancel());
    const len = length(id);
    node.style.strokeDasharray = `${len} ${len}`;
    node.style.strokeDashoffset = String(len);
  }
}

const VALUES = { one: ["p-a", "w-a", "p-b", "w-b"], zero: ["p-c", "w-c"] };

function reset() {
  const stage = $("stage");
  stage.classList.remove("asked", "explained");
  stage.getAnimations({ subtree: true }).forEach((a) => a.cancel());
  setValue([...VALUES.one, ...VALUES.zero, "w-and", "w-or", "led"], null);
  for (const id of ["g-and", "g-or", "p-a", "p-b"]) el(id).classList.remove("why");
  hideThreads();
}

/** The end state, for Reduce Motion: everything shown at once. */
function still() {
  reset();
  setValue(VALUES.one, "1");
  setValue(VALUES.zero, "0");
  setValue(["w-and", "w-or", "led"], "1");
  for (const id of ["t-or", "t-and", "t-a", "t-b"]) el(id).style.strokeDashoffset = "0";
  for (const id of ["g-and", "g-or", "p-a", "p-b"]) el(id).classList.add("why");
  $("stage").classList.add("asked", "explained");
}

async function play(signal: AbortSignal) {
  const stage = $("stage");
  for (;;) {
    reset();
    stage.classList.remove("faded");
    await Promise.all(["w-a", "w-b", "w-c", "w-and", "w-or", "g-and", "g-or"].map((id, i) =>
      sleep(i * 90, signal).then(() => draw(id, 700))));
    await sleep(400, signal);
    setValue(VALUES.one, "1");
    setValue(VALUES.zero, "0");
    await sleep(450, signal);
    setValue(["w-and"], "1");
    await sleep(450, signal);
    setValue(["w-or", "led"], "1");
    await sleep(1000, signal);
    stage.classList.add("asked");
    await sleep(700, signal);
    await draw("t-or", 420, true);
    el("g-or").classList.add("why");
    await sleep(160, signal);
    await draw("t-and", 620, true);
    el("g-and").classList.add("why");
    await sleep(160, signal);
    await Promise.all([draw("t-a", 600, true), draw("t-b", 600, true)]);
    el("p-a").classList.add("why");
    el("p-b").classList.add("why");
    stage.classList.add("explained");
    await sleep(4200, signal);
    stage.classList.add("faded");
    await sleep(700, signal);
  }
}

let running: AbortController | null = null;
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function start() {
  stop();
  if (reduceMotion.matches) return still();
  running = new AbortController();
  play(running.signal).catch(() => { /* stopped */ });
}

function stop() {
  running?.abort();
  running = null;
}

export function setupWelcome() {
  $("stage").innerHTML = STAGE;
  $("app-version").textContent = __APP_VERSION__;
  renderRecent();
  renderShortcuts();
  window.addEventListener("mitos:welcome", () => {
    renderRecent();
    start();
  });
  window.addEventListener("mitos:app", stop);
  reduceMotion.addEventListener("change", () => { if (running || reduceMotion.matches) start(); });
  // nothing runs while the window is in the background
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
    else if (!$("welcome").hidden) start();
  });
  start();
}
