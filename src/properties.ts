// The Properties panel: the selected part's settings, or what can be done with several.
import { $ } from "./core";
import { duplicate, editListeners, removeSelected, rotate, selected, selectedParts, setPart, sheet } from "./editor";
import type { Part } from "./circuit";
import { DEFAULT_PERIOD, KINDS, type Setting } from "./parts";
import { inputsOf, selectOf } from "./shapes";

const panel = $("properties-panel");
let shown = "";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const field = (name: string, control: HTMLElement, hint?: string) =>
  el("label", { className: "field" }, el("span", { textContent: name }), control, ...(hint ? [el("small", { textContent: hint })] : []));

const choice = (options: [number, string][], now: number, set: (v: number) => void) => {
  const select = el("select", {}, ...options.map(([v, text]) => el("option", { value: String(v), textContent: text, selected: v === now })));
  select.onchange = () => set(Number(select.value));
  return select;
};

const numbers = (lo: number, hi: number): [number, string][] => Array.from({ length: hi - lo + 1 }, (_, i) => [lo + i, String(lo + i)]);

function setting(p: Part, which: Setting): HTMLElement {
  const set = (change: Partial<Part>) => setPart(p.id, change);
  switch (which) {
    case "inputs": return field("Inputs", choice(numbers(2, 8), inputsOf(p), (inputs) => set({ inputs })));
    case "select": return field("Select lines", choice(numbers(1, 3), selectOf(p), (select) => set({ select })));
    case "value": return field("Value", choice([[0, "0"], [1, "1"]], p.value ?? 1, (value) => set({ value })));
    case "start": return field("Starts at", choice([[0, "0"], [1, "1"]], p.value ?? 0, (value) => set({ value })), "Its value after a reset.");
    case "period": {
      const input = el("input", { type: "number", min: "1", max: "1000000", value: String(p.period ?? DEFAULT_PERIOD) });
      input.onchange = () => {
        const period = Math.min(1e6, Math.max(1, Math.round(Number(input.value)) || DEFAULT_PERIOD));
        input.value = String(period);
        set({ period });
      };
      return field("Toggles every", input, "In gate delays. Leave signals enough time to get through between two toggles.");
    }
  }
}

function actions(): HTMLElement {
  const button = (text: string, run: () => void) => el("button", { className: "btn side-button", textContent: text, onclick: run });
  return el("div", { className: "side-buttons" },
    ...(selectedParts().length ? [button("Turn", rotate)] : []), button("Duplicate", duplicate), button("Delete", removeSelected));
}

function render() {
  const parts = selectedParts();
  const one = selected.size === 1 && parts.length === 1 ? parts[0] : null;
  const key = JSON.stringify(one ?? [parts.length, selected.size]);
  if (key === shown) return;
  shown = key;
  if (!selected.size) {
    panel.replaceChildren(el("p", { className: "side-empty", textContent: "Select a part on the sheet to see and change its properties." }));
    return;
  }
  if (!one) {
    const wires = sheet.wires.filter((w) => selected.has(w.id)).length;
    const count = (n: number, what: string) => (n ? [`${n} ${what}${n > 1 ? "s" : ""}`] : []);
    panel.replaceChildren(el("div", { className: "props" }, el("h2", { textContent: [...count(parts.length, "part"), ...count(wires, "wire")].join(", ") }), actions()));
    return;
  }
  const kind = KINDS.get(one.kind)!;
  const label = el("input", { type: "text", value: one.label ?? "", spellcheck: false, autocomplete: "off", maxLength: 40 });
  label.onchange = () => setPart(one.id, { label: label.value.trim() });
  label.onkeydown = (e) => { if (e.key === "Enter") label.blur(); };
  const focus = document.activeElement?.closest("#properties-panel") ? (document.activeElement.closest(".field")?.firstElementChild?.textContent ?? "") : "";
  panel.replaceChildren(el("div", { className: "props" },
    el("h2", { textContent: kind.name }), el("p", { textContent: kind.about }),
    field("Label", label), ...kind.settings.map((s) => setting(one, s)), actions()));
  // redrawn after a change made here: stay on the same field
  if (focus) for (const f of panel.querySelectorAll(".field")) if (f.firstElementChild?.textContent === focus) (f.children[1] as HTMLElement).focus();
}

editListeners.push(render);
render();
