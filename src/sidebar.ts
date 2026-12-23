// The panel beside the sheet, with three tabs: Parts is the library, Circuits the project's
// circuit files, Properties the selected part's settings
// (properties.ts).
import { $, changeListeners, current, store, stored, svg } from "./core";
import { placeWithKeys, startPlacing } from "./editor";
import { togglePane, sizes } from "./layout";
import { GROUPS, PARTS } from "./parts";
import { circuits, newCircuit, openCircuit } from "./project";
import { symbol } from "./shapes";

export type Panel = "parts" | "circuits" | "properties";
const PANELS: Panel[] = ["parts", "circuits", "properties"];
const PANEL_KEY = "mitos.panel";
const ADVANCED_KEY = "mitos.advancedParts";

let panel: Panel = stored<Panel>(PANEL_KEY, "parts");
export let advancedParts = stored<boolean>(ADVANCED_KEY, false);
export const currentPanel = () => panel;

export function showPanel(which: Panel, focus = true) {
  panel = which;
  store(PANEL_KEY, which);
  if (sizes.hideSidebar) togglePane("sidebar", true);
  for (const p of PANELS) {
    $(`${p}-panel`).hidden = p !== which;
    $(`tab-${p}`).setAttribute("aria-selected", String(p === which));
  }
  if (focus && which === "parts") $<HTMLInputElement>("parts-filter").focus();
}

export function setAdvancedParts(value: boolean) {
  advancedParts = value;
  store(ADVANCED_KEY, value);
  renderParts();
}

// ---------- parts ----------
const CHEVRON = svg('<path d="M6.5 4.5L10 8l-3.5 3.5"/>', 12);
const collapsed = new Set<string>(stored<string[]>("mitos.partGroups", []));

function renderParts() {
  const query = $<HTMLInputElement>("parts-filter").value.trim().toLowerCase();
  const list = $("parts-list");
  list.replaceChildren();
  let shown = 0;
  for (const group of GROUPS) {
    const parts = PARTS.filter((p) => p.group === group && (advancedParts || !p.advanced))
      .filter((p) => !query || p.name.toLowerCase().includes(query) || p.id.includes(query));
    if (!parts.length) continue;
    shown += parts.length;
    const open = query !== "" || !collapsed.has(group);
    const head = document.createElement("button");
    head.className = "part-group";
    head.setAttribute("aria-expanded", String(open));
    head.innerHTML = CHEVRON;
    head.append(group);
    head.onclick = () => {
      if (collapsed.has(group)) collapsed.delete(group);
      else collapsed.add(group);
      store("mitos.partGroups", [...collapsed]);
      renderParts();
    };
    list.appendChild(head);
    if (!open) continue;
    const tray = document.createElement("div");
    tray.className = "tray";
    for (const part of parts) {
      const tile = document.createElement("button");
      tile.className = "part";
      tile.title = part.about;
      tile.innerHTML = symbol(part.id);
      tile.append(part.name);
      // pressed: picked up, to be dragged or to follow the pointer; clicked by a key has no press
      tile.onpointerdown = (e) => { if (e.button === 0) { e.preventDefault(); tile.releasePointerCapture(e.pointerId); startPlacing(part.id); } };
      tile.onclick = (e) => { if (e.detail === 0) placeWithKeys(part.id); };
      tray.appendChild(tile);
    }
    list.appendChild(tray);
  }
  if (!shown) {
    const empty = document.createElement("p");
    empty.className = "side-empty";
    empty.textContent = `No part matches “${query}”.`;
    list.appendChild(empty);
  }
}

$("parts-filter").addEventListener("input", renderParts);
$("parts-filter").addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !(e.target as HTMLInputElement).value) return;
  (e.target as HTMLInputElement).value = "";
  renderParts();
  e.stopPropagation();
});

// ---------- circuits ----------
function renderCircuits() {
  const list = $("circuits-list");
  list.replaceChildren();
  for (const rel of circuits) {
    const row = document.createElement("button");
    row.className = "item" + (rel === current ? " active" : "");
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = rel.replace(/\.mitos$/i, "");
    row.append(name);
    row.title = rel;
    row.onclick = () => openCircuit(rel);
    list.appendChild(row);
  }
}

for (const p of PANELS) $(`tab-${p}`).onclick = () => showPanel(p);
$("side-new").onclick = newCircuit;

changeListeners.push(renderCircuits);
renderParts();
showPanel(panel, false);
