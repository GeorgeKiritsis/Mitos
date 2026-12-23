// The circuit sheet: a Canvas2D view onto an endless grid, panned and zoomed. The editor draws
// the circuit on it.
//
// World units: one grid step is GRID units, and parts snap to it. At zoom 1 a unit is a CSS px.
import { appearanceListeners } from "./appearance";
import { $, clamp } from "./core";
import { resizeListeners } from "./layout";

export const GRID = 10;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 6;
/** Every MAJOR-th grid line is drawn stronger, so distances can be read at a glance. */
const MAJOR = 5;

const host = $("sheet");
const canvas = $<HTMLCanvasElement>("sheet-canvas");
const ctx = canvas.getContext("2d")!;

/** The world point at the sheet's top-left corner, and the zoom. */
export const view = { x: -40, y: -40, zoom: 1 };
/** The grid point under the pointer, or null when it is off the sheet. */
export let pointer: { x: number; y: number } | null = null;
/** Run when the view or the pointer changes (the status bar shows both). */
export const viewListeners: (() => void)[] = [];

/** What is drawn over the grid, in world units. */
let painter: ((ctx: CanvasRenderingContext2D) => void) | null = null;
export const setPainter = (fn: typeof painter) => { painter = fn; };

let colors = { dot: "", major: "" };
let frame = 0;

function readColors() {
  const style = getComputedStyle(document.documentElement);
  colors = { dot: style.getPropertyValue("--grid-dot").trim(), major: style.getPropertyValue("--grid-major").trim() };
}

/** Draws on the next frame; many calls in one frame draw once. */
export function redraw() {
  if (!frame) frame = requestAnimationFrame(draw);
}

function draw() {
  frame = 0;
  const dpr = window.devicePixelRatio || 1;
  const w = host.clientWidth;
  const h = host.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  drawGrid(w, h);
  const scale = view.zoom * dpr;
  ctx.setTransform(scale, 0, 0, scale, -view.x * scale, -view.y * scale);
  painter?.(ctx);
}

function drawGrid(w: number, h: number) {
  const step = GRID * view.zoom;
  // Below 6px the dots would turn into a grey wash: show only the major ones.
  const every = step >= 6 ? 1 : MAJOR;
  if (step * every < 6) return;
  const first = (v: number) => Math.ceil(v / (GRID * every)) * every;
  const size = Math.max(1, Math.min(2, view.zoom * 1.2));
  for (let gx = first(view.x); (gx * GRID - view.x) * view.zoom <= w; gx += every) {
    const sx = Math.round((gx * GRID - view.x) * view.zoom);
    for (let gy = first(view.y); (gy * GRID - view.y) * view.zoom <= h; gy += every) {
      const sy = Math.round((gy * GRID - view.y) * view.zoom);
      const major = gx % MAJOR === 0 && gy % MAJOR === 0;
      ctx.fillStyle = major ? colors.major : colors.dot;
      const s = major ? size + 0.5 : size;
      ctx.fillRect(sx - s / 2, sy - s / 2, s, s);
    }
  }
}

const notify = () => { for (const fn of viewListeners) fn(); };

/** A point on the sheet (CSS px from its corner) in world units. */
export const toWorld = (sx: number, sy: number) => ({ x: view.x + sx / view.zoom, y: view.y + sy / view.zoom });

/** Zooms by `factor`, keeping the world point under (sx, sy) where it is: the centre by default. */
export function zoomBy(factor: number, sx = host.clientWidth / 2, sy = host.clientHeight / 2) {
  const before = toWorld(sx, sy);
  view.zoom = clamp(view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
  view.x = before.x - sx / view.zoom;
  view.y = before.y - sy / view.zoom;
  redraw();
  notify();
}

export function resetView() {
  view.zoom = 1;
  view.x = -40;
  view.y = -40;
  redraw();
  notify();
}

/** Shows all of a box (world units), no larger than it is at zoom 1.5; the corner view if null. */
export function fitView(box: [number, number, number, number] | null) {
  if (!box || !host.clientWidth) return resetView();
  const [x0, y0, x1, y1] = box;
  const room = 40;
  view.zoom = clamp(Math.min((host.clientWidth - 2 * room) / (x1 - x0), (host.clientHeight - 2 * room) / (y1 - y0)), MIN_ZOOM, 1.5);
  view.x = (x0 + x1 - host.clientWidth / view.zoom) / 2;
  view.y = (y0 + y1 - host.clientHeight / view.zoom) / 2;
  redraw();
  notify();
}

/** Where an event is, in world units. */
export function worldAt(e: MouseEvent) {
  const box = host.getBoundingClientRect();
  return toWorld(e.clientX - box.left, e.clientY - box.top);
}

function trackPointer(e: PointerEvent | WheelEvent) {
  const w = worldAt(e);
  const next = { x: Math.round(w.x / GRID), y: Math.round(w.y / GRID) };
  if (pointer?.x === next.x && pointer?.y === next.y) return;
  pointer = next;
  notify();
}

// ---------- input ----------
// Trackpads scroll to pan and pinch to zoom (a pinch arrives as a wheel event with ctrlKey);
// a mouse wheel zooms with ⌘ or Ctrl held. Middle drag, or Space and drag, pans.
host.addEventListener("wheel", (e) => {
  e.preventDefault();
  const box = host.getBoundingClientRect();
  if (e.ctrlKey || e.metaKey) {
    zoomBy(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025)), e.clientX - box.left, e.clientY - box.top);
  } else {
    const unit = e.deltaMode === 1 ? 16 : 1;
    view.x += (e.deltaX * unit) / view.zoom;
    view.y += (e.deltaY * unit) / view.zoom;
    redraw();
  }
  trackPointer(e);
}, { passive: false });

let spaceHeld = false;
window.addEventListener("keydown", (e) => {
  if (e.code !== "Space" || e.repeat || (e.target as HTMLElement).closest("input, textarea, [contenteditable]")) return;
  if (!host.matches(":hover")) return;
  e.preventDefault();
  spaceHeld = true;
  host.classList.add("can-pan");
});
window.addEventListener("keyup", (e) => {
  if (e.code !== "Space") return;
  spaceHeld = false;
  host.classList.remove("can-pan");
});

host.addEventListener("pointerdown", (e) => {
  if (!(e.button === 1 || (e.button === 0 && spaceHeld))) return;
  e.preventDefault();
  host.setPointerCapture(e.pointerId);
  host.classList.add("panning");
  let last = { x: e.clientX, y: e.clientY };
  const move = (ev: PointerEvent) => {
    view.x -= (ev.clientX - last.x) / view.zoom;
    view.y -= (ev.clientY - last.y) / view.zoom;
    last = { x: ev.clientX, y: ev.clientY };
    redraw();
  };
  const up = () => {
    host.classList.remove("panning");
    host.removeEventListener("pointermove", move);
  };
  host.addEventListener("pointermove", move);
  host.addEventListener("pointerup", up, { once: true });
  host.addEventListener("pointercancel", up, { once: true });
});

host.addEventListener("pointermove", trackPointer);
host.addEventListener("pointerleave", () => {
  pointer = null;
  notify();
});

new ResizeObserver(redraw).observe(host);
resizeListeners.push(redraw);
appearanceListeners.push(() => {
  readColors();
  redraw();
});
readColors();
