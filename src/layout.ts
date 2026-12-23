// Resizable, hideable panes: the sidebar at the left, the timeline along the bottom of the sheet.
import { $, clamp, layoutEl, store, stored } from "./core";

const KEY = "mitos.layout";
/** The sidebar's panel in px (beside the rail), the timeline's height in px. */
export const sizes = { sidebar: 232, timeline: 180, hideSidebar: false, hideTimeline: false, ...stored(KEY, {}) };

/** Width of the icon rail at the left edge of the sidebar; `sizes.sidebar` is the panel beside it. */
const RAIL = 41;
/** Run after a pane changes size, so the canvas can fit its new box. */
export const resizeListeners: (() => void)[] = [];

export function applySizes() {
  layoutEl.style.setProperty("--sidebar-w", `${sizes.sidebar}px`);
  layoutEl.classList.toggle("no-sidebar", sizes.hideSidebar);
  const main = $("main");
  main.style.setProperty("--timeline-h", `${sizes.timeline}px`);
  main.classList.toggle("no-timeline", sizes.hideTimeline);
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
  if (which === "sidebar") {
    const x = e.clientX - layoutEl.getBoundingClientRect().left;
    sizes.sidebar = clamp(x - RAIL, 168, Math.min(420, layoutEl.clientWidth - RAIL - 320));
  } else {
    const box = $("main").getBoundingClientRect();
    sizes.timeline = clamp(box.bottom - e.clientY, 96, box.height - 160);
  }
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
    if (which === "sidebar") sizes.sidebar = clamp(sizes.sidebar + step, 168, 420);
    else sizes.timeline = clamp(sizes.timeline - step, 96, $("main").clientHeight - 160);
    applySizes();
    commit();
  });
}
