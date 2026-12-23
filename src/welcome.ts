// The welcome screen: a labyrinth around the room where projects are opened. Wherever the pointer
// goes, the thread finds the one way back from there to the room, which is what Mitos does for a
// wire. With no pointer about it wanders by itself; with Reduce Motion it moves only when asked.
import { appearanceListeners } from "./appearance";
import { formatKeys } from "./commands";
import { $, baseName, svg } from "./core";
import { build, random, walls, wayTo, type Labyrinth } from "./labyrinth";
import { forgetRecent, openProject, recentProjects } from "./project";

const CLOSE = svg('<path d="M4 4l8 8M12 4l-8 8"/>', 12);
const RECENT_SHOWN = 5;

export function renderRecent() {
  const paths = recentProjects().slice(0, RECENT_SHOWN);
  const list = $("recent-list");
  $("recent").hidden = !paths.length;
  list.replaceChildren();
  for (const path of paths) {
    const li = document.createElement("li");
    const open = document.createElement("button");
    open.className = "recent-open";
    open.title = path;
    const name = document.createElement("span");
    name.className = "recent-name";
    name.textContent = baseName(path);
    const where = document.createElement("span");
    where.className = "recent-path";
    where.textContent = path.replace(/^\/Users\/[^/]+/, "~");
    open.append(name, where);
    open.onclick = () => openProject(path);
    const remove = document.createElement("button");
    remove.className = "icon-btn";
    remove.title = "Remove from the list";
    remove.setAttribute("aria-label", `Remove ${baseName(path)} from recent projects`);
    remove.innerHTML = CLOSE;
    remove.onclick = () => {
      forgetRecent(path);
      renderRecent();
    };
    li.append(open, remove);
    list.appendChild(li);
  }
}

// ---------- the labyrinth ----------
const CELL = 34;
const SEED = 7;
/** How long the pointer must be away before the thread wanders, and how long it rests, in ms. */
const IDLE = 2500;
const REST = 2600;

const host = $("welcome");
const room = $("room");
const wallCanvas = $<HTMLCanvasElement>("walls");
const threadCanvas = $<HTMLCanvasElement>("thread");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let maze: Labyrinth | null = null;
/** Where the labyrinth's corner is on the screen, in px. */
let origin = { x: 0, y: 0 };
/** The thread as laid out now, from the door outwards, and the way it is heading for. */
let thread: number[] = [];
let goal: number[] = [];
let frame = 0;
let wanderAt = 0;
let resting = 0;
const wander = random(3);

/** The canvas over the whole window, empty, in px. */
function fit(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const dpr = window.devicePixelRatio || 1;
  const [w, h] = [Math.round(host.clientWidth * dpr), Math.round(host.clientHeight * dpr)];
  // giving a canvas a size also clears it, but allocates it anew: only when it changed
  if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  return ctx;
}

const color = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Builds the labyrinth around the room, whose size follows from what is in it. */
function layOut() {
  const [w, h] = [host.clientWidth, host.clientHeight];
  if (!w || !h) return;
  room.style.height = "";
  const cellsW = Math.min(13, Math.floor((w - 2 * CELL) / CELL));
  room.style.width = `${cellsW * CELL}px`;
  const cellsH = Math.min(Math.ceil(room.scrollHeight / CELL), Math.floor((h - 2 * CELL) / CELL));
  room.style.height = `${cellsH * CELL}px`;
  const left = Math.round((w - cellsW * CELL) / 2);
  const top = Math.round((h - cellsH * CELL) / 2);
  room.style.left = `${left}px`;
  room.style.top = `${top}px`;
  // cells out from the room to the window's edges, each at least half in view, so that the
  // thread never leaves the window
  const [before, above] = [Math.round(left / CELL), Math.round(top / CELL)];
  origin = { x: left - before * CELL, y: top - above * CELL };
  maze = build(cellsW + 2 * before, cellsH + 2 * above, { x: before, y: above, w: cellsW, h: cellsH }, above + 1, SEED);
  drawWalls();
  goal = wayTo(maze, somewhere());
  thread = reduceMotion.matches ? goal : [maze.door];
  wanderAt = performance.now() + REST;
  wake();
}

function drawWalls() {
  if (!maze) return;
  const ctx = fit(wallCanvas);
  ctx.strokeStyle = color("--border-hi");
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (const [x1, y1, x2, y2] of walls(maze)) {
    ctx.moveTo(origin.x + x1 * CELL, origin.y + y1 * CELL);
    ctx.lineTo(origin.x + x2 * CELL, origin.y + y2 * CELL);
  }
  ctx.stroke();
}

