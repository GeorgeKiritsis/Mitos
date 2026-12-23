// Editing the circuit on the sheet: placing, wiring, selecting, moving, undo. There are no
// modes to switch: what a press does depends on what is under it. A pin starts a wire, a part
// moves, a switch flips when it is only clicked, and empty paper starts a selection.
import { GRID, fitView, redraw, setPainter, view, worldAt } from "./canvas";
import { emptySheet, newIds, type Part, type Point, type Sheet, type Wire } from "./circuit";
import { $, appEl, changeListeners, keyName, setStatus, typing } from "./core";
import { bounds, drawScene } from "./draw";
import { Level } from "./engine";
import { KINDS } from "./parts";
import { circuit, sheetChanged } from "./project";
import { boxOf, keyOf, pinsOf, turn } from "./shapes";
import { compiled, inputValue, isInput, levels, setInput, simListeners, simulate, simulateNew, toggleInput } from "./simulate";
import { clearance, corners, endAt, joined, relocate, route, Terrain, tidy, walk } from "./wiring";

const host = $("sheet");

export let sheet: Sheet = emptySheet();
/** Ids of the selected parts and wires. */
export let selected = new Set<string>();
/** Run when the sheet or the selection changes. */
export const editListeners: (() => void)[] = [];

const undos: Sheet[] = [];
const redos: Sheet[] = [];
const UNDO_MAX = 300;

/** What the pointer is in the middle of. */
type Action =
  | { kind: "none" }
  | { kind: "place"; part: Omit<Part, "id" | "x" | "y">; at: Point | null }
  | { kind: "wire"; from: Point; done: Point[]; path: Point[]; land: Terrain; net: number; dragging: boolean }
  | { kind: "move"; from: Point; by: Point; preview: Sheet }
  | { kind: "marquee"; box: [number, number, number, number]; keep: Set<string> };
let action: Action = { kind: "none" };
let target: Point | null = null;

export const canUndo = () => undos.length > 0;
export const canRedo = () => redos.length > 0;
export const hasSelection = () => selected.size > 0;
export const isOpen = () => circuit !== null;

function announce() {
  for (const fn of editListeners) fn();
  redraw();
}

// ---------- changing ----------
/** Makes `next` the sheet, as one step to undo. */
function commit(next: Sheet, select?: Iterable<string>) {
  next = tidy(next);
  undos.push(sheet);
  if (undos.length > UNDO_MAX) undos.shift();
  redos.length = 0;
  show(next, select ?? selected);
}

function show(next: Sheet, select: Iterable<string>) {
  sheet = next;
  const there = new Set([...sheet.parts, ...sheet.wires].map((x) => x.id));
  selected = new Set([...select].filter((id) => there.has(id)));
  simulate(sheet);
  sheetChanged(sheet);
  announce();
}

export function undo() {
  cancel();
  const last = undos.pop();
  if (!last) return;
  redos.push(sheet);
  show(last, selected);
}

export function redo() {
  cancel();
  const next = redos.pop();
  if (!next) return;
  undos.push(sheet);
  show(next, selected);
}

function select(ids: Iterable<string>) {
  selected = new Set(ids);
  announce();
}

export const selectAll = () => select([...sheet.parts, ...sheet.wires].map((x) => x.id));
export const selectedParts = () => sheet.parts.filter((p) => selected.has(p.id));

/** Changes a part's settings; its wires follow pins that move. */
export function setPart(id: string, change: Partial<Part>) {
  const part = sheet.parts.find((p) => p.id === id);
  if (!part) return;
  const next: Part = { ...part, ...change };
  for (const key of Object.keys(change) as (keyof Part)[]) if (next[key] === undefined || next[key] === "") delete next[key];
  if (JSON.stringify(next) === JSON.stringify(part)) return;
  commit(relocate(sheet, new Map([[id, next]]), new Set(), [0, 0]));
}

export function removeSelected() {
  if (!selected.size) return;
  commit({ parts: sheet.parts.filter((p) => !selected.has(p.id)), wires: sheet.wires.filter((w) => !selected.has(w.id)) }, []);
}

