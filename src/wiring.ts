// Wires: what joins what, the way a new wire takes, and wires that follow the parts they are on.
// Pure.
//
// The rule is the one people know from paper: wires join where one ends on another (a dot), and
// don't where they cross. `tidy` keeps every sheet in a form where that is simple to read off:
// wires meet at their ends only, so a wire that is joined halfway is two wires.
import { newIds, type Part, type Point, type Sheet, type Wire } from "./circuit";
import { boxOf, keyOf, pinsOf } from "./shapes";

const pointOf = (key: number): Point => [Math.floor(key / 65536) - 32768, (key % 65536) - 32768];
/** The stretch between two neighbouring grid points, named by its upper or left one. */
const edgeOf = (a: Point, b: Point) => keyOf(Math.min(a[0], b[0]), Math.min(a[1], b[1])) * 2 + (a[0] === b[0] ? 1 : 0);

/** Every grid point along a path, corners included. */
export function walk(points: Point[]): Point[] {
  const all: Point[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    let [x, y] = points[i - 1];
    const [tx, ty] = points[i];
    const [dx, dy] = [Math.sign(tx - x), Math.sign(ty - y)];
    while (x !== tx || y !== ty) all.push([(x += dx), (y += dy)]);
  }
  return all;
}

/** A path with only its ends and real corners. */
export function corners(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const b = out[out.length - 1];
    if (b && b[0] === p[0] && b[1] === p[1]) continue;
    const a = out[out.length - 2];
    if (a && ((a[0] === b[0] && b[0] === p[0]) || (a[1] === b[1] && b[1] === p[1]))) out.pop();
    out.push(p);
  }
  return out;
}

const first = (w: Wire) => keyOf(...w.points[0]);
const last = (w: Wire) => keyOf(...w.points[w.points.length - 1]);

/** The same wiring in its plain form: split where something joins, merged where nothing does,
 *  nothing twice. Wires that run along each other become one. */
export function tidy(sheet: Sheet): Sheet {
  const pins = new Set(sheet.parts.flatMap((p) => pinsOf(p).map((pin) => pin.key)));
  const nodes = new Set(pins);
  const paths = sheet.wires.map((w) => ({ id: w.id, points: walk(w.points) }));
  const uses = new Map<number, number>();
  for (const { points } of paths) {
    nodes.add(keyOf(...points[0])).add(keyOf(...points[points.length - 1]));
    for (let i = 1; i < points.length; i++) { const e = edgeOf(points[i - 1], points[i]); uses.set(e, (uses.get(e) ?? 0) + 1); }
  }
  // where wires start or stop running along each other; not in between, where others may cross
  for (const { points } of paths) for (let i = 2; i < points.length; i++) {
    const shared = (n: number) => uses.get(edgeOf(points[n - 1], points[n]))! > 1;
    if (shared(i - 1) !== shared(i)) nodes.add(keyOf(...points[i - 1]));
  }

  const wireId = newIds(sheet, "w");
  const pieces = new Map<string, Wire>();
  for (const { id, points } of paths) {
    let from = 0;
    let named = false;
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [keyOf(...points[from]), keyOf(...points[i])];
      if (!nodes.has(b)) continue;
      const piece = points.slice(from, i + 1);
      from = i;
      if (a === b) continue; // a loop back to where it started joins nothing
      if (a > b) piece.reverse();
      const path = piece.join(" ");
      if (pieces.has(path)) continue;
      pieces.set(path, { id: named ? wireId() : id, points: piece });
      named = true;
    }
  }

  // merge the two wires at any point where only they meet
  const at = new Map<number, Set<Wire>>();
  const touch = (w: Wire) => { for (const k of [first(w), last(w)]) at.set(k, (at.get(k) ?? new Set()).add(w)); };
  const wires = new Set(pieces.values());
  wires.forEach(touch);
  for (const [key, here] of at) {
    if (here.size !== 2 || pins.has(key)) continue;
    const [a, b] = here;
    const head = last(a) === key ? a.points : [...a.points].reverse();
    const tail = first(b) === key ? b.points : [...b.points].reverse();
    const merged: Wire = { id: older(a.id, b.id), points: [...head, ...tail.slice(1)] };
    for (const w of here) {
      wires.delete(w);
      at.get(first(w))?.delete(w);
      at.get(last(w))?.delete(w);
    }
    if (first(merged) === last(merged)) continue;
    wires.add(merged);
    touch(merged);
  }

  const number = (w: Wire) => parseInt(w.id.slice(1), 10);
  return { parts: sheet.parts, wires: [...wires].map((w) => ({ id: w.id, points: corners(first(w) > last(w) ? [...w.points].reverse() : w.points) })).sort((a, b) => number(a) - number(b)) };
}

