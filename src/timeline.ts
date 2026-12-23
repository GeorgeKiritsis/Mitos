// The timeline along the bottom of the sheet: transport controls, the time readout and the
// waveforms of probed signals. The engine records every change from phase 2 and the scrubber
// moves through that record in phase 4; until then the panel says what it will hold.
import { $, svg } from "./core";

export const ICONS = {
  toStart: svg('<path d="M4 3.5v9M12.5 3.75v8.5a.4.4 0 01-.62.33L6.25 8.4a.5.5 0 010-.8l5.63-4.18a.4.4 0 01.62.33z"/>', 14),
  stepBack: svg('<path d="M10.5 3.5L6 8l4.5 4.5"/>', 14),
  play: '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4.5 2.8v10.4a.6.6 0 00.9.5l8.4-5.2a.6.6 0 000-1L5.4 2.3a.6.6 0 00-.9.5z"/></svg>',
  step: svg('<path d="M5.5 3.5L10 8l-4.5 4.5"/>', 14),
};

/** Simulation time, in gate delays. */
export let time = 0;

export function renderTime() {
  $("tl-time").textContent = `t = ${time}`;
  $("sb-time").textContent = `t = ${time}`;
}

$("tl-start").innerHTML = ICONS.toStart;
$("tl-back").innerHTML = ICONS.stepBack;
$("tl-play").innerHTML = ICONS.play;
$("tl-step").innerHTML = ICONS.step;
renderTime();