function moveSelected(by: Point, preview = false): Sheet {
  const parts = new Map(selectedParts().map((p) => [p.id, { ...p, x: p.x + by[0], y: p.y + by[1] }]));
  const wires = new Set(sheet.wires.filter((w) => selected.has(w.id)).map((w) => w.id));
  return relocate(sheet, parts, wires, by, preview);
}

export function rotate() {
  if (action.kind === "place") {
    action.part = { ...action.part, rot: ((action.part.rot ?? 0) + 1) % 4 };
    return redraw();
  }
  const parts = selectedParts();
  if (!parts.length) return;
  // around the middle of them all; a single part turns where it is
  const middle = (axis: "x" | "y") => Math.round((Math.min(...parts.map((p) => p[axis])) + Math.max(...parts.map((p) => p[axis]))) / 2);
  const [cx, cy] = [middle("x"), middle("y")];
  const turned = parts.map((p): [string, Part] => {
    const [x, y] = turn([p.x - cx, p.y - cy], 1);
    return [p.id, { ...p, x: cx + x, y: cy + y, rot: ((p.rot ?? 0) + 1) % 4 }];
  });
  commit(relocate(sheet, new Map(turned), new Set(), [0, 0]));
}

// ---------- clipboard ----------
let clip: Sheet = emptySheet();
export const canPaste = () => clip.parts.length + clip.wires.length > 0;

export function copy() {
  if (!selected.size) return;
  clip = { parts: selectedParts(), wires: sheet.wires.filter((w) => selected.has(w.id)) };
}

export function cut() {
  copy();
  removeSelected();
}

export function paste() {
  add(clip);
}

export function duplicate() {
  add({ parts: selectedParts(), wires: sheet.wires.filter((w) => selected.has(w.id)) });
}

/** Adds a copy, below whatever is in its way so that it joins nothing. */
function add(what: Sheet) {
  if (!what.parts.length && !what.wires.length) return;
  const by = clearance(sheet, what);
  const partId = newIds(sheet, "p"), wireId = newIds(sheet, "w");
  const parts = what.parts.map((p) => ({ ...p, id: partId(), y: p.y + by }));
  const wires = what.wires.map((w) => ({ id: wireId(), points: w.points.map(([x, y]): Point => [x, y + by]) }));
  commit({ parts: [...sheet.parts, ...parts], wires: [...sheet.wires, ...wires] }, [...parts, ...wires].map((x) => x.id));
  const box = bounds({ parts, wires })!;
  if (box[1] < view.y || box[3] > view.y + host.clientHeight / view.zoom || box[0] < view.x || box[2] > view.x + host.clientWidth / view.zoom) fit();
}

// ---------- placing ----------
/** Takes a part from the library: it follows the pointer until it is put down. */
export function startPlacing(kind: string) {
  if (!isOpen()) return;
  cancel();
  action = { kind: "place", part: { kind }, at: null };
  setStatus(`${KINDS.get(kind)?.name}: click on the sheet to place it. R turns it, Shift-click places several, Esc cancels.`);
  announce();
}

function place(at: Point, more: boolean) {
  if (action.kind !== "place") return;
  const id = newIds(sheet, "p")();
  const part: Part = { id, x: at[0], y: at[1], ...action.part };
  if (!part.rot) delete part.rot;
  if (!more) { action = { kind: "none" }; setStatus(""); }
  commit({ parts: [...sheet.parts, part], wires: sheet.wires }, [id]);
}

/** Drops whatever is going on. True if there was something. */
export function cancel(): boolean {
  if (action.kind === "none") return false;
  if (action.kind === "place") setStatus("");
  if (action.kind === "marquee") selected = action.keep;
  action = { kind: "none" };
  announce();
  return true;
}

// ---------- what is where ----------
const gridAt = (e: MouseEvent): Point => { const w = worldAt(e); return [Math.round(w.x / GRID), Math.round(w.y / GRID)]; };

type Hit = { on: "end"; at: Point } | { on: "part"; part: Part } | { on: "wire"; wire: Wire; at: Point } | null;

