// The drawing of each part for the library, in a 44 by 28 box. Pure.

const wires = (d: string) => `<path class="lead" d="${d}"/>`;
const body = (d: string) => `<path class="body" d="${d}"/>`;
const bubble = (x: number, y = 14) => `<circle class="body" cx="${x}" cy="${y}" r="2.2"/>`;
const text = (x: number, y: number, s: string, size = 8) => `<text x="${x}" y="${y}" font-size="${size}">${s}</text>`;

const IN2 = "M5 9h9M5 19h9";
const AND = body("M13 4.5h8a9.5 9.5 0 010 19h-8z");
const OR = body("M11 4.5q5.5 9.5 0 19q13.5 0 20-9.5q-6.5-9.5-20-9.5z");
const XOR = OR + `<path class="line" d="M7.5 4.500q5.5 9.5 0 19"/>`;
const BUFFER = body("M14 5l16 9-16 9z");
const box = (label: string, size = 8) => body("M12 3.500h20v21H12z") + text(22, 14 + size * 0.36, label, size);
const flipFlop = (left: string) => wires("M5 9h7M5 19h7M32 9h7") + body("M12 3.500h20v21H12z") + text(17, 12, left, 7.5) + text(27.5, 12, "Q", 7.5) + `<path class="line" d="M12 16.500l4 2.5-4 2.5"/>`;

const SYMBOLS: Record<string, string> = {
  "pin-in": wires("M28 14h11") + body("M12 6h16v16H12z") + text(20, 17.2, "1", 9),
  "pin-out": wires("M5 14h11") + `<circle class="body" cx="24" cy="14" r="8.5"/>` + text(24, 17.2, "1", 9),
  constant: wires("M28 14h11") + text(20, 18.5, "1", 13),
  clock: wires("M31 14h8") + body("M11 4.500h20v19H11z") + `<path class="line" d="M14.5 17.500h3v-7h7v7h3"/>`,
  splitter: wires("M5 14h12M22 6h17M22 14h17M22 22h17") + `<path class="heavy" d="M17 14h5M22 5v18"/>`,
  tunnel: wires("M5 14h9") + body("M14 14l6-7h17v14H20z") + text(28, 17, "A"),

  and: wires(IN2 + "M30.5 14h8.5") + AND,
  or: wires(IN2 + "M31 14h8") + OR,
  not: wires("M5 14h9M34.5 14h4.5") + BUFFER + bubble(32.2),
  nand: wires(IN2 + "M35 14h4") + AND + bubble(32.8),
  nor: wires(IN2 + "M35.5 14h3.5") + OR + bubble(33.2),
  xor: wires("M4 9h6M4 19h6M31 14h8") + XOR,
  xnor: wires("M4 9h6M4 19h6M35.5 14h3.5") + XOR + bubble(33.2),
  buffer: wires("M5 14h9M30 14h9") + BUFFER,
  tristate: wires("M5 14h9M30 14h9M21 2v7") + BUFFER,

  mux: wires("M5 9h9M5 19h9M30 14h9") + body("M14 3l16 6v10l-16 6z"),
  demux: wires("M5 14h9M30 9h9M30 19h9") + body("M14 9l16-6v22l-16-6z"),
  decoder: wires("M5 14h7M32 7h7M32 14h7M32 21h7") + box("DEC"),
  encoder: wires("M5 7h7M5 14h7M5 21h7M32 14h7") + box("PRI"),

  "half-adder": wires("M5 9h7M5 19h7M32 9h7M32 19h7") + box("HA"),
  "full-adder": wires("M5 7h7M5 14h7M5 21h7M32 9h7M32 19h7") + box("FA"),
  adder: wires("M5 9h7M5 19h7M32 14h7") + box("+", 14),
  comparator: wires("M5 9h7M5 19h7M32 7h7M32 14h7M32 21h7") + box("&lt;=&gt;", 7),
  multiplier: wires("M5 9h7M5 19h7M32 14h7") + box("×", 14),

  "sr-latch": wires("M5 9h7M5 19h7M32 9h7") + body("M12 3.500h20v21H12z") + text(17, 12, "S", 7.5) + text(17, 22, "R", 7.5) + text(27.5, 12, "Q", 7.5),
  "d-flipflop": flipFlop("D"),
  "jk-flipflop": flipFlop("JK").replace('x="17"', 'x="18.5"'),
  "t-flipflop": flipFlop("T"),
  register: wires("M5 14h7M32 14h7") + box("REG"),
  counter: wires("M5 14h7M32 14h7") + box("CTR"),
  ram: wires("M5 9h7M5 19h7M32 14h7") + box("RAM"),
  rom: wires("M5 14h7M32 14h7") + box("ROM"),

  button: wires("M31 18h8") + body("M11 13h20v10H11z") + body("M16 13V7.500h10V13z"),
  switch: wires("M5 18h8M31 18h8") + `<path class="heavy" d="M14 18l15-9"/>` + `<circle class="body" cx="13.5" cy="18" r="2.2"/><circle class="body" cx="30.5" cy="18" r="2.2"/>`,
  led: wires("M5 14h9") + `<circle class="lit" cx="22" cy="14" r="8"/>`,
  "seven-segment": body("M13 2.500h18v23H13z") + `<path class="lit-line" d="M18.5 6.500h7v7h-7v7h7"/>`,
  "hex-display": body("M13 2.500h18v23H13z") + `<path class="lit-line" d="M18.5 21v-14.500h7V21M18.5 14h7"/>`,
};

export const symbol = (id: string) => `<svg class="symbol" width="44" height="28" viewBox="0 0 44 28" aria-hidden="true">${SYMBOLS[id] ?? ""}</svg>`;
