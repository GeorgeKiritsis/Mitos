// What each part looks like: its pins on the grid and its outline. The sheet and the library
// both draw from here. Coordinates are in tenths of a grid step around the part's position, for
// a part that isn't turned; `pinsOf` and `boxOf` turn them. Pure.
import type { Part, Point } from "./circuit";
import { KINDS } from "./parts";

export interface Pin {
  name: string;
  out: boolean;
  /** Where a wire joins it, in grid steps. */
  at: Point;
  /** Which way it points, away from the body. */
  dir: Point;
  /** Where its lead meets the body, in tenths. */
  root: Point;
}

export interface Shape {
  pins: Pin[];
  /** The body, for clicking and for wires to go around: left, top, right, bottom, in tenths. */
  box: [number, number, number, number];
  /** Filled outlines, and lines on top of them. */
  body: string;
  lines: string;
  texts: { at: Point; text: string; size: number }[];
}

const left = (name: string, y: number, x = -3, root = -20): Pin => ({ name, out: false, at: [x, y], dir: [-1, 0], root: [root, y * 10] });
const right = (name: string, y: number, x = 3, root = 20): Pin => ({ name, out: true, at: [x, y], dir: [1, 0], root: [root, y * 10] });
const below = (name: string, x: number, y: number, root: number): Pin => ({ name, out: false, at: [x, y], dir: [0, 1], root: [x * 10, root] });

/** Rows for n pins around the middle. An even count leaves the middle row out, so the parts stay
 *  symmetric and an output in the middle stays on the grid. */
export function spread(n: number): number[] {
  if (n % 2) return Array.from({ length: n }, (_, i) => i - (n - 1) / 2);
  return Array.from({ length: n }, (_, i) => (i < n / 2 ? i - n / 2 : i - n / 2 + 1));
}

const circle = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
const rect = (x0: number, y0: number, x1: number, y1: number) => `M${x0} ${y0}H${x1}V${y1}H${x0}z`;

function gate(kind: string, inputs: number): Shape {
  const inverted = kind === "nand" || kind === "nor" || kind === "xnor";
  const round = kind !== "and" && kind !== "nand";
  const exclusive = kind === "xor" || kind === "xnor";
  const rows = spread(inputs);
  const reach = Math.max(20, rows[rows.length - 1] * 10 + 5);
  // the hollow back of an OR: how far in it is at height y
  const back = (y: number) => (Math.abs(y) >= 20 ? -20 : -20 + 5 * (1 - (y / 20) ** 2)) - (exclusive ? 5 : 0);
  const edge = round ? "M-20 -20Q-10 0 -20 20C2 20 12 12 20 0C12 -12 2 -20 -20 -20z" : "M-20 -20H0A20 20 0 0 1 0 20H-20z";
  let lines = exclusive ? "M-25 -20Q-15 0 -25 20" : "";
  // more inputs than the body is tall: its back goes on up and down
  if (reach > 20) lines += `M${exclusive ? -25 : -20} ${-reach}V-20M${exclusive ? -25 : -20} 20V${reach}`;
  return {
    pins: [...rows.map((y, i) => left(String(i), y, -3, round ? back(y * 10) : -20)), right("out", 0, 3, inverted ? 27 : 20)],
    box: [-20, -reach, inverted ? 27 : 20, reach],
    body: edge + (inverted ? circle(23.5, 0, 3.5) : ""),
    lines,
    texts: [],
  };
}

/** A box with its pins named inside. */
function chip(ins: [string, number][], outs: [string, number][], half: number, clock?: number): Shape {
  const text = (at: Point, t: string) => ({ at, text: t, size: 9 });
  return {
    pins: [...ins.map(([n, y]) => left(n, y)), ...outs.map(([n, y]) => right(n, y))],
    box: [-20, -half, 20, half],
    body: rect(-20, -half, 20, half),
    lines: clock === undefined ? "" : `M-20 ${clock * 10 - 5}l7 5l-7 5`,
    texts: [
      ...ins.filter(([n]) => n !== "CLK").map(([n, y]) => text([n.length > 1 ? -10 : -13, y * 10], n)),
      ...outs.map(([n, y]) => text([12, y * 10], n)),
    ],
  };
}

