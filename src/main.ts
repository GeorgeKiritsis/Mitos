// Entry point: registers the commands, builds the menus and wires the page together. Nothing
// imports this module.
import "@fontsource-variable/commissioner/flar.css";
import "@fontsource-variable/jetbrains-mono";
import "./style.css";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { message } from "@tauri-apps/plugin-dialog";
import { appearance, allThemes, applyAppearance, updateAppearance } from "./appearance";
import { redraw, resetView, zoomBy } from "./canvas";
import { allCommands, formatKeys, installKeybindings, register, runCommand } from "./commands";
import { $, changeListeners, current, inTauri, isMac, root, svg } from "./core";
import { applySizes, sizes, togglePane } from "./layout";
import { createMenubar, type MenuEntry } from "./menubar";
import { closePalette, openPalette } from "./palette";
import { circuitName, circuits, closeProject, newCircuit, openCircuit, openFolder, openProject, projectName, recentProjects, showWelcome } from "./project";
import { advancedParts, currentPanel, setAdvancedParts, showPanel } from "./sidebar";
import "./statusbar";
import "./timeline";
import { setupWelcome } from "./welcome";

document.body.classList.toggle("mac", isMac);
applyAppearance();
applySizes();

const hasProject = () => root !== null;

// ---------- commands ----------
register(
  { id: "file.open", title: "Open Project…", group: "File", keys: "Mod-o", run: openFolder },
  { id: "file.newCircuit", title: "New Circuit…", group: "File", keys: "Mod-n", enabled: hasProject, run: newCircuit },
  { id: "file.close", title: "Close Project", group: "File", keys: "Mod-Shift-w", enabled: hasProject, run: closeProject },

  { id: "view.palette", title: "Command Palette…", group: "View", keys: "Mod-Shift-p", run: showCommandPalette },
  { id: "view.quickOpen", title: "Go to Circuit…", group: "View", keys: "Mod-p", enabled: hasProject, run: showQuickOpen },
  { id: "view.sidebar", title: "Show Sidebar", group: "View", keys: "Mod-b", enabled: hasProject, checked: () => !sizes.hideSidebar, run: () => togglePane("sidebar") },
  { id: "view.timeline", title: "Show Timeline", group: "View", keys: "Mod-j", enabled: hasProject, checked: () => !sizes.hideTimeline, run: () => togglePane("timeline") },
  { id: "view.parts", title: "Parts", group: "View", enabled: hasProject, checked: () => currentPanel() === "parts", run: () => showPanel("parts") },
  { id: "view.circuits", title: "Circuits", group: "View", enabled: hasProject, checked: () => currentPanel() === "circuits", run: () => showPanel("circuits") },
  { id: "view.properties", title: "Properties", group: "View", enabled: hasProject, checked: () => currentPanel() === "properties", run: () => showPanel("properties") },
  { id: "view.advancedParts", title: "Show Advanced Parts", group: "View", checked: () => advancedParts, run: () => setAdvancedParts(!advancedParts) },
  { id: "view.zoomIn", title: "Zoom In", group: "View", keys: "Mod-=", enabled: hasProject, run: () => zoomBy(1.25) },
  { id: "view.zoomOut", title: "Zoom Out", group: "View", keys: "Mod-minus", enabled: hasProject, run: () => zoomBy(1 / 1.25) },
  { id: "view.zoomReset", title: "Actual Size", group: "View", keys: "Mod-0", enabled: hasProject, run: resetView },
  { id: "theme.system", title: "Match the System", group: "View", hidden: true, checked: () => appearance.theme === "system", run: () => updateAppearance({ theme: "system" }) },

  // These start working with the circuit editor: until then there is nothing to run.
  { id: "sim.run", title: "Run", group: "Simulate", keys: "Mod-Enter", enabled: () => false, run: () => {} },
  { id: "sim.step", title: "Step", group: "Simulate", keys: "Mod-'", enabled: () => false, run: () => {} },
  { id: "sim.reset", title: "Reset", group: "Simulate", keys: "Mod-Shift-Enter", enabled: () => false, run: () => {} },

  { id: "help.shortcuts", title: "Keyboard Shortcuts", group: "Help", keys: "Mod-/", run: showShortcuts },
  { id: "help.about", title: "About Mitos", group: "Help", run: showAbout },
);

for (const theme of allThemes()) {
  register({
    id: `theme.${theme.id}`, title: `Theme: ${theme.name}`, group: "View",
    checked: () => appearance.theme === theme.id,
    run: () => updateAppearance(theme.base === "dark" ? { theme: theme.id, dark: theme.id } : { theme: theme.id, light: theme.id }),
  });
}

function showCommandPalette() {
  openPalette({
    placeholder: "Type a command",
    empty: "No commands.",
    items: allCommands()
      .filter((c) => !c.hidden && (c.enabled?.() ?? true))
      .map((c) => ({ label: c.title.replace(/…$/, ""), detail: c.group, hint: c.keys ? formatKeys(c.keys) : undefined, run: c.run })),
  });
}