function drawThread() {
  if (!maze) return;
  const ctx = fit(threadCanvas);
  const { cols } = maze;
  const at = (cell: number) => ({ x: origin.x + ((cell % cols) + 0.5) * CELL, y: origin.y + (Math.floor(cell / cols) + 0.5) * CELL });
  const door = at(maze.door);
  // it starts at the name, inside the room
  const name = $("wordmark").getBoundingClientRect();
  const start = { x: name.right + 16, y: door.y };
  const points = [start, ...thread.map(at)];
  ctx.strokeStyle = ctx.fillStyle = color("--why");
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  for (let i = 1; i < points.length - 1; i++) ctx.arcTo(points[i].x, points[i].y, points[i + 1].x, points[i + 1].y, CELL * 0.26);
  const end = points[points.length - 1];
  ctx.lineTo(end.x, end.y);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(start.x, start.y, 6, 0, 7);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(end.x, end.y, 5, 0, 7);
  ctx.fillStyle = color("--bg");
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.stroke();
}

/** A cell some way off, on the screen, for the thread to go to by itself. */
function somewhere(): number {
  const m = maze!;
  for (let tries = 0; tries < 200; tries++) {
    const x = 1 + Math.floor(wander() * (m.cols - 2));
    const y = 1 + Math.floor(wander() * (m.rows - 2));
    const cell = y * m.cols + x;
    if (m.back[cell] === -1) continue;
    const length = wayTo(m, cell).length;
    if (length > 25 && length < 140) return cell;
  }
  return m.door;
}

const same = () => thread.length === goal.length && thread[thread.length - 1] === goal[goal.length - 1];

/** One frame: the thread winds back to where the ways part, then runs out along the new one. */
function advance(now: number) {
  frame = 0;
  if (!maze || host.hidden || document.hidden) return;
  if (same()) {
    if (reduceMotion.matches) return;
    if (now < wanderAt) {
      // at rest nothing is drawn: sleep until it is time to wander
      clearTimeout(resting);
      resting = window.setTimeout(wake, wanderAt - now + 10);
      return;
    }
    goal = wayTo(maze, somewhere());
  }
  let shared = 0;
  while (shared < thread.length && thread[shared] === goal[shared]) shared++;
  const left = thread.length - shared + goal.length - shared;
  // far to go: faster, so that any way takes about as long
  let steps = Math.max(1, Math.round(left * 0.09));
  for (; steps > 0 && thread.length > shared; steps--) thread.pop();
  for (; steps > 0 && thread.length < goal.length; steps--) thread.push(goal[thread.length]);
  if (same()) wanderAt = Math.max(wanderAt, now + REST);
  drawThread();
  wake();
}

function wake() {
  if (!frame) frame = requestAnimationFrame(advance);
}

function follow(e: PointerEvent) {
  if (!maze || host.hidden) return;
  const x = Math.floor((e.clientX - origin.x) / CELL);
  const y = Math.floor((e.clientY - origin.y) / CELL);
  const cell = y * maze.cols + x;
  wanderAt = performance.now() + IDLE;
  if (x < 0 || y < 0 || x >= maze.cols || y >= maze.rows) return;
  if (maze.back[cell] === -1 && cell !== maze.door) return; // in the room
  goal = wayTo(maze, cell);
  if (reduceMotion.matches) {
    thread = goal;
    drawThread();
  }
  wake();
}

export function setupWelcome() {
  $("app-version").textContent = __APP_VERSION__;
  $("open-keys").textContent = formatKeys("Mod-o");
  window.addEventListener("pointermove", follow);
  window.addEventListener("resize", () => { if (!host.hidden) layOut(); });
  window.addEventListener("mitos:welcome", () => {
    renderRecent();
    layOut();
    drawThread();
  });
  document.addEventListener("visibilitychange", wake);
  // an error or a removed project changes how much room the room needs
  new MutationObserver(() => { if (!host.hidden) layOut(); }).observe(room, { childList: true, subtree: true, characterData: true, attributeFilter: ["hidden"] });
  appearanceListeners.push(() => {
    drawWalls();
    drawThread();
  });
  // the name is as wide as its font says, once that has loaded
  document.fonts.ready.then(() => { if (!host.hidden) { layOut(); drawThread(); } });
}