const older = (a: string, b: string) => (parseInt(a.slice(1), 10) <= parseInt(b.slice(1), 10) ? a : b);

/** Groups of joined points: `find` gives the same answer for two points exactly when they are
 *  joined. For a tidy sheet, or one whose wires still end where they did. */
export function joined(sheet: Sheet): (key: number) => number {
  const parent = new Map<number, number>();
  const find = (k: number): number => {
    let top = k;
    while (parent.has(top)) top = parent.get(top)!;
    while (k !== top) { const next = parent.get(k)!; parent.set(k, top); k = next; }
    return top;
  };
  for (const w of sheet.wires) {
    const [a, b] = [find(first(w)), find(last(w))];
    if (a !== b) parent.set(a, b);
  }
  return find;
}

/** The points where three or more ends meet, which get a dot. A pin counts as an end. */
export function dots(sheet: Sheet): Point[] {
  const ends = new Map<number, number>();
  const add = (k: number) => ends.set(k, (ends.get(k) ?? 0) + 1);
  for (const w of sheet.wires) { add(first(w)); add(last(w)); }
  for (const p of sheet.parts) for (const pin of pinsOf(p)) add(pin.key);
  return [...ends].filter(([, n]) => n > 2).map(([k]) => pointOf(k));
}

// ---------- finding a way ----------
/** What is on the sheet already, as far as a new wire has to mind it. */
export class Terrain {
  private edges = new Map<number, number>();
  /** The net of the wire over a point (CROSSED for two), and the points where a wire that comes
   *  by is joined. */
  private passing = new Map<number, number>();
  private ends = new Map<number, number>();
  private nets = new Set<number>();
  /** The stretches that lie in or against a part. */
  private blocked = new Set<number>();

  /** `net` names the net of a point; wires of the same net may run into each other. */
  constructor(parts: Part[], private net: (key: number) => number) {
    for (const p of parts) {
      const [x0, y0, x1, y1] = boxOf(p).map((v, i) => (v + (i < 2 ? -CLEAR : CLEAR)) / 10);
      // a stretch counts by its middle
      for (let x = Math.floor(x0); x <= x1; x++) for (let y = Math.floor(y0); y <= y1; y++) {
        if (x + 0.5 > x0 && x + 0.5 < x1 && y > y0) this.blocked.add(edgeOf([x, y], [x + 1, y]));
        if (y + 0.5 > y0 && y + 0.5 < y1 && x > x0) this.blocked.add(edgeOf([x, y], [x, y + 1]));
      }
    }
    for (const p of parts) for (const pin of pinsOf(p)) this.ends.set(pin.key, net(pin.key));
  }

  /** `net` is given for a wire whose ends have moved away from where they were joined. */
  add(points: Point[], net = this.net(keyOf(...points[0]))) {
    const all = walk(points);
    this.nets.add(net);
    const along = (i: number) => i > 0 && i < all.length && this.edges.has(edgeOf(all[i - 1], all[i]));
    // a branch in the making: where this wire meets or leaves another of its net
    all.forEach((p, i) => { if (this.passing.get(keyOf(...p)) === net && !(along(i) && along(i + 1))) this.ends.set(keyOf(...p), net); });
    all.forEach((p, i) => {
      if (i) this.edges.set(edgeOf(all[i - 1], p), net);
      const key = keyOf(...p);
      this.passing.set(key, (this.passing.get(key) ?? net) === net ? net : CROSSED);
    });
    this.ends.set(keyOf(...all[0]), net);
    this.ends.set(keyOf(...all[all.length - 1]), net);
  }

