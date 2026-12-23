// The parts a circuit is built from, as data: what the library lists and what can be set on
// each. Their looks are in shapes.ts, what they do in compile.ts. Pure.

export type PartGroup = "Inputs and outputs" | "Gates" | "Plexers" | "Arithmetic" | "Memory";
export const GROUPS: PartGroup[] = ["Inputs and outputs", "Gates", "Plexers", "Arithmetic", "Memory"];

/** What the Properties panel offers, beside a label and the rotation that every part has. */
export type Setting = "inputs" | "select" | "value" | "start" | "period";

export interface PartKind {
  id: string;
  name: string;
  group: PartGroup;
  /** What it does, in a line: the library's tooltip. */
  about: string;
  /** Listed only with View > Show Advanced Parts, so a first circuit starts from a short list. */
  advanced?: boolean;
  settings: Setting[];
}

const p = (group: PartGroup, id: string, name: string, about: string, settings: Setting[] = [], advanced = false): PartKind => ({ id, name, group, about, settings, advanced });

export const PARTS: PartKind[] = [
  p("Inputs and outputs", "pin-in", "Input", "A value you set by clicking it.", ["start"]),
  p("Inputs and outputs", "pin-out", "Output", "Shows the value on its wire."),
  p("Inputs and outputs", "switch", "Switch", "Stays 0 or 1 until you flip it.", ["start"]),
  p("Inputs and outputs", "button", "Button", "1 while you hold it down."),
  p("Inputs and outputs", "clock", "Clock", "Toggles between 0 and 1 at a steady rate while the simulation runs.", ["period"]),
  p("Inputs and outputs", "constant", "Constant", "Always drives the same value.", ["value"]),
  p("Inputs and outputs", "led", "LED", "Lights up while its input is 1."),
  p("Inputs and outputs", "seven-segment", "7-segment", "Shows a digit from its seven inputs, a at the top to g."),
  p("Inputs and outputs", "hex-display", "Hex display", "Shows a 4-bit number as a hex digit. The lowest bit is at the top.", [], true),

  p("Gates", "and", "AND", "1 when every input is 1.", ["inputs"]),
  p("Gates", "or", "OR", "1 when any input is 1.", ["inputs"]),
  p("Gates", "not", "NOT", "The opposite of its input."),
  p("Gates", "nand", "NAND", "0 when every input is 1.", ["inputs"]),
  p("Gates", "nor", "NOR", "0 when any input is 1.", ["inputs"]),
  p("Gates", "xor", "XOR", "1 when an odd number of inputs are 1.", ["inputs"]),
  p("Gates", "xnor", "XNOR", "1 when an even number of inputs are 1.", ["inputs"]),
  p("Gates", "buffer", "Buffer", "Passes its input on, one gate delay later.", [], true),
  p("Gates", "tristate", "Tri-state", "Passes its input on while enabled, floats (Z) otherwise.", [], true),

  p("Plexers", "mux", "Multiplexer", "Passes on the input that the select lines pick.", ["select"]),
  p("Plexers", "decoder", "Decoder", "Sets the one output that its inputs pick.", ["select"]),
  p("Plexers", "demux", "Demultiplexer", "Sends its input to the output that the select lines pick.", ["select"], true),

  p("Arithmetic", "half-adder", "Half adder", "Adds two bits: sum and carry."),
  p("Arithmetic", "full-adder", "Full adder", "Adds two bits and a carry in."),

  p("Memory", "sr-latch", "SR latch", "S sets it to 1, R resets it to 0. Unknown until one of them does."),
  p("Memory", "d-flipflop", "D flip-flop", "Takes D's value on each rising clock edge."),
  p("Memory", "jk-flipflop", "JK flip-flop", "On each rising clock edge: J sets, K resets, both toggle."),
  p("Memory", "t-flipflop", "T flip-flop", "Toggles on each rising clock edge while T is 1.", [], true),
];

export const KINDS = new Map(PARTS.map((k) => [k.id, k]));

export const DEFAULT_PERIOD = 50;