function hit(e: MouseEvent): Hit {
  const { x, y } = worldAt(e);
  const near = Math.max(5, 7 / view.zoom);
  const close = ([px, py]: Point) => Math.hypot(px * GRID - x, py * GRID - y) <= near;
  const inside = [...sheet.parts].reverse().find((p) => { const [x0, y0, x1, y1] = boxOf(p); return x >= x0 && x <= x1 && y >= y0 && y <= y1; });
  if (inside) return { on: "part", part: inside };
  for (const p of sheet.parts) for (const pin of pinsOf(p)) if (close(pin.at)) return { on: "end", at: pin.at };
  for (const w of sheet.wires) for (const end of [w.points[0], w.points[w.points.length - 1]]) if (close(end)) return { on: "end", at: end };
  for (const wire of sheet.wires) for (let i = 1; i < wire.points.length; i++) {
    const [[ax, ay], [bx, by]] = [wire.points[i - 1], wire.points[i]];
    const cx = Math.min(Math.max(x / GRID, Math.min(ax, bx)), Math.max(ax, bx)), cy = Math.min(Math.max(y / GRID, Math.min(ay, by)), Math.max(ay, by));
    if (Math.hypot(cx * GRID - x, cy * GRID - y) <= near) return { on: "wire", wire, at: [Math.round(cx), Math.round(cy)] };
  }
  return null;
}

/** Where a wire that is let go here would join, if anywhere. */
const joint = (h: Hit): Point | null => (h && h.on !== "part" ? h.at : null);

// ---------- wiring ----------
function startWire(from: Point) {
  const find = joined(sheet);
  const land = new Terrain(sheet.parts, find);
  for (const w of sheet.wires) land.add(w.points);
  const on = sheet.wires.find((w) => walk(w.points).some((p) => p[0] === from[0] && p[1] === from[1]));
  const pin = sheet.parts.some((p) => pinsOf(p).some((q) => q.key === keyOf(...from)));
  const net = find(!pin && on ? keyOf(...on.points[0]) : keyOf(...from));
  action = { kind: "wire", from, done: [from], path: [from], land, net, dragging: true };
}

function leadWire(to: Point) {
  if (action.kind !== "wire") return;
  const last = action.done[action.done.length - 1];
  const start = action.done.length === 1 ? endAt(sheet.parts, last) : { at: last };
  action.path = corners([...action.done, ...route(start, endAt(sheet.parts, to), action.land, action.net)]);
}

function finishWire() {
  if (action.kind !== "wire") return;
  const points = action.path;
  action = { kind: "none" };
  target = null;
  if (points.length > 1) commit({ parts: sheet.parts, wires: [...sheet.wires, { id: newIds(sheet, "w")(), points }] }, []);
  else announce();
}

// ---------- the pointer ----------
let held: { x: number; y: number; hit: Hit; moved: boolean; button: string | null } | null = null;
/** How far, in px, the pointer may slip during a click. */
const SLIP = 4;

host.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || e.defaultPrevented || !isOpen()) return; // a pan was prevented in canvas.ts
  host.focus({ preventScroll: true });
  host.setPointerCapture(e.pointerId);
  const h = hit(e);
  held = { x: e.clientX, y: e.clientY, hit: h, moved: false, button: null };
  if (action.kind === "place") return;
  if (action.kind === "wire") { held.hit = null; return; }
  if (h?.on === "end") return startWire(h.at);
  if (h?.on === "part") {
    if (e.shiftKey) select(selected.has(h.part.id) ? [...selected].filter((id) => id !== h.part.id) : [...selected, h.part.id]);
    else if (!selected.has(h.part.id)) select([h.part.id]);
    if (h.part.kind === "button" && !e.shiftKey) setInput((held.button = h.part.id), 1);
  }
});

