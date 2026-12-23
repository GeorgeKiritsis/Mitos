import fs from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { type Part, type Point, type Sheet, emptyCircuit, parse, serialize } from "../src/circuit";
import { compile, sameCircuit, withInputs } from "../src/compile";
import { Engine } from "../src/engine";
import { PARTS } from "../src/parts";
import { keyOf, pinsOf, spread } from "../src/shapes";
import { Terrain, corners, dots, endAt, joined, relocate, route, tidy, walk } from "../src/wiring";

let engine: Engine;
beforeAll(async () => { engine = await Engine.start(fs.readFileSync("src/engine.wasm")); });

/** Puts parts on a sheet and wires them by pin name, with the router the editor uses. */
class Board {
  sheet: Sheet = { parts: [], wires: [] };
  part(kind: string, x: number, y: number, more: Partial<Part> = {}) {
    const id = `p${this.sheet.parts.length + 1}`;
    this.sheet = { ...this.sheet, parts: [...this.sheet.parts, { id, kind, x, y, ...more }] };
    return id;
  }
  pin(id: string, name: string, out?: boolean): Point {
    const part = this.sheet.parts.find((p) => p.id === id)!;
    return pinsOf(part).find((p) => p.name === name && (out === undefined || p.out === out))!.at;
  }
  wire(a: Point, b: Point) {
    const net = joined(this.sheet);
    const land = new Terrain(this.sheet.parts, net);
    for (const w of this.sheet.wires) land.add(w.points);
    const points = route(endAt(this.sheet.parts, a), endAt(this.sheet.parts, b), land, net(keyOf(...a)));
    const next = Math.max(0, ...this.sheet.wires.map((w) => +w.id.slice(1))) + 1;
    this.sheet = tidy({ ...this.sheet, wires: [...this.sheet.wires, { id: `w${next}`, points }] });
  }
}

/** Runs a sheet with these inputs until it rests, and reads a pin. */
function level(b: Board, inputs: Record<string, number>, id: string, pin: string, out = false) {
  const c = compile(b.sheet);
  engine.load(withInputs(c, (p) => inputs[p] ?? 0));
  expect(engine.rest()).toBe(true);
  const index = pinsOf(b.sheet.parts.find((p) => p.id === id)!).findIndex((p) => p.name === pin && p.out === out);
  return engine.levels()[c.pins.get(id)![index]];
}

