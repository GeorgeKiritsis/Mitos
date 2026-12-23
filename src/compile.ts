// From a sheet to what the engine runs: nets from the wiring, and each part as one or more
// engine parts. Only the wiring decides the result, not where things are, so moving a part
// leaves the simulation as it is. Pure.
import type { Part, Sheet } from "./circuit";
import { DEFAULT_PERIOD } from "./parts";
import { keyOf, pinsOf, selectOf } from "./shapes";
import { joined } from "./wiring";

/** The engine's kinds, numbered as in crates/wasm. */
const enum K { Input, Constant, Clock, Buffer, Not, And, Or, Nand, Nor, Xor, Xnor, Tristate, DFlipFlop }

export interface Compiled {
  /** The circuit as `load` in crates/wasm reads it; inputs start at 0 until `withInputs`. */
  words: number[];
  nets: number;
  /** Each part's nets, in the order of its pins. */
  pins: Map<string, number[]>;
  /** Each wire's net; -1 for one that no pin is on. */
  wires: Map<string, number>;
  /** Parts set from outside: their number in the engine, and where their start is in `words`. */
  inputs: Map<string, { part: number; at: number }>;
  clocks: number;
}

/** Whether the part is one that a click sets. */
export const isInput = (kind: string) => kind === "pin-in" || kind === "switch" || kind === "button";

export function compile(sheet: Sheet): Compiled {
  const find = joined(sheet);
  const numbers = new Map<number, number>();
  let nets = 0;
  const pins = new Map<string, number[]>();
  for (const p of sheet.parts) {
    pins.set(p.id, pinsOf(p).map((pin) => {
      const group = find(pin.key);
      let net = numbers.get(group);
      if (net === undefined) numbers.set(group, (net = nets++));
      return net;
    }));
  }
  const wires = new Map(sheet.wires.map((w) => [w.id, numbers.get(find(keyOf(...w.points[0]))) ?? -1]));

  const parts: number[] = [];
  let count = 0;
  let clocks = 0;
  const inputs: Compiled["inputs"] = new Map();
  /** Adds an engine part and gives the net it drives: a new one unless told which. */
  const add = (kind: K, from: number[], to = nets++, setting = 0) => {
    parts.push(kind, to, 1, setting, from.length, ...from);
    count++;
    return to;
  };

  for (const p of sheet.parts) {
    const n = pins.get(p.id)!;
    const out = n[n.length - 1];
    switch (p.kind) {
      case "pin-in": case "switch": case "button":
        add(K.Input, [], out);
        inputs.set(p.id, { part: count - 1, at: parts.length - 2 });
        break;
      case "constant": add(K.Constant, [], out, p.value ?? 1); break;
      case "clock": add(K.Clock, [], out, p.period ?? DEFAULT_PERIOD); clocks++; break;
      case "buffer": add(K.Buffer, [n[0]], out); break;
      case "not": add(K.Not, [n[0]], out); break;
      case "and": case "or": case "nand": case "nor": case "xor": case "xnor":
        add({ and: K.And, or: K.Or, nand: K.Nand, nor: K.Nor, xor: K.Xor, xnor: K.Xnor }[p.kind], n.slice(0, -1), out);
        break;
      case "tristate": add(K.Tristate, [n[0], n[1]], out); break;
      case "mux": case "demux": case "decoder": plexer(p, n, add); break;
      case "half-adder": add(K.Xor, [n[0], n[1]], n[2]); add(K.And, [n[0], n[1]], n[3]); break;
      case "full-adder": {
        const half = add(K.Xor, [n[0], n[1]]);
        add(K.Xor, [half, n[2]], n[3]);
        add(K.Or, [add(K.And, [n[0], n[1]]), add(K.And, [half, n[2]])], n[4]);
        break;
      }
      // S, R, Q, not Q: two NORs, each holding the other
      case "sr-latch": add(K.Nor, [n[1], n[3]], n[2]); add(K.Nor, [n[0], n[2]], n[3]); break;
      case "d-flipflop": flipFlop(n[0], n[1], n[2], n[3]); break;
      case "t-flipflop": flipFlop(add(K.Xor, [n[0], n[2]]), n[1], n[2], n[3]); break;
      case "jk-flipflop": {
        const set = add(K.And, [n[0], n[4]]);
        const keep = add(K.And, [add(K.Not, [n[2]]), n[3]]);
        flipFlop(add(K.Or, [set, keep]), n[1], n[3], n[4]);
        break;
      }
      // the displays only look
    }
  }

  function flipFlop(data: number, clock: number, q: number, notQ: number) {
    add(K.DFlipFlop, [data, clock], q);
    add(K.Not, [q], notQ);
  }

  const words = [nets, ...new Array<number>(nets).fill(1), count, ...parts];
  const offset = 2 + nets;
  for (const i of inputs.values()) i.at += offset;
  return { words, nets, pins, wires, inputs, clocks };
}

function plexer(p: Part, n: number[], add: (kind: K, from: number[], to?: number) => number) {
  const lines = selectOf(p);
  const many = 2 ** lines;
  // pins: mux many, lines, out; demux in, lines, many; decoder lines, many
  const select = n.slice(p.kind === "mux" ? many : p.kind === "demux" ? 1 : 0).slice(0, lines);
  const inverted = select.map((s) => add(K.Not, [s]));
  const picked = (i: number) => select.map((s, bit) => ((i >> bit) & 1 ? s : inverted[bit]));
  if (p.kind === "mux") {
    add(K.Or, Array.from({ length: many }, (_, i) => add(K.And, [n[i], ...picked(i)])), n[n.length - 1]);
    return;
  }
  for (let i = 0; i < many; i++) {
    const from = p.kind === "demux" ? [n[0], ...picked(i)] : picked(i);
    add(from.length > 1 ? K.And : K.Buffer, from, n[n.length - many + i]);
  }
}

/** The words to load, with every input starting as `value` says. */
export function withInputs(c: Compiled, value: (part: string) => number): number[] {
  const words = [...c.words];
  for (const [id, { at }] of c.inputs) words[at] = value(id);
  return words;
}

/** Whether two sheets are the same to the engine. */
export const sameCircuit = (a: Compiled, b: Compiled) =>
  a.words.length === b.words.length && a.words.every((w, i) => w === b.words[i]) &&
  a.inputs.size === b.inputs.size && [...a.inputs].every(([id, i]) => b.inputs.get(id)?.part === i.part);
