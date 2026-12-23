// The timeline across the bottom of the window: run, pause, step and reset, the time, and later
// the waveforms of probed signals. The engine records every change; the scrubber moves through
// that record from phase 4.
import { $, svg } from "./core";
import { reset, run, running, pause, setSpeed, simListeners, speed, SPEEDS, step, time } from "./simulate";

const ICONS = {
  toStart: svg('<path d="M4 3.5v9M12.5 3.75v8.5a.4.4 0 01-.62.33L6.25 8.4a.5.5 0 010-.8l5.63-4.18a.4.4 0 01.62.33z"/>', 14),
  stepBack: svg('<path d="M10.5 3.5L6 8l4.5 4.5"/>', 14),
  play: '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4.5 2.8v10.4a.6.6 0 00.9.5l8.4-5.2a.6.6 0 000-1L5.4 2.3a.6.6 0 00-.9.5z"/></svg>',
  pause: '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2.5h2.8v11H4zM9.2 2.5H12v11H9.2z"/></svg>',
  step: svg('<path d="M5.5 3.5L10 8l-4.5 4.5"/>', 14),
};

export const toggleRun = () => (running ? pause() : run());

let wasRunning: boolean | null = null;

function render() {
  $("tl-time").textContent = `t = ${time.toLocaleString("en-US").replace(/,/g, " ")}`;
  if (running === wasRunning) return;
  wasRunning = running;
  const name = running ? "Pause" : "Run";
  $("tl-play").innerHTML = running ? ICONS.pause : ICONS.play;
  $("tl-play").title = name;
  $("tl-play").setAttribute("aria-label", name);
  $("btn-run").textContent = name;
}

const speeds = $<HTMLSelectElement>("tl-speed");
for (const s of SPEEDS) speeds.add(new Option(`${s >= 1e6 ? `${s / 1e6}M` : s >= 1000 ? `${s / 1000}k` : s} delays/s`, String(s), false, s === speed));
speeds.onchange = () => { setSpeed(Number(speeds.value)); speeds.blur(); };

$("tl-start").innerHTML = ICONS.toStart;
$("tl-back").innerHTML = ICONS.stepBack;
$("tl-step").innerHTML = ICONS.step;
$("tl-start").onclick = reset;
$("tl-play").onclick = toggleRun;
$("tl-step").onclick = step;
$("btn-run").onclick = toggleRun;
simListeners.push(render);
render();