describe("every part", () => {
  it("compiles to something the engine takes, with its pins on distinct points", () => {
    for (const { id: kind } of PARTS) for (let rot = 0; rot < 4; rot++) {
      const b = new Board();
      const id = b.part(kind, 5, 5, { rot });
      engine.load(compile(b.sheet).words);
      const keys = pinsOf(b.sheet.parts[0]).map((p) => p.key);
      expect(new Set(keys).size, `${kind} ${id}`).toBe(keys.length);
    }
  });

  const tables: Record<string, (...v: number[]) => number> = {
    and: (...v) => +v.every(Boolean), or: (...v) => +v.some(Boolean), xor: (...v) => v.reduce((a, x) => a ^ x),
    nand: (...v) => +!v.every(Boolean), nor: (...v) => +!v.some(Boolean), xnor: (...v) => 1 ^ v.reduce((a, x) => a ^ x),
  };
  it.each(Object.keys(tables))("%s follows its truth table with 2 to 4 inputs", (kind) => {
    for (const n of [2, 3, 4]) {
      const b = new Board();
      const g = b.part(kind, 20, 20, { inputs: n });
      const ins = spread(n).map((y, i) => b.part("switch", 5, 20 + y * 3 + i));
      ins.forEach((s, i) => b.wire(b.pin(s, "out"), b.pin(g, String(i))));
      for (let v = 0; v < 2 ** n; v++) {
        const bits = ins.map((_, i) => (v >> i) & 1);
        expect(level(b, Object.fromEntries(ins.map((s, i) => [s, bits[i]])), g, "out", true)).toBe(tables[kind](...bits));
      }
    }
  });

  it("the full adder adds", () => {
    const b = new Board();
    const fa = b.part("full-adder", 20, 10);
    const ins = ["A", "B", "Ci"].map((name, i) => { const s = b.part("switch", 5, 4 + i * 5); b.wire(b.pin(s, "out"), b.pin(fa, name)); return s; });
    for (let v = 0; v < 8; v++) {
      const set = Object.fromEntries(ins.map((s, i) => [s, (v >> i) & 1]));
      const sum = (v & 1) + ((v >> 1) & 1) + (v >> 2);
      expect(level(b, set, fa, "S", true) + 2 * level(b, set, fa, "Co", true)).toBe(sum);
    }
  });

  it.each([1, 2, 3])("plexers with %i select lines pick the right one", (select) => {
    for (const kind of ["mux", "demux", "decoder"]) {
      const b = new Board();
      const m = b.part(kind, 30, 30, { select });
      const pins = pinsOf(b.sheet.parts[0]).filter((p) => !p.out);
      const ins = pins.map((p, i) => { const s = b.part("switch", 0, i * 4); b.sheet = tidy({ ...b.sheet, wires: [...b.sheet.wires] }); b.wire(b.pin(s, "out"), p.at); return s; });
      const lines = pins.map((p, i) => ({ p, i })).filter(({ p }) => /^[SA]\d$/.test(p.name));
      for (let pick = 0; pick < 2 ** select; pick++) {
        const set: Record<string, number> = {};
        lines.forEach(({ i }, bit) => { set[ins[i]] = (pick >> bit) & 1; });
        if (kind === "mux") {
          set[ins[pins.findIndex((p) => p.name === String(pick))]] = 1;
          expect(level(b, set, m, "out", true)).toBe(1);
        } else {
          if (kind === "demux") set[ins[pins.findIndex((p) => p.name === "in")]] = 1;
          for (let o = 0; o < 2 ** select; o++) expect(level(b, set, m, String(o), true)).toBe(+(o === pick));
        }
      }
    }
  });

  it("flip-flops toggle and the latch holds", () => {
    for (const [kind, highs] of [["t-flipflop", ["T"]], ["jk-flipflop", ["J", "K"]]] as const) {
      const b = new Board();
      const ff = b.part(kind, 20, 20);
      const clk = b.part("switch", 5, 20);
      b.wire(b.pin(clk, "out"), b.pin(ff, "CLK"));
      highs.forEach((name, i) => { const c = b.part("constant", 8, 8 + i * 24); b.wire(b.pin(c, "out"), b.pin(ff, name)); });
      const c = compile(b.sheet);
      engine.load(c.words);
      engine.rest();
      const q = c.pins.get(ff)![pinsOf(b.sheet.parts[0]).findIndex((p) => p.name === "Q")];
      const seen = [engine.levels()[q]];
      for (let i = 0; i < 4; i++) for (const v of [1, 0]) { engine.setInput(c.inputs.get(clk)!.part, v); engine.rest(); if (v) seen.push(engine.levels()[q]); }
      expect(seen, kind).toEqual([0, 1, 0, 1, 0]);
    }
  });
});