host.addEventListener("pointermove", (e) => {
  if (!isOpen()) return;
  const at = gridAt(e);
  if (held && !held.moved && Math.hypot(e.clientX - held.x, e.clientY - held.y) > SLIP) {
    held.moved = true;
    const h = held.hit;
    if (action.kind === "none") {
      if (h?.on === "wire" && !selected.has(h.wire.id)) startWire(h.at);
      else if (h && (h.on === "part" || h.on === "wire") && !e.shiftKey) {
        release();
        const w = { x: view.x + (held.x - host.getBoundingClientRect().left) / view.zoom, y: view.y + (held.y - host.getBoundingClientRect().top) / view.zoom };
        action = { kind: "move", from: [Math.round(w.x / GRID), Math.round(w.y / GRID)], by: [0, 0], preview: sheet };
      } else if (!h) {
        const w = worldAt(e);
        action = { kind: "marquee", box: [w.x, w.y, w.x, w.y], keep: e.shiftKey ? new Set(selected) : new Set() };
      }
    }
  }

  switch (action.kind) {
    case "place": action.at = at; break;
    case "wire": {
      const h = hit(e);
      target = joint(h);
      leadWire(target ?? at);
      break;
    }
    case "move": {
      const by: Point = [at[0] - action.from[0], at[1] - action.from[1]];
      if (by[0] === action.by[0] && by[1] === action.by[1]) return;
      action.by = by;
      action.preview = by[0] || by[1] ? moveSelected(by, true) : sheet;
      break;
    }
    case "marquee": {
      const w = worldAt(e);
      action.box = [action.box[0], action.box[1], w.x, w.y];
      const [x0, y0, x1, y1] = [Math.min(action.box[0], w.x), Math.min(action.box[1], w.y), Math.max(action.box[0], w.x), Math.max(action.box[1], w.y)];
      const parts = sheet.parts.filter((p) => { const b = boxOf(p); return b[0] < x1 && b[2] > x0 && b[1] < y1 && b[3] > y0; });
      const wires = sheet.wires.filter((v) => v.points.every(([px, py]) => px * GRID >= x0 && px * GRID <= x1 && py * GRID >= y0 && py * GRID <= y1));
      selected = new Set([...action.keep, ...[...parts, ...wires].map((x) => x.id)]);
      announce();
      return;
    }
    default: {
      if (held) return;
      const h = hit(e);
      const next = h?.on === "end" ? h.at : null;
      host.dataset.over = h?.on === "part" ? (isInput(h.part.kind) ? "input" : "part") : h ? "wire" : "";
      if (String(next) === String(target)) return;
      target = next;
    }
  }
  redraw();
});

/** Lets go of a held button. */
function release() {
  if (held?.button) setInput(held.button, 0);
  if (held) held.button = null;
}

host.addEventListener("pointerup", (e) => {
  if (e.button !== 0 || !held) return;
  const { hit: h, moved } = held;
  release();
  held = null;
  switch (action.kind) {
    case "place": return place(gridAt(e), e.shiftKey);
    case "wire": {
      const end = joint(hit(e));
      // a click on a pin picks the wire up; the next click on something puts it down
      if (action.dragging && !moved) { action.dragging = false; setStatus("Click where the wire should go. Clicks on empty paper make corners; Esc cancels."); return; }
      if (action.dragging || end) { if (!action.dragging) setStatus(""); return finishWire(); }
      action.done = [...action.path];
      return;
    }
    case "move": {
      const { by } = action;
      action = { kind: "none" };
      return by[0] || by[1] ? commit(moveSelected(by)) : announce();
    }
    case "marquee": action = { kind: "none" }; return announce();
  }
  if (moved) return;
  if (h?.on === "wire") return select(e.shiftKey ? [...selected, h.wire.id] : [h.wire.id]);
  if (!h) { if (!e.shiftKey) select([]); return; }
  if (h.on === "part" && !e.shiftKey) {
    if (h.part.kind === "pin-in" || h.part.kind === "switch") toggleInput(h.part.id);
    select([h.part.id]);
  }
});

host.addEventListener("pointercancel", () => { release(); held = null; cancel(); });
host.addEventListener("dblclick", () => { if (action.kind === "wire") { setStatus(""); finishWire(); } });
host.addEventListener("pointerleave", () => {
  if (action.kind === "place") action.at = null;
  if (!held && action.kind !== "wire") target = null;
  redraw();
});