  /** The cost of going from `a` to its neighbour `b`; Infinity where it would join another net. */
  step(a: Point, b: Point, net: number, goal: number): number {
    const stretch = edgeOf(a, b);
    const edge = this.edges.get(stretch);
    if (edge !== undefined && edge !== net) return Infinity;
    const key = keyOf(...b);
    const end = this.ends.get(key);
    if (end !== undefined && end !== net && key !== goal) return Infinity;
    const under = this.passing.get(key);
    // a third wire over a crossing could branch off right there and join both
    if (under === CROSSED && key !== goal) return Infinity;
    if (edge === net) return SHARED;
    let cost = 1;
    if (under !== undefined && under !== net) cost += 1.5;
    if (this.blocked.has(stretch)) cost += 40;
    return cost;
  }

  /** A corner on top of another net's wire looks joined and isn't. */
  corner(at: Point, net: number): number {
    const key = keyOf(...at);
    const under = this.passing.get(key);
    return under !== undefined && under !== net && this.ends.get(key) !== net ? 25 : TURN;
  }

  /** Whether the net has wires already, which a new one can branch off. */
  has(net: number) { return this.nets.has(net); }
}

const CROSSED = -1;
/** Running along a wire of the same net costs less than new wire, so branches share a trunk. */
const SHARED = 0.4;
/** How close to a part's body a wire may run, in tenths of a grid step. */
const CLEAR = 4;
const TURN = 3;
/** Leaving a pin sideways, or backwards into its part. */
const ASIDE = 6;

export interface End {
  at: Point;
  /** For a pin, which way it points. */
  dir?: Point;
}

/** What a path costs, or Infinity if it can't be. */
function price(points: Point[], from: End, to: End, land: Terrain, net: number): number {
  const all = walk(points);
  const goal = keyOf(...to.at);
  let cost = 0;
  for (let i = 1; i < all.length; i++) {
    cost += land.step(all[i - 1], all[i], net, goal);
    if (cost === Infinity) return cost;
  }
  for (const c of corners(points).slice(1, -1)) cost += land.corner(c, net);
  const heads = (a: Point, b: Point, dir?: Point) => !dir || (Math.sign(b[0] - a[0]) === dir[0] && Math.sign(b[1] - a[1]) === dir[1]);
  if (all.length > 1) {
    if (!heads(all[0], all[1], from.dir)) cost += ASIDE;
    if (!heads(all[all.length - 1], all[all.length - 2], to.dir)) cost += ASIDE;
  }
  return cost;
}

/** The way a wire takes from one end to the other: short, with few corners, around the parts,
 *  and never joining another net on the way. If there is none, the plainest way regardless.
 *  `quick` only tries the simplest ways: for a picture while dragging. */
export function route(from: End, to: End, land: Terrain, net: number, quick = false): Point[] {
  const [[ax, ay], [bx, by]] = [from.at, to.at];
  if (ax === bx && ay === by) return [from.at];
  // most wires are a straight line, one corner, or a step: try those before searching
  const plain: Point[][] = [[from.at, [bx, ay], to.at], [from.at, [ax, by], to.at]];
  for (const x of between(ax, bx)) plain.push([from.at, [x, ay], [x, by], to.at]);
  for (const y of between(ay, by)) plain.push([from.at, [ax, y], [bx, y], to.at]);
  let best = plain[0];
  let least = Infinity;
  for (const path of plain) {
    const cost = price(path, from, to, land, net);
    if (cost < least) [best, least] = [path, cost];
  }
  const length = Math.abs(ax - bx) + Math.abs(ay - by);
  if (!quick && (land.has(net) || least > length + 2 * TURN + 2)) {
    const found = search(from, to, land, net, least);
    if (found) best = found;
  }
  return corners(best);
}

/** The whole numbers strictly between two, from the middle outwards. */
function between(a: number, b: number): number[] {
  const [lo, hi] = [Math.min(a, b) + 1, Math.max(a, b) - 1];
  const middle = Math.floor((a + b) / 2);
  const all = Array.from({ length: Math.max(0, Math.min(hi - lo + 1, 200)) }, (_, i) => lo + i);
  return all.sort((p, q) => Math.abs(p - middle) - Math.abs(q - middle));
}

const WAYS: Point[] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
/** How far around the two ends a way is looked for, in grid steps. */
const MARGIN = 14;