describe("wires", () => {
  it("join where one ends on another, and not where they cross", () => {
    const s = tidy({ parts: [], wires: [
      { id: "w1", points: [[0, 5], [10, 5]] },
      { id: "w2", points: [[5, 0], [5, 10]] },
      { id: "w3", points: [[8, 5], [8, 9]] },
    ] });
    const net = joined(s);
    expect(net(keyOf(0, 5))).toBe(net(keyOf(8, 9)));
    expect(net(keyOf(0, 5))).not.toBe(net(keyOf(5, 0)));
    expect(dots(s)).toEqual([[8, 5]]);
    expect(s.wires).toHaveLength(4);
  });

  it("are one wire again when nothing joins them, and tidying twice changes nothing", () => {
    const s = tidy({ parts: [], wires: [
      { id: "w1", points: [[0, 0], [4, 0]] }, { id: "w2", points: [[4, 0], [4, 4]] }, { id: "w3", points: [[2, 0], [4, 0]] },
    ] });
    expect(tidy(s)).toEqual(s);
    const plain = tidy({ parts: [], wires: [{ id: "w1", points: [[0, 0], [4, 0]] }, { id: "w2", points: [[4, 0], [4, 4]] }] });
    expect(plain.wires).toEqual([{ id: "w1", points: [[0, 0], [4, 0], [4, 4]] }]);
  });

  /** Which pins are joined, by name: what must survive any move. */
  const netlist = (s: Sheet) => {
    const net = joined(s);
    const groups = new Map<number, string[]>();
    for (const p of s.parts) for (const pin of pinsOf(p)) { const k = net(pin.key); groups.set(k, [...(groups.get(k) ?? []), `${p.id}.${pin.name}.${pin.out}`]); }
    return [...groups.values()].map((g) => g.sort().join(" ")).sort();
  };

  it("keep every connection, and make no new one, while parts are dragged about", () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
    let checked = 0, clashes = 0;
    for (let round = 0; round < 400; round++) {
      const b = new Board();
      const ids = Array.from({ length: 6 }, (_, i) => b.part(["and", "or", "not", "d-flipflop", "mux", "led"][i], 12 * (i % 3) + 5, 14 * Math.floor(i / 3) + 5));
      for (let i = 0; i < 6; i++) {
        const from = pinsOf(b.sheet.parts[rnd(5)]).filter((p) => p.out), to = pinsOf(b.sheet.parts[rnd(6)]).filter((p) => !p.out);
        b.wire(from[rnd(from.length)].at, to[rnd(to.length)].at);
      }
      const before = netlist(b.sheet);
      for (let m = 0; m < 5; m++) {
        const old = b.sheet.parts[rnd(6)];
        const by: Point = [rnd(9) - 4, rnd(9) - 4];
        const now = { ...old, x: old.x + by[0], y: old.y + by[1] };
        // a pin put right on another's wire does join it: that is the rule, not a fault
        const others = new Set(b.sheet.parts.filter((p) => p.id !== old.id).flatMap((p) => pinsOf(p).map((q) => q.key)));
        for (const w of b.sheet.wires) for (const q of walk(w.points)) others.add(keyOf(...q));
        if (pinsOf(now).some((q) => others.has(q.key))) continue;
        const next = tidy(relocate(b.sheet, new Map([[old.id, now]]), new Set(), by));
        checked++;
        if (JSON.stringify(netlist(next)) !== JSON.stringify(before)) { clashes++; continue; }
        b.sheet = next;
      }
      expect(ids).toHaveLength(6);
    }
    expect(checked).toBeGreaterThan(100);
    expect(clashes).toBe(0);
  });

  it("go with a pin that is no longer there, and not to the pin that takes its place", () => {
    const b = new Board();
    const g = b.part("and", 20, 20, { inputs: 3 });
    const s = [0, 1, 2].map((i) => b.part("switch", 5, 10 + i * 8));
    s.forEach((id, i) => b.wire(b.pin(id, "out"), b.pin(g, String(i))));
    const next = tidy(relocate(b.sheet, new Map([[g, { ...b.sheet.parts[0], inputs: 2 }]]), new Set(), [0, 0]));
    expect(netlist(next)).toEqual([`${g}.0.false ${s[0]}.out.true`, `${g}.1.false ${s[1]}.out.true`, `${g}.out.true`, `${s[2]}.out.true`].sort());
  });

  it("moving a part leaves the simulation as it was", () => {
    const b = new Board();
    const s = b.part("switch", 0, 0), n = b.part("not", 10, 0);
    b.wire(b.pin(s, "out"), b.pin(n, "in"));
    const moved = tidy(relocate(b.sheet, new Map([[n, { ...b.sheet.parts[1], y: 6 }]]), new Set(), [0, 6]));
    expect(sameCircuit(compile(b.sheet), compile(moved))).toBe(true);
  });

  it("take corners out of a straight path", () => {
    expect(corners([[0, 0], [1, 0], [2, 0], [2, 0], [2, 3]])).toEqual([[0, 0], [2, 0], [2, 3]]);
  });
});

describe("the file", () => {
  it("reads back as written", () => {
    const file = emptyCircuit();
    const b = new Board();
    const s = b.part("switch", 0, 0, { label: "Ώρα \"A\"", value: 1 }), n = b.part("nand", 10, 0, { rot: 1, inputs: 3 });
    b.wire(b.pin(s, "out"), b.pin(n, "0"));
    file.circuits.main = b.sheet;
    const back = parse(serialize(file));
    expect(back).toEqual({ file });
    expect(parse(serialize(emptyCircuit()))).toEqual({ file: emptyCircuit() });
  });

  it("says what is wrong instead of dropping it", () => {
    const bad = (parts: unknown[], wires: unknown[] = []) => parse(JSON.stringify({ format: "mitos/1", circuits: { main: { parts, wires } } }));
    expect(bad([{ id: "p1", kind: "warp", x: 0, y: 0 }])).toHaveProperty("error");
    expect(bad([{ id: "p1", kind: "and", x: 0.5, y: 0 }])).toHaveProperty("error");
    expect(bad([{ id: "p1", kind: "and", x: 0, y: 0 }, { id: "p1", kind: "or", x: 9, y: 0 }])).toHaveProperty("error");
    expect(bad([], [{ id: "w1", path: "0,0 5,5" }])).toHaveProperty("error");
    expect(bad([], [{ id: "w1", path: "0,0 1e9,0" }])).toHaveProperty("error");
    expect(parse("{")).toHaveProperty("error");
  });
});
