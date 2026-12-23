// The circuit file, `.mitos`: JSON with every part and wire on a line of its own under a stable
// id, so a change to a circuit reads as a small diff in git. Pure.
//
// Positions are in grid steps. A sheet is never changed in place: every edit makes a new one, so
// undo only has to keep the old.
import { KINDS } from "./parts";

export const FORMAT = "mitos/1";
export const EXT = ".mitos";

export interface Part {
  id: string;
  kind: string;
  x: number;
  y: number;
  /** Quarter turns clockwise. */
  rot?: number;
  label?: string;
  /** How many inputs a gate has; 2 when left out. */
  inputs?: number;
  /** How many select lines a plexer has; 1 when left out (2 for a decoder). */
  select?: number;
  /** What a constant drives, or what an input starts at. */
  value?: number;
  /** A clock toggles every this many gate delays. */
  period?: number;
}

export type Point = [number, number];

export interface Wire {
  id: string;
  /** The ends and the corners between them; each stretch is level or upright. */
  points: Point[];
}

export interface Sheet {
  parts: Part[];
  wires: Wire[];
}

export interface CircuitFile {
  format: typeof FORMAT;
  /** The circuit's sheets by name; "main" is the top level, the others are its subcircuits. */
  circuits: Record<string, Sheet>;
}

export const emptySheet = (): Sheet => ({ parts: [], wires: [] });
export const emptyCircuit = (): CircuitFile => ({ format: FORMAT, circuits: { main: emptySheet() } });

/** An id no part or wire of the sheet has: the letter and the next number. */
export function newIds(sheet: Sheet, letter: "p" | "w"): () => string {
  let last = 0;
  for (const { id } of [...sheet.parts, ...sheet.wires]) if (id[0] === letter) last = Math.max(last, parseInt(id.slice(1), 10) || 0);
  return () => `${letter}${++last}`;
}

// ---------- writing ----------
const KEYS = ["id", "kind", "x", "y", "rot", "label", "inputs", "select", "value", "period"] as const;

export function serialize(file: CircuitFile): string {
  const part = (p: Part) => JSON.stringify(Object.fromEntries(KEYS.filter((k) => p[k] !== undefined).map((k) => [k, p[k]])));
  const wire = (w: Wire) => JSON.stringify({ id: w.id, path: w.points.map((p) => p.join(",")).join(" ") });
  const list = (lines: string[]) => (lines.length ? `[\n${lines.map((l) => `        ${l}`).join(",\n")}\n      ]` : "[]");
  const sheets = Object.keys(file.circuits).sort().map((name) => {
    const s = file.circuits[name];
    return `    ${JSON.stringify(name)}: {\n      "parts": ${list(s.parts.map(part))},\n      "wires": ${list(s.wires.map(wire))}\n    }`;
  });
  return `{\n  "circuits": {\n${sheets.join(",\n")}\n  },\n  "format": "${FORMAT}"\n}\n`;
}

// ---------- reading ----------
/** Reads a circuit file, or says in words why it can't. Nothing is dropped quietly: the file is
 *  written back after the next edit, and what wasn't understood would be lost. */
export function parse(text: string): { file: CircuitFile } | { error: string } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { error: "The file isn't valid JSON. It may have been cut short or edited by hand." };
  }
  const o = json as Partial<CircuitFile> | null;
  if (!o || typeof o !== "object") return { error: "The file doesn't hold a circuit." };
  if (o.format !== FORMAT) {
    return { error: typeof o.format === "string" ? `The file is in format ${o.format}, which this version of Mitos can't read.` : "The file doesn't say it is a Mitos circuit." };
  }
  if (!o.circuits || typeof o.circuits !== "object" || !o.circuits.main) return { error: "The file has no main circuit in it." };
  const circuits: Record<string, Sheet> = {};
  try {
    for (const [name, sheet] of Object.entries(o.circuits)) circuits[name] = readSheet(sheet);
  } catch (e) {
    return { error: (e as Error).message };
  }
  return { file: { format: FORMAT, circuits } };
}