/** A* over grid points and headings, for ways cheaper than `limit`. */
function search(from: End, to: End, land: Terrain, net: number, limit: number): Point[] | null {
  const left = Math.min(from.at[0], to.at[0]) - MARGIN, top = Math.min(from.at[1], to.at[1]) - MARGIN;
  const cols = Math.abs(from.at[0] - to.at[0]) + 2 * MARGIN + 1, rows = Math.abs(from.at[1] - to.at[1]) + 2 * MARGIN + 1;
  if (cols * rows > 60000) return null;
  const goal = keyOf(...to.at);
  const cost = new Float64Array(cols * rows * 4).fill(Infinity);
  const came = new Int32Array(cols * rows * 4).fill(-1);
  const point = (s: number): Point => [left + ((s >> 2) % cols), top + Math.floor((s >> 2) / cols)];
  const least = land.has(net) ? SHARED : 1;
  const guess = (p: Point) => least * (Math.abs(p[0] - to.at[0]) + Math.abs(p[1] - to.at[1]));
  const heap = new Heap();
  const start = ((from.at[1] - top) * cols + from.at[0] - left) * 4;
  WAYS.forEach((way, d) => {
    cost[start + d] = from.dir && (way[0] !== from.dir[0] || way[1] !== from.dir[1]) ? ASIDE : 0;
    heap.push(start + d, cost[start + d] + guess(from.at));
  });
  for (let s = heap.pop(); s >= 0; s = heap.pop()) {
    const here = point(s);
    if (keyOf(...here) === goal) {
      const path: Point[] = [];
      for (let at = s; at >= 0; at = came[at]) path.push(point(at));
      return path.reverse();
    }
    WAYS.forEach((way, d) => {
      if (d === ((s & 3) + 2) % 4) return;
      const next: Point = [here[0] + way[0], here[1] + way[1]];
      const [col, row] = [next[0] - left, next[1] - top];
      if (col < 0 || row < 0 || col >= cols || row >= rows) return;
      let g = cost[s] + land.step(here, next, net, goal);
      if (d !== (s & 3)) g += s >> 2 === start >> 2 ? 1000 : land.corner(here, net); // the first heading is chosen above
      if (keyOf(...next) === goal && to.dir && (way[0] !== -to.dir[0] || way[1] !== -to.dir[1])) g += ASIDE;
      const n = (row * cols + col) * 4 + d;
      if (g >= cost[n] || g >= limit) return;
      cost[n] = g;
      came[n] = s;
      heap.push(n, g + guess(next));
    });
  }
  return null;
}

class Heap {
  private items: number[] = [];
  private ranks: number[] = [];

  push(item: number, rank: number) {
    let i = this.items.length;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (this.ranks[up] <= rank) break;
      this.items[i] = this.items[up];
      this.ranks[i] = this.ranks[up];
      i = up;
    }
    this.items[i] = item;
    this.ranks[i] = rank;
  }

  /** The item with the lowest rank, or -1. */
  pop(): number {
    if (!this.items.length) return -1;
    const top = this.items[0];
    const item = this.items.pop()!, rank = this.ranks.pop()!;
    const n = this.items.length;
    if (n) {
      let i = 0;
      for (;;) {
        let down = 2 * i + 1;
        if (down >= n) break;
        if (down + 1 < n && this.ranks[down + 1] < this.ranks[down]) down++;
        if (this.ranks[down] >= rank) break;
        this.items[i] = this.items[down];
        this.ranks[i] = this.ranks[down];
        i = down;
      }
      this.items[i] = item;
      this.ranks[i] = rank;
    }
    return top;
  }
}

/** How far down a copy has to go to touch nothing on the sheet: no part over another, and no pin
 *  or wire where it would join. */
export function clearance(sheet: Sheet, copy: Sheet): number {
  const boxes = sheet.parts.map(boxOf);
  const taken = new Set([...sheet.wires.flatMap((w) => walk(w.points)), ...sheet.parts.flatMap((p) => pinsOf(p).map((q) => q.at))].map((p) => keyOf(...p)));
  const points = [...copy.wires.flatMap((w) => walk(w.points)), ...copy.parts.flatMap((p) => pinsOf(p).map((q) => q.at))];
  const mine = copy.parts.map(boxOf);
  const free = (dy: number) => points.every(([x, y]) => !taken.has(keyOf(x, y + dy))) &&
    mine.every(([x0, y0, x1, y1]) => !boxes.some((b) => x0 < b[2] + 5 && x1 > b[0] - 5 && y0 + dy * 10 < b[3] + 5 && y1 + dy * 10 > b[1] - 5));
  let dy = 0;
  while (!free(dy) && dy < 20000) dy++;
  return dy;
}

