// The readouts at the right end of the timeline's strip: the pointer's grid position and the zoom.
import { pointer, view, viewListeners, zoomBy, resetView } from "./canvas";
import { $ } from "./core";

function renderView() {
  $("sb-cursor").textContent = pointer ? `${pointer.x}, ${pointer.y}` : "";
  $("sb-zoom").textContent = `${Math.round(view.zoom * 100)}%`;
}

$("sb-zoom").onclick = resetView;
$("sb-zoom").title = "Zoom. Click for 100%.";
$("sb-zoom").addEventListener("wheel", (e) => {
  e.preventDefault();
  zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
}, { passive: false });
$("sb-cursor").title = "Grid position under the pointer";

viewListeners.push(renderView);
renderView();