function readSheet(raw: unknown): Sheet {
  const s = raw as { parts?: unknown; wires?: unknown } | null;
  if (!s || !Array.isArray(s.parts) || !Array.isArray(s.wires)) throw new Error("A sheet in the file has no parts or wires list.");
  const seen = new Set<string>();
  const id = (v: unknown, letter: string): string => {
    if (typeof v !== "string" || !new RegExp(`^${letter}\\d{1,9}$`).test(v)) throw new Error(`The file has a ${letter === "p" ? "part" : "wire"} without a proper id.`);
    if (seen.has(v)) throw new Error(`The file has two things with the id ${v}.`);
    seen.add(v);
    return v;
  };
  return { parts: s.parts.map((p) => readPart(p, id)), wires: s.wires.map((w) => readWire(w, id)) };
}

/** Far more than a sheet needs, and small enough for the arithmetic on points. */
const FAR = 10000;
const whole = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;

function readPart(raw: unknown, id: (v: unknown, letter: string) => string): Part {
  const p = raw as Part;
  const part: Part = { id: id(p?.id, "p"), kind: p.kind, x: p.x, y: p.y };
  const kind = KINDS.get(p.kind);
  if (!kind) throw new Error(`Part ${part.id} is a “${p.kind}”, which this version of Mitos doesn't have.`);
  const bad = (what: string) => new Error(`Part ${part.id} has a ${what} that makes no sense.`);
  if (!whole(p.x, -FAR, FAR) || !whole(p.y, -FAR, FAR)) throw bad("position");
  if (p.rot !== undefined) { if (!whole(p.rot, 0, 3)) throw bad("rotation"); if (p.rot) part.rot = p.rot; }
  if (p.label !== undefined) { if (typeof p.label !== "string") throw bad("label"); part.label = p.label; }
  for (const [key, [lo, hi]] of Object.entries({ inputs: [2, 8], select: [1, 3], value: [0, 1], period: [1, 1e6] }) as [keyof Part & ("inputs" | "select" | "value" | "period"), number[]][]) {
    if (p[key] === undefined) continue;
    if (!whole(p[key], lo, hi)) throw bad(key);
    part[key] = p[key];
  }
  return part;
}

function readWire(raw: unknown, id: (v: unknown, letter: string) => string): Wire {
  const w = raw as { id?: unknown; path?: unknown };
  const wire: Wire = { id: id(w?.id, "w"), points: [] };
  if (typeof w.path === "string") wire.points = w.path.split(" ").map((p) => p.split(",").map(Number) as Point);
  const { points } = wire;
  const good = points.length >= 2 && points.every((p, i) =>
    p.length === 2 && whole(p[0], -FAR, FAR) && whole(p[1], -FAR, FAR) && (i === 0 || (p[0] === points[i - 1][0]) !== (p[1] === points[i - 1][1])));
  if (!good) throw new Error(`Wire ${wire.id} has a path that makes no sense.`);
  return wire;
}

// ---------- names ----------
/** A file name the user typed, made into a circuit path: the extension added, slashes kept. */
export function circuitPath(name: string): string {
  const clean = name.trim().replace(/\\/g, "/").replace(/^\/+/, "");
  return clean.toLowerCase().endsWith(EXT) ? clean : clean + EXT;
}

/** Why a typed circuit name can't be used, or null when it can. */
export function invalidName(name: string, existing: string[]): string | null {
  const path = circuitPath(name);
  if (path.split("/").some((part) => part === "" || part.startsWith("."))) return "That name isn't allowed: no empty parts, and none that start with a dot.";
  if (/[<>:"|?*\u0000-\u001f]/.test(path)) return "A file name can't hold < > : \" | ? or *.";
  if (existing.some((e) => e.toLowerCase() === path.toLowerCase())) return `${path} already exists.`;
  return null;
}