// ---------- moving ----------
/** The sheet with some parts replaced (moved, turned, given other inputs) and some wires moved by
 *  `by`, with every wire that was joined to them led to where its end is now. Not tidied: while
 *  dragging, wires keep their ids. For a `preview` with many wires to lead, some may be crude. */
export function relocate(sheet: Sheet, parts: Map<string, Part>, wires: Set<string>, by: Point, preview = false): Sheet {
  const moved = new Map<number, End>();
  const stays = new Set<number>();
  const gone = new Set<number>();
  for (const old of sheet.parts) {
    const now = parts.get(old.id);
    if (!now) { for (const pin of pinsOf(old)) stays.add(pin.key); continue; }
    const pins = pinsOf(now);
    for (const pin of pinsOf(old)) {
      const same = pins.find((p) => p.name === pin.name && p.out === pin.out);
      if (same) moved.set(pin.key, { at: same.at, dir: same.dir });
      else gone.add(pin.key);
    }
  }
  for (const w of sheet.wires) {
    if (!wires.has(w.id)) continue;
    for (const end of [w.points[0], w.points[w.points.length - 1]]) {
      const key = keyOf(...end);
      if (!moved.has(key) && !stays.has(key)) moved.set(key, { at: [end[0] + by[0], end[1] + by[1]] });
    }
  }

  // a pin that is no longer there takes its wire with it: another pin may be in its place
  const lost = (key: number) => gone.has(key) && !moved.has(key) && !stays.has(key);
  sheet = { ...sheet, wires: sheet.wires.filter((w) => !lost(first(w)) && !lost(last(w))) };

  const net = joined(sheet);
  const all = sheet.parts.map((p) => parts.get(p.id) ?? p);
  // pins are in new places, so their nets are told by where they were
  const netAt = new Map<number, number>();
  for (const old of sheet.parts) for (const pin of pinsOf(old)) netAt.set(keyOf(...(moved.get(pin.key)?.at ?? pin.at)), net(pin.key));
  const land = new Terrain(all, (key) => netAt.get(key) ?? net(key));
  const shifted = (from: Point, to: Point) => to[0] - from[0] === by[0] && to[1] - from[1] === by[1];

  const out = new Map<string, Wire>();
  const put = (id: string, points: Point[], net: number) => { out.set(id, { id, points }); land.add(points, net); };
  const along: { wire: Wire; from: End; to: End }[] = [];
  const pending: { wire: Wire; from: End; to: End }[] = [];
  for (const w of sheet.wires) {
    const [a, b] = [w.points[0], w.points[w.points.length - 1]];
    const [na, nb] = [moved.get(keyOf(...a)), moved.get(keyOf(...b))];
    if (!na && !nb) { put(w.id, w.points, net(keyOf(...a))); continue; }
    const whole = na && nb && shifted(a, na.at) && shifted(b, nb.at);
    (whole ? along : pending).push({ wire: w, from: na ?? endAt(all, a), to: nb ?? endAt(all, b) });
  }
  // a wire between two things that move keeps its shape, unless that would now join another net
  for (const w of along) {
    const n = net(keyOf(...w.wire.points[0]));
    const points = w.wire.points.map(([x, y]): Point => [x + by[0], y + by[1]]);
    if (wires.has(w.wire.id) || price(points, w.from, w.to, land, n) < Infinity) put(w.wire.id, points, n);
    else pending.push(w);
  }
  for (const { wire, from, to } of pending) {
    const n = net(keyOf(...wire.points[0]));
    const points = route(from, to, land, n, preview && pending.length > 24);
    out.set(wire.id, { id: wire.id, points });
    if (points.length > 1) land.add(points, n);
  }
  // an end moved right onto the other leaves no wire
  return { parts: all, wires: sheet.wires.map((w) => out.get(w.id)!).filter((w) => w.points.length > 1) };
}

/** A point as a wire's end, pointing as the pin there does. */
export function endAt(parts: Part[], at: Point): End {
  const key = keyOf(...at);
  for (const p of parts) for (const pin of pinsOf(p)) if (pin.key === key) return { at, dir: pin.dir };
  return { at };
}
