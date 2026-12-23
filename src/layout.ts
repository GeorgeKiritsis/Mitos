// Resizable, hideable panes: the parts beside the sheet, the timeline across the bottom of the
// window. A hidden timeline keeps its strip of controls.
import { appEl, clamp, layoutEl, store, stored } from "./core";

const KEY = "mitos.layout";
/** The sidebar's width and the timeline's height, in px. */
export const sizes = { sidebar: 268, timeline: 190, hideSidebar: false, hideTimeline: false, ...stored(KEY, {}) };

const sidebarFits = (w: number) => clamp(w, 180, Math.min(440, layoutEl.clientWidth - 320));
const timelineFits = (h: number) => clamp(h, 96, appEl.clientHeight - 240);
/** Run after a pane changes size, so the canvas can fit its new box. */
export const resizeListeners: (() => void)[] = [];

export function applySizes() {
  layoutEl.style.setProperty("--sidebar-w", `${sizes.sidebar}px`);
  layoutEl.classList.toggle("no-sidebar", sizes.hideSidebar);
  appEl.style.setProperty("--timeline-h", `${sizes.timeline}px`);
  appEl.classList.toggle("no-timeline", sizes.hideTimeline);
  for (const fn of resizeListeners) fn();
}

const commit = () => store(KEY, sizes);

export function togglePane(which: "sidebar" | "timeline", show?: boolean) {
  if (which === "sidebar") sizes.hideSidebar = show === undefined ? !sizes.hideSidebar : !show;
  else sizes.hideTimeline = show === undefined ? !sizes.hideTimeline : !show;
  applySizes();
  commit();
}

function resize(which: string, e: { clientX: number; clientY: number }) {
  if (which === "sidebar") sizes.sidebar = sidebarFits(e.clientX - layoutEl.getBoundingClientRect().left);
  else sizes.timeline = timelineFits(appEl.getBoundingClientRect().bottom - e.clientY);
  applySizes();
}

for (const handle of document.querySelectorAll<HTMLElement>(".splitter")) {
  const which = handle.dataset.split!;
  handle.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    handle.classList.add("dragging");
    document.body.classList.add(which === "sidebar" ? "resizing" : "resizing-rows");
    const move = (ev: PointerEvent) => resize(which, ev);
    const up = () => {
      handle.classList.remove("dragging");
      document.body.classList.remove("resizing", "resizing-rows");
      handle.removeEventListener("pointermove", move);
      commit();
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up, { once: true });
    handle.addEventListener("pointercancel", up, { once: true });
  });
  // arrow keys move a focused splitter
  handle.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -16, ArrowRight: 16, ArrowUp: -16, ArrowDown: 16 }[e.key];
    if (!step) return;
    e.preventDefault();
    if (which === "sidebar") sizes.sidebar = sidebarFits(sizes.sidebar + step);
    else sizes.timeline = timelineFits(sizes.timeline - step);
    applySizes();
    commit();
  });
}
