// The simulation engine, crates/wasm, as the page calls it. `npm run engine` builds the file.
import url from "./engine.wasm?url";

interface Exports {
  memory: WebAssembly.Memory;
  buffer(len: number): number;
  load(): number;
  set_input(part: number, width: number, setting: number): void;
  step(): number;
  run(time: number, moments: number): number;
  now(): number;
  rest(): number;
  values(): number;
}

/** What a one-bit wire shows. The numbers are the engine's two bit planes, side by side. */
export const enum Level { Low = 0, High = 1, Unknown = 2, Floating = 3 }

export class Engine {
  private nets = 0;
  private constructor(private x: Exports) {}

  static async start(bytes?: BufferSource): Promise<Engine> {
    const source = bytes ?? (await (await fetch(url)).arrayBuffer());
    const { instance } = await WebAssembly.instantiate(source, {});
    return new Engine(instance.exports as unknown as Exports);
  }

  /** Replaces the circuit (compile.ts makes the words). Time starts at 0. */
  load(words: number[]) {
    const at = this.x.buffer(words.length);
    new Uint32Array(this.x.memory.buffer, at, words.length).set(words);
    const wrong = this.x.load();
    if (wrong) throw new Error(`The engine refused part ${wrong - 1}.`);
    this.nets = words[0];
  }

  setInput(part: number, value: number) { this.x.set_input(part, 1, value); }

  get now() { return this.x.now(); }

  /** To the next change; false if none is due. */
  step() { return this.x.step() !== 0; }

  /** Runs up to `time`, or until `ms` have gone by; gives the time reached. */
  run(time: number, ms: number): number {
    const end = performance.now() + ms;
    let now = this.x.now();
    while (now < time && performance.now() < end) now = this.x.run(time, 50);
    return now;
  }

  /** Lets everything come to rest with the clocks stopped. False if it never will. */
  rest(): boolean { return this.x.rest() !== 0; }

  /** Every net's value now, one Level each. */
  levels(): Uint8Array {
    const planes = new Uint32Array(this.x.memory.buffer, this.x.values(), this.nets * 2);
    const levels = new Uint8Array(this.nets);
    for (let i = 0; i < this.nets; i++) levels[i] = (planes[2 * i] & 1) | ((planes[2 * i + 1] & 1) << 1);
    return levels;
  }
}