// A tile dragged from the library is let go over the sheet, which never saw it pressed.
window.addEventListener("pointermove", (e) => {
  if (action.kind !== "place" || !e.buttons || held) return;
  const box = host.getBoundingClientRect();
  const over = e.clientX > box.left && e.clientX < box.right && e.clientY > box.top && e.clientY < box.bottom;
  action.at = over ? gridAt(e) : null;
  redraw();
});
window.addEventListener("pointerup", (e) => {
  if (action.kind !== "place" || held || !action.at || !(e.target instanceof Node)) return;
  if (!host.contains(document.elementFromPoint(e.clientX, e.clientY))) return;
  place(gridAt(e), false);
});

// ---------- keys ----------
const ARROWS: Record<string, Point> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

window.addEventListener("keydown", (e) => {
  if (e.defaultPrevented || appEl.hidden || typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
  const arrow = ARROWS[e.key];
  if (e.key === "Escape") { if (!cancel()) select([]); setStatus(""); }
  else if (e.key === "Delete" || e.key === "Backspace") removeSelected();
  else if (keyName(e) === "r") rotate();
  else if (e.key === "Enter" && action.kind === "wire") { setStatus(""); finishWire(); }
  else if (e.key === "Enter" && action.kind === "place" && document.activeElement === host) place(action.at ?? centre(), e.shiftKey);
  else if (arrow && document.activeElement === host) {
    if (action.kind === "place") { const [x, y] = action.at ?? centre(); action.at = [x + arrow[0], y + arrow[1]]; redraw(); }
    else if (selected.size && action.kind === "none") commit(moveSelected(e.shiftKey ? [arrow[0] * 5, arrow[1] * 5] : arrow));
    else return;
  } else return;
  e.preventDefault();
});

/** The grid point in the middle of the view. */
const centre = (): Point => [Math.round((view.x + host.clientWidth / 2 / view.zoom) / GRID), Math.round((view.y + host.clientHeight / 2 / view.zoom) / GRID)];

/** For a part picked with the keyboard: shows it in the middle, for the arrows to move. */
export function placeWithKeys(kind: string) {
  startPlacing(kind);
  if (action.kind !== "place") return;
  action.at = centre();
  host.focus({ preventScroll: true });
  setStatus(`${KINDS.get(kind)?.name}: move it with the arrows or the pointer, Enter or a click places it.`);
}

// ---------- drawing ----------
const levelOf = (net: number | undefined): Level => (net === undefined || net < 0 ? Level.Floating : levels[net] ?? Level.Unknown);

setPainter((ctx) => {
  if (!isOpen()) return;
  const ghosts: Part[] = action.kind === "place" && action.at ? [{ id: "", x: action.at[0], y: action.at[1], ...action.part }] : [];
  drawScene(ctx, {
    sheet: action.kind === "move" ? action.preview : sheet,
    pinLevel: (p, i) => levelOf(compiled.pins.get(p.id)?.[i]),
    wireLevel: (w) => levelOf(compiled.wires.get(w.id)),
    inputValue: (p) => inputValue(p.id),
    selected, target, ghosts,
    draft: action.kind === "wire" ? action.path : null,
    marquee: action.kind === "marquee" ? action.box : null,
  });
  host.dataset.action = action.kind;
});

export const fit = () => fitView(bounds(sheet));

// ---------- opening ----------
let shown: object | null = null;

changeListeners.push(() => {
  if (circuit === shown) return;
  shown = circuit;
  action = { kind: "none" };
  held = null;
  target = null;
  undos.length = redos.length = 0;
  sheet = tidy(circuit?.circuits.main ?? emptySheet());
  selected = new Set();
  simulateNew(sheet);
  announce();
  fit();
});
/** The file as the editor has it now, so an edit isn't taken for another circuit being opened. */
editListeners.push(() => { shown = circuit; });
simListeners.push(redraw);
