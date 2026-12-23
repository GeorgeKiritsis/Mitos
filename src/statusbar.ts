// The status bar along the bottom of the window: messages and the simulation's state on the
// left; the pointer's grid position, the zoom and the open circuit on the right.
import { pointer, view, viewListeners, zoomBy, resetView } from "./canvas";
import { $, changeListeners } from "./core";
import { circuit, circuitName } from "./project";

function renderView() {
  $("sb-cursor").textContent = pointer ? `${pointer.x}, ${pointer.y}` : "";
  $("sb-zoom").textContent = `${Math.round(view.zoom * 100)}%`;
}

function renderCircuit() {
  const name = circuitName();
  const sheets = circuit ? Object.keys(circuit.circuits).length : 0;
  $("sb-circuit").textContent = name ? (sheets > 1 ? `${name} · ${sheets} sheets` : name) : "";
}

$("sb-zoom").onclick = resetView;
$("sb-zoom").title = "Zoom. Click for 100%.";
$("sb-zoom").addEventListener("wheel", (e) => {
  e.preventDefault();
  zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
}, { passive: false });
$("sb-cursor").title = "Grid position under the pointer";

viewListeners.push(renderView);
changeListeners.push(renderCircuit);
renderView();
