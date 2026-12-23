// The parts a circuit is built from, as data: what the library lists, grouped. Each kind gets
// its engine model in phase 2 and its drawing in phase 3. Pure.

export type PartGroup = "Wiring" | "Gates" | "Plexers" | "Arithmetic" | "Memory" | "Input and output";

export interface PartKind {
  id: string;
  name: string;
  group: PartGroup;
  /** What it does, in a line: the library's tooltip. */
  about: string;
  /** Advanced parts are listed only with View > Show Advanced Parts, so a first circuit starts
   *  from a short list. */
  advanced?: boolean;
}

const p = (group: PartGroup, id: string, name: string, about: string, advanced = false): PartKind => ({ id, name, group, about, advanced });

export const PARTS: PartKind[] = [
  p("Wiring", "pin-in", "Input pin", "A value you set by clicking it, or a subcircuit's input."),
  p("Wiring", "pin-out", "Output pin", "Shows the value on its wire, or a subcircuit's output."),
  p("Wiring", "constant", "Constant", "Always drives the same value."),
  p("Wiring", "clock", "Clock", "Toggles between 0 and 1 at a steady rate."),
  p("Wiring", "splitter", "Splitter", "Splits a bus into narrower wires, or joins wires into a bus.", true),
  p("Wiring", "tunnel", "Tunnel", "Connects every tunnel with the same label, without a wire.", true),

  p("Gates", "and", "AND", "1 when every input is 1."),
  p("Gates", "or", "OR", "1 when any input is 1."),
  p("Gates", "not", "NOT", "The opposite of its input."),
  p("Gates", "nand", "NAND", "0 when every input is 1."),
  p("Gates", "nor", "NOR", "0 when any input is 1."),
  p("Gates", "xor", "XOR", "1 when an odd number of inputs are 1."),
  p("Gates", "xnor", "XNOR", "1 when an even number of inputs are 1."),
  p("Gates", "buffer", "Buffer", "Passes its input on, one gate delay later.", true),
  p("Gates", "tristate", "Tri-state buffer", "Passes its input on while enabled, floats (Z) otherwise.", true),

  p("Plexers", "mux", "Multiplexer", "Passes on the input that the select lines pick."),
  p("Plexers", "demux", "Demultiplexer", "Sends its input to the output that the select lines pick.", true),
  p("Plexers", "decoder", "Decoder", "Sets the one output that the select lines pick."),
  p("Plexers", "encoder", "Priority encoder", "The number of the highest input that is 1.", true),

  p("Arithmetic", "half-adder", "Half adder", "Adds two bits: sum and carry."),
  p("Arithmetic", "full-adder", "Full adder", "Adds two bits and a carry in."),
  p("Arithmetic", "adder", "Adder", "Adds two numbers of any width, with carry in and out.", true),
  p("Arithmetic", "comparator", "Comparator", "Whether one number is less than, equal to or greater than another.", true),
  p("Arithmetic", "multiplier", "Multiplier", "Multiplies two numbers.", true),

  p("Memory", "sr-latch", "SR latch", "Set to 1, reset to 0, or keep its value."),
  p("Memory", "d-flipflop", "D flip-flop", "Takes its input's value on each rising clock edge."),
  p("Memory", "jk-flipflop", "JK flip-flop", "Set, reset, keep or toggle on each clock edge."),
  p("Memory", "t-flipflop", "T flip-flop", "Toggles on each clock edge while T is 1.", true),
  p("Memory", "register", "Register", "Holds a number, loaded on a clock edge.", true),
  p("Memory", "counter", "Counter", "Counts up on each clock edge.", true),
  p("Memory", "ram", "RAM", "Memory you can read and write by address.", true),
  p("Memory", "rom", "ROM", "Memory you fill beforehand and read by address.", true),

  p("Input and output", "button", "Button", "1 while you hold it down."),
  p("Input and output", "switch", "Switch", "Stays 0 or 1 until you flip it."),
  p("Input and output", "led", "LED", "Lights up while its input is 1."),
  p("Input and output", "seven-segment", "7-segment display", "Shows a digit from its seven inputs."),
  p("Input and output", "hex-display", "Hex display", "Shows a 4-bit number as a hex digit.", true),
];

export const GROUPS: PartGroup[] = ["Wiring", "Gates", "Plexers", "Arithmetic", "Memory", "Input and output"];