function showQuickOpen() {
  openPalette({
    placeholder: "Go to a circuit",
    empty: "This project has no circuits yet.",
    items: circuits.map((rel) => ({ label: rel.replace(/\.mitos$/i, ""), detail: rel === current ? "open" : undefined, run: () => openCircuit(rel) })),
  });
}

function showShortcuts() {
  openPalette({
    placeholder: "Keyboard shortcuts",
    empty: "",
    items: allCommands()
      .filter((c) => c.keys && !c.hidden)
      .map((c) => ({ label: c.title.replace(/…$/, ""), detail: c.group, hint: formatKeys(c.keys!), run: c.run })),
  });
}

async function showAbout() {
  const text = `Mitos ${__APP_VERSION__}\n\nA digital logic simulator that remembers every signal: rewind to any moment and ask why a wire has its value.\n\n© 2026 Georgios Kiritsis`;
  if (inTauri) await message(text, { title: "About Mitos" });
  else alert(text);
}

// ---------- menus ----------
const menuIcon = (body: string) => svg(body, 14);
const MENU_ICON = {
  recent: menuIcon('<circle cx="8" cy="8" r="5.75"/><path d="M8 4.75V8l2.25 1.5"/>'),
  panels: menuIcon('<rect x="2" y="2.75" width="12" height="10.5" rx="1.5"/><path d="M2 10h12"/>'),
  theme: menuIcon('<circle cx="8" cy="8" r="5.75"/><path d="M8 2.25v11.5a5.75 5.75 0 000-11.5z" fill="currentColor"/>'),
  zoom: menuIcon('<circle cx="7" cy="7" r="4.25"/><path d="M10.25 10.25L13.5 13.5M5.5 7h3M7 5.5v3"/>'),
};

function recentEntries(): MenuEntry[] {
  const paths = recentProjects();
  if (!paths.length) return [{ title: "No recent projects", enabled: false }];
  return paths.map((path) => ({ title: path.replace(/^\/Users\/[^/]+/, "~"), run: () => openProject(path) }));
}

// In the menu the themes go by their names; the palette keeps "Theme:" in front.
function themeEntries(): MenuEntry[] {
  const items = (base: "dark" | "light"): MenuEntry[] => allThemes().filter((t) => t.base === base).map((t) => ({
    title: t.name, checked: appearance.theme === t.id, run: () => runCommand(`theme.${t.id}`),
  }));
  return ["theme.system", "-", ...items("dark"), "-", ...items("light")];
}

createMenubar($("menubar"), [
  {
    title: "File",
    entries: ["file.open", { title: "Open Recent", icon: MENU_ICON.recent, submenu: recentEntries }, "-", "file.newCircuit", "-", "file.close"],
  },
  {
    title: "View",
    entries: [
      "view.palette", "view.quickOpen", "-",
      { title: "Panels", icon: MENU_ICON.panels, submenu: () => ["view.parts", "view.circuits", "view.properties"] },
      "view.sidebar", "view.timeline", "view.advancedParts", "-",
      { title: "Zoom", icon: MENU_ICON.zoom, submenu: () => ["view.zoomIn", "view.zoomOut", "view.zoomReset"] },
      { title: "Theme", icon: MENU_ICON.theme, submenu: themeEntries },
    ],
  },
  { title: "Simulate", entries: ["sim.run", "sim.step", "sim.reset"] },
  { title: "Help", entries: ["help.shortcuts", "-", "help.about"] },
]);

// ---------- title bar ----------
function renderTitle() {
  $("project-name").textContent = projectName();
  $("circuit-name").textContent = circuitName();
  document.title = root ? `${circuitName() || projectName()} · Mitos` : "Mitos";
  $("sheet-empty").hidden = !current;
  redraw();
}
changeListeners.push(renderTitle);

// Shortcuts written into the page the Mac way read Ctrl elsewhere.
if (!isMac) for (const kbd of document.querySelectorAll("kbd")) if (kbd.textContent === "⌘") kbd.textContent = "Ctrl";
$("side-new").title = `New circuit (${formatKeys("Mod-n")})`;
$("btn-open").title = `Open another project (${formatKeys("Mod-o")})`;

$("btn-open").onclick = openFolder;
$("welcome-open").onclick = openFolder;

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !e.defaultPrevented) closePalette();
});

// The traffic lights disappear in fullscreen, so the top bar reclaims their space.
if (inTauri) {
  const appWindow = getCurrentWindow();
  const syncFullscreen = async () => document.body.classList.toggle("fullscreen", await appWindow.isFullscreen());
  appWindow.onResized(syncFullscreen).catch(() => {});
  syncFullscreen().catch(() => {});
}

installKeybindings();
setupWelcome();
showWelcome(true);
if (inTauri) invoke<string | null>("startup_folder").then((path) => { if (path) return openProject(path); }).catch(() => {});
