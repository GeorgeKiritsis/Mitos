// The sidebar: an icon rail, and beside it one panel at a time. Parts is the library, Circuits the
// project's circuit files, Properties the selected part's settings (from phase 3).
import { $, changeListeners, current, setStatus, store, stored, svg } from "./core";
import { togglePane, sizes } from "./layout";
import { GROUPS, PARTS } from "./parts";
import { circuits, newCircuit, openCircuit } from "./project";

export type Panel = "parts" | "circuits" | "properties";
const TITLES: Record<Panel, string> = { parts: "Parts", circuits: "Circuits", properties: "Properties" };
const PANEL_KEY = "mitos.panel";
const ADVANCED_KEY = "mitos.advancedParts";

let panel: Panel = stored<Panel>(PANEL_KEY, "parts");
export let advancedParts = stored<boolean>(ADVANCED_KEY, false);
export const currentPanel = () => panel;

export function showPanel(which: Panel, focus = true) {
  panel = which;
  store(PANEL_KEY, which);
  if (sizes.hideSidebar) togglePane("sidebar", true);
  for (const p of Object.keys(TITLES) as Panel[]) {
    $(`${p}-panel`).hidden = p !== which;
    $(`tab-${p}`).setAttribute("aria-selected", String(p === which));
  }
  $("side-name").textContent = TITLES[which];
  $("side-new").hidden = which !== "circuits";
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
    for (const part of parts) {
      const row = document.createElement("div");
      row.className = "part";
      row.title = part.about;
      row.innerHTML = `<span class="part-glyph" data-kind="${part.id}" aria-hidden="true"></span>`;
      row.append(part.name);
      list.appendChild(row);
    }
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
const CIRCUIT_ICON = svg('<rect x="2.25" y="2.75" width="11.5" height="10.5" rx="1.5"/><path d="M5 6h2.5v4H10M8.75 8H11"/>', 14);

function renderCircuits() {
  const list = $("circuits-list");
  list.replaceChildren();
  for (const rel of circuits) {
    const row = document.createElement("button");
    row.className = "item" + (rel === current ? " active" : "");
    row.innerHTML = `<span class="item-icon">${CIRCUIT_ICON}</span>`;
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = rel.replace(/\.mitos$/i, "");
    row.append(name);
    row.title = rel;
    row.onclick = () => openCircuit(rel);
    list.appendChild(row);
  }
}

for (const p of Object.keys(TITLES) as Panel[]) $(`tab-${p}`).onclick = () => showPanel(p);
$("side-new").onclick = newCircuit;
// The library lists parts now; dropping them on the sheet comes with the editor.
$("parts-list").addEventListener("dblclick", (e) => {
  if ((e.target as HTMLElement).closest(".part")) setStatus("Placing parts comes with the circuit editor.");
});

changeListeners.push(renderCircuits);
renderParts();
showPanel(panel, false);
