// The simulation of the open circuit. It is always there: switch something while it is paused
// and the values follow at once. Running is for the clocks.
import { compile, isInput, sameCircuit, withInputs, type Compiled } from "./compile";
import type { Sheet } from "./circuit";
import { setStatus, store, stored } from "./core";
import { Engine } from "./engine";

/** Gate delays per second. At the first, a new clock ticks once a second. */
export const SPEEDS = [100, 1000, 10_000, 100_000, 1_000_000];
const SPEED_KEY = "mitos.speed";
/** Of each frame, at most this many ms go to simulating. */
const BUDGET = 8;

let engine: Engine | null = null;
let sheet: Sheet = { parts: [], wires: [] };
export let compiled: Compiled = compile(sheet);
/** Each net's Level; empty until the engine is there. */
export let levels: Uint8Array = new Uint8Array(0);
export let running = false;
export let time = 0;
export let speed = stored(SPEED_KEY, SPEEDS[0]);
if (!SPEEDS.includes(speed)) speed = SPEEDS[0];

/** What each input is set to, by part. Not part of the file: that holds what they start at. */
const values = new Map<string, number>();
/** Run when values, time or running change. */
export const simListeners: (() => void)[] = [];

const RESTLESS = "Some signals never come to rest: a loop in this circuit keeps changing them.";
let restless = false;

function settled(ok: boolean) {
  if (ok === !restless) return;
  restless = !ok;
  setStatus(restless ? RESTLESS : "");
}

function publish() {
  if (engine) {
    levels = engine.levels();
    time = engine.now;
  }
  for (const fn of simListeners) fn();
}

const startOf = (id: string) => sheet.parts.find((p) => p.id === id)?.value ?? 0;
export const inputValue = (id: string) => values.get(id) ?? startOf(id);

/** Starts over with the circuit as it is; inputs keep what they are set to. */
function load() {
  if (!engine) return;
  engine.load(withInputs(compiled, inputValue));
  settled(engine.rest());
  publish();
}

/** Takes an edited sheet. A change that means nothing to the simulation leaves it running on. */
export function simulate(next: Sheet) {
  const before = compiled;
  sheet = next;
  compiled = compile(next);
  for (const id of values.keys()) if (!compiled.inputs.has(id)) values.delete(id);
  if (!sameCircuit(before, compiled) || !levels.length) load();
}

/** For another circuit: forgets what was set and stops. */
export function simulateNew(next: Sheet) {
  pause();
  values.clear();
  simulate(next);
  load();
}

export function setInput(id: string, value: number) {
  const input = compiled.inputs.get(id);
  if (!input || !engine) return;
  values.set(id, value);
  engine.setInput(input.part, value);
  if (!running) settled(engine.rest());
  publish();
}

export const toggleInput = (id: string) => setInput(id, inputValue(id) ^ 1);
export { isInput };

// ---------- running ----------
let last = 0;

function frame(at: number) {
  if (!running || !engine) return;
  const from = engine.now;
  // after the page was held up, no more than a tenth of a second to catch up on
  carry += (Math.max(0, Math.min(at - last, 100)) / 1000) * speed;
  const whole = Math.floor(carry);
  carry -= whole;
  last = at;
  engine.run(from + whole, BUDGET);
  publish();
  requestAnimationFrame(frame);
}
/** The part of a gate delay that is still to run. */
let carry = 0;

export function run() {
  if (running || !engine) return;
  running = true;
  settled(true);
  last = performance.now();
  requestAnimationFrame(frame);
  publish();
}

export function pause() {
  if (!running) return;
  running = false;
  publish();
}

/** On to the next change, one moment at a time. */
export function step() {
  if (!engine) return;
  pause();
  if (!engine.step()) setStatus("Nothing is due to change. Switch an input, or add a clock.");
  publish();
}

/** Lets a clock toggle and everything after it come to rest. */
export function tick() {
  if (!engine) return;
  pause();
  engine.rest();
  engine.step();
  settled(engine.rest());
  publish();
}

export function reset() {
  pause();
  values.clear();
  load();
}

export function setSpeed(value: number) {
  speed = value;
  store(SPEED_KEY, value);
  publish();
}

Engine.start().then((e) => { engine = e; load(); }).catch((e) => {
  console.error(e);
  setStatus("The simulation engine didn't load. Reinstalling Mitos should fix it.", "err");
});
