// The labyrinth behind the welcome screen, as data: cells around a closed room, joined so that
// exactly one way leads from anywhere to the room's door. Pure.

export interface Room { x: number; y: number; w: number; h: number }

export interface Labyrinth {
  cols: number;
  rows: number;
  room: Room;
  /** The cell outside the door, where every way ends. */
  door: number;
  /** For each cell the next one on its way to the door; -1 for the door and inside the room. */
  back: Int32Array;
}

const inRoom = (r: Room, x: number, y: number) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

/** How many rings out from the room a cell lies. */
const ring = (r: Room, x: number, y: number) => Math.max(r.x - x, x - (r.x + r.w - 1), r.y - y, y - (r.y + r.h - 1), 0);

/** Mulberry32, so a seed always gives the same labyrinth. */
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Digs from the door outwards, turning back at dead ends. Staying on a ring around the room is
 *  favoured over leaving it: that makes the long bends of a labyrinth and not a maze's scribble. */
export function build(cols: number, rows: number, room: Room, doorRow: number, seed: number): Labyrinth {
  const rnd = random(seed);
  const door = doorRow * cols + room.x + room.w;
  const back = new Int32Array(cols * rows).fill(-1);
  const seen = new Uint8Array(cols * rows);
  seen[door] = 1;
  const trail = [door];
  while (trail.length) {
    const at = trail[trail.length - 1];
    const x = at % cols, y = (at - x) / cols;
    const here = ring(room, x, y);
    const ways: [number, number][] = [];
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || inRoom(room, nx, ny) || seen[ny * cols + nx]) continue;
      ways.push([ny * cols + nx, ring(room, nx, ny) === here ? 5 : 1]);
    }
    if (!ways.length) { trail.pop(); continue; }
    let pick = rnd() * ways.reduce((sum, w) => sum + w[1], 0);
    const next = (ways.find((w) => (pick -= w[1]) < 0) ?? ways[0])[0];
    back[next] = at;
    seen[next] = 1;
    trail.push(next);
  }
  return { cols, rows, room, door, back };
}

/** The way from the door out to `cell`, both included. */
export function wayTo(l: Labyrinth, cell: number): number[] {
  const way = [];
  for (let at = cell; at !== -1; at = l.back[at]) way.push(at);
  return way.reverse();
}

/** The walls, as lines between grid corners: [x1, y1, x2, y2], neighbours merged into long ones. */
export function walls(l: Labyrinth): number[][] {
  const { cols, rows, room } = l;
  const open = (a: number, b: number) => l.back[a] === b || l.back[b] === a;
  const between = (ax: number, ay: number, bx: number, by: number) => {
    const [a, b] = [inRoom(room, ax, ay), inRoom(room, bx, by)];
    if (a && b) return false;
    if (a || b) return !(ay === by && Math.max(ax, bx) + ay * cols === l.door && a);
    return !open(ay * cols + ax, by * cols + bx);
  };
  const lines: number[][] = [];
  const run = (length: number, solid: (i: number) => boolean, line: (from: number, to: number) => number[]) => {
    let from = -1;
    for (let i = 0; i <= length; i++) {
      const on = i < length && solid(i);
      if (on && from < 0) from = i;
      if (!on && from >= 0) { lines.push(line(from, i)); from = -1; }
    }
  };
  for (let x = 1; x < cols; x++) run(rows, (y) => between(x - 1, y, x, y), (a, b) => [x, a, x, b]);
  for (let y = 1; y < rows; y++) run(cols, (x) => between(x, y - 1, x, y), (a, b) => [a, y, b, y]);
  return lines;
}