function plexer(kind: string, select: number): Shape {
  const rows = spread(2 ** select);
  const h = rows[rows.length - 1] * 10 + 10;
  const w = select > 1 ? 20 : 10;
  const x = w / 10 + 1;
  if (kind === "decoder") {
    const ins = spread(select).map((y, i): [string, number] => [`A${i}`, y]);
    const outs = rows.map((y, i): [string, number] => [String(i), y]);
    return chip(ins, outs, h);
  }
  const wide = kind === "mux" ? -1 : 1; // the side with many wires is the taller one
  const slope = (px: number) => h - 5 + (5 * wide * px) / w;
  const lines = (select === 3 ? [-1, 0, 1] : select === 2 ? [-1, 1] : [0]).map((px, i) => below(`S${i}`, px, h / 10 + 1, slope(px * 10)));
  const many = rows.map((y, i) => (kind === "mux" ? left(String(i), y, -x, -w) : right(String(i), y, x, w)));
  const one = kind === "mux" ? right("out", 0, x, w) : left("in", 0, -x, -w);
  return {
    pins: kind === "mux" ? [...many, ...lines, one] : [one, ...lines, ...many],
    box: [-w, -h, w, h],
    body: kind === "mux" ? `M${-w} ${-h}L${w} ${10 - h}V${h - 10}L${-w} ${h}z` : `M${-w} ${10 - h}L${w} ${-h}V${h}L${-w} ${h - 10}z`,
    lines: "",
    texts: [],
  };
}

const source = (body = rect(-10, -10, 10, 10), lines = ""): Shape => ({ pins: [right("out", 0, 2, 10)], box: [-10, -10, 10, 10], body, lines, texts: [] });
const sink = (body: string): Shape => ({ pins: [left("in", 0, -2, -10)], box: [-10, -10, 10, 10], body, lines: "", texts: [] });
const NOTQ = "Q\u0305";

function make(kind: string, inputs: number, select: number): Shape {
  switch (kind) {
    case "pin-in": case "constant": case "switch": case "button": return source();
    case "clock": return source(undefined, "M-6 4H-3V-4H3V4H6");
    case "pin-out": case "led": return sink(circle(0, 0, 10));
    case "not": return { pins: [left("in", 0, -2, -12), right("out", 0, 2, 17)], box: [-12, -12, 17, 12], body: `M-12 -12L10 0L-12 12z${circle(13.5, 0, 3.5)}`, lines: "", texts: [] };
    case "buffer": case "tristate": {
      const pins = [left("in", 0, -2, -12), right("out", 0, 2, 10)];
      if (kind === "tristate") pins.splice(1, 0, below("EN", 0, 2, 6));
      return { pins, box: [-12, -12, 10, 12], body: "M-12 -12L10 0L-12 12z", lines: "", texts: [] };
    }
    case "mux": case "demux": case "decoder": return plexer(kind, select);
    case "half-adder": return chip([["A", -1], ["B", 1]], [["S", -1], ["C", 1]], 20);
    case "full-adder": return chip([["A", -2], ["B", 0], ["Ci", 2]], [["S", -1], ["Co", 1]], 30);
    case "sr-latch": return chip([["S", -1], ["R", 1]], [["Q", -1], [NOTQ, 1]], 20);
    case "d-flipflop": return chip([["D", -1], ["CLK", 1]], [["Q", -1], [NOTQ, 1]], 20, 1);
    case "t-flipflop": return chip([["T", -1], ["CLK", 1]], [["Q", -1], [NOTQ, 1]], 20, 1);
    case "jk-flipflop": return chip([["J", -2], ["CLK", 0], ["K", 2]], [["Q", -2], [NOTQ, 2]], 30, 0);
    case "seven-segment": return { pins: spread(7).map((y, i) => left("abcdefg"[i], y)), box: [-20, -40, 20, 40], body: rect(-20, -40, 20, 40), lines: "", texts: [] };
    case "hex-display": return { pins: spread(4).map((y, i) => left(String(i), y)), box: [-20, -30, 20, 30], body: rect(-20, -30, 20, 30), lines: "", texts: [] };
    default: return gate(kind, inputs);
  }
}

const shapes = new Map<string, Shape>();

export const inputsOf = (p: Pick<Part, "inputs">) => p.inputs ?? 2;
export const selectOf = (p: Pick<Part, "kind" | "select">) => p.select ?? (p.kind === "decoder" ? 2 : 1);

export function shapeOf(p: Pick<Part, "kind" | "inputs" | "select">): Shape {
  const key = `${p.kind} ${inputsOf(p)} ${selectOf(p)}`;
  let shape = shapes.get(key);
  if (!shape) shapes.set(key, (shape = make(p.kind, inputsOf(p), selectOf(p))));
  return shape;
}

