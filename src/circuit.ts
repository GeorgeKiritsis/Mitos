// The circuit file, `.mitos`: JSON with its keys sorted and every part and wire under a stable id,
// so a change to a circuit reads as a small diff in git. Pure.
//
// Phase 1 reads and writes the outline only (the sheets); parts and wires get their full shape
// with the editor in phase 3.

export const FORMAT = "mitos/1";
export const EXT = ".mitos";

export interface Sheet {
  parts: unknown[];
  wires: unknown[];
}

export interface CircuitFile {
  format: typeof FORMAT;
  /** The circuit's sheets by name; "main" is the top level, the others are its subcircuits. */
  circuits: Record<string, Sheet>;
}

export const emptyCircuit = (): CircuitFile => ({ format: FORMAT, circuits: { main: { parts: [], wires: [] } } });

/** Keys sorted at every level, two-space indent, a newline at the end. */
export function serialize(file: CircuitFile): string {
  const sorted = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(sorted)
    : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])]))
    : v;
  return JSON.stringify(sorted(file), null, 2) + "\n";
}

/** Reads a circuit file, or says in words why it isn't one. */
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
  if (!o.circuits || typeof o.circuits !== "object" || !Object.keys(o.circuits).length) return { error: "The file has no circuits in it." };
  const circuits: Record<string, Sheet> = {};
  for (const [name, sheet] of Object.entries(o.circuits)) {
    const s = sheet as Partial<Sheet> | null;
    circuits[name] = { parts: Array.isArray(s?.parts) ? s.parts : [], wires: Array.isArray(s?.wires) ? s.wires : [] };
  }
  return { file: { format: FORMAT, circuits } };
}

/** A file name the user typed, made into a circuit path: the extension added, slashes kept. */
export function circuitPath(name: string): string {
  const clean = name.trim().replace(/\\/g, "/").replace(/^\/+/, "");
  return clean.toLowerCase().endsWith(EXT) ? clean : clean + EXT;
}

/** Why a typed circuit name can't be used, or null when it can. */
export function invalidName(name: string, existing: string[]): string | null {
  const path = circuitPath(name);
  if (path.split("/").some((part) => part === ".." || part === "." || part === "" || part.startsWith("."))) return "That name isn't allowed: no empty parts, dots or ..";
  if (/[<>:"|?*\u0000-\u001f]/.test(path)) return "A file name can't hold < > : \" | ? or *.";
  if (existing.some((e) => e.toLowerCase() === path.toLowerCase())) return `${path} already exists.`;
  return null;
}
