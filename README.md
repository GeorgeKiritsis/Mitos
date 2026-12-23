# Mitos

A digital logic simulator that remembers. Build a circuit, run it, then drag back to any moment and ask **why** a wire has its value: Mitos follows the thread back, gate by gate, to the inputs that decided it, and skips the ones that didn't.

The name is the *mítos* (μίτος), the thread Ariadne gave Theseus to find his way back out of the labyrinth.

<img src="docs/welcome.png" alt="The Mitos welcome screen: a small circuit where a gold thread traces the output back through an OR and an AND gate to inputs A and B, passing over input C" width="100%">

## Why another simulator

Logisim-evolution, Digital and CircuitVerse show you what a circuit is doing *now*. When an output is wrong you probe wires one at a time and work backwards in your head. Mitos does that walk for you:

- **Every change is recorded.** Scrub the timeline back and forth and the whole circuit shows its values at that moment. Waveforms come from the same record.
- **Ask why.** ⌥-click a wire. You get the shortest chain of causes, e.g. `OUT = 1 ← OR (input from AND is 1) ← AND (A = 1, B = 1) ← A rose at t = 40`. Inputs that didn't matter are left out: an AND that is 0 because B is 0 doesn't send you chasing A.

It should stay light (a single small app, no Java) and run on macOS, Windows and Linux, for a first course in digital logic as well as for building a CPU.

## Status

Early. Version 0.1 is the app's frame: projects, the sheet, the parts library, menus, the command palette and themes. Next:

1. ~~The app's frame~~
2. The engine: an event-driven simulator in Rust with four-valued logic (0, 1, X, Z), recording every change
3. The editor: placing parts, drawing wires, live simulation, saving
4. Time travel: the timeline, scrubbing, waveforms
5. Why: the cause chain, highlighted on the sheet and listed step by step
6. Depth: subcircuits, flip-flops, RAM and ROM, buses, importing Logisim `.circ` files
7. Extras: truth tables, Verilog export, CircuiTikZ export for LaTeX

## Building

Needs Node 20+, Rust stable and the [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
npm install
npm run tauri dev            # the app, reloading as you edit
npm run tauri build          # an installer for this system (-- --bundles app for just Mitos.app)
cargo test --workspace       # engine and backend tests
```

`npm run dev` alone serves the page in a browser, without file access, which is enough for working on the look.

## How it is put together

- `crates/core`: the simulation engine. Plain Rust with no dependencies, so it can be built for WebAssembly and run in the page, and tested natively.
- `src-tauri`: the desktop app's backend. It only reads and writes files inside the open project folder.
- `src`: the interface, in TypeScript with no framework, built with Vite. `main.ts` registers the commands and wires everything up. `core.ts` holds shared state. Each feature is one module: `canvas.ts` the sheet, `sidebar.ts` the panels, `timeline.ts` the bottom panel, `project.ts` files and projects, `circuit.ts` the file format, `themes.ts` and `appearance.ts` the look.

A project is a folder. Each circuit is a `.mitos` file: JSON with sorted keys and stable ids, so changes read as small diffs in git.

The interface follows [Scribe](https://github.com/GeorgeKiritsis/Scribe): the same themes, menus, command palette and layout.

## Releases

Run `node scripts/version.mjs X.Y.Z`, add a `## X.Y.Z` section to `CHANGELOG.md`, commit, and push the tag `vX.Y.Z`. `.github/workflows/release.yml` then builds macOS (universal), Windows and Linux and drafts a release.

## License

MIT