/** A point turned by quarter turns clockwise. */
export function turn([x, y]: Point, rot = 0): Point {
  for (let i = 0; i < rot; i++) [x, y] = [-y, x];
  return [x || 0, y || 0]; // no -0
}

export interface PlacedPin extends Pin { key: number }

/** One number for a grid point, to look points up by. */
export const keyOf = (x: number, y: number) => (x + 32768) * 65536 + (y + 32768);

const placed = new WeakMap<Part, PlacedPin[]>();

/** A part's pins where they are on the sheet. */
export function pinsOf(p: Part): PlacedPin[] {
  let pins = placed.get(p);
  if (!pins) {
    pins = shapeOf(p).pins.map((pin) => {
      const [x, y] = turn(pin.at, p.rot);
      const at: Point = [p.x + x, p.y + y];
      return { ...pin, at, dir: turn(pin.dir, p.rot), root: turn(pin.root, p.rot), key: keyOf(...at) };
    });
    placed.set(p, pins);
  }
  return pins;
}

/** A part's body on the sheet, in tenths of a grid step. */
export function boxOf(p: Part): [number, number, number, number] {
  const [x0, y0, x1, y1] = shapeOf(p).box;
  const [a, b] = [turn([x0, y0], p.rot), turn([x1, y1], p.rot)];
  return [p.x * 10 + Math.min(a[0], b[0]), p.y * 10 + Math.min(a[1], b[1]), p.x * 10 + Math.max(a[0], b[0]), p.y * 10 + Math.max(a[1], b[1])];
}

// ---------- seven segments ----------
/** The segments a to g of a digit 26 wide and 48 tall around the middle. */
export const SEGMENTS = [
  "M-9 -24H9", "M12 -21V-3", "M12 3V21", "M-9 24H9", "M-12 3V21", "M-12 -21V-3", "M-9 0H9",
];
/** Which segments make each hex digit: bit 0 is a, bit 6 is g. */
export const DIGITS = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f, 0x77, 0x7c, 0x39, 0x5e, 0x79, 0x71];

// ---------- the library's pictures ----------
const EXTRA: Record<string, string> = {
  "pin-in": '<text x="0" y="4.3" font-size="12">1</text>',
  "pin-out": '<text x="0" y="4.3" font-size="12">1</text>',
  constant: '<text x="0" y="4.3" font-size="12">1</text>',
  switch: '<path class="line" d="M-4 6V-6H4V6z"/><path class="lit" d="M-2 -4H2V0H-2z"/>',
  button: `<path class="line" d="${circle(0, 0, 5.5)}"/>`,
  led: `<path class="lit" d="${circle(0, 0, 6)}"/>`,
  "seven-segment": `<path class="lit-line" d="${SEGMENTS.filter((_, i) => (DIGITS[2] >> i) & 1).join("")}"/>`,
  "hex-display": `<path class="lit-line" d="${SEGMENTS.filter((_, i) => (DIGITS[10] >> i) & 1).join("")}"/>`,
};

export function symbol(kind: string): string {
  if (!KINDS.has(kind)) return "";
  const s = shapeOf({ kind });
  const xs = s.pins.map((p) => p.at[0] * 10), ys = s.pins.map((p) => p.at[1] * 10);
  const [x0, x1] = [Math.min(s.box[0], ...xs) - 2, Math.max(s.box[2], ...xs) + 2];
  const [y0, y1] = [Math.min(s.box[1], ...ys) - 2, Math.max(s.box[3], ...ys) + 2];
  // everything at one scale, unless it is too tall for its tile
  const scale = Math.min(0.72, 34 / (y1 - y0));
  const leads = s.pins.map((p) => `M${p.at[0] * 10} ${p.at[1] * 10}L${p.root[0]} ${p.root[1]}`).join("");
  const texts = s.texts.map((t) => `<text x="${t.at[0]}" y="${t.at[1] + t.size * 0.35}" font-size="${t.size}">${t.text}</text>`).join("");
  return `<svg class="symbol" width="${(x1 - x0) * scale}" height="${(y1 - y0) * scale}" viewBox="${x0} ${y0} ${x1 - x0} ${y1 - y0}" aria-hidden="true"><path class="lead" d="${leads}"/><path class="body" d="${s.body}"/><path class="line" d="${s.lines}"/>${texts}${EXTRA[kind] ?? ""}</svg>`;
}
