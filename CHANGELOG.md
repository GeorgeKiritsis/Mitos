# Changelog

## 0.1.0 (unreleased)

Build a circuit, run it and save it. Rewinding and asking why come next.

- Welcome screen: recent projects in the middle of a labyrinth, where a thread always finds the way back from the pointer.
- A project is a folder of `.mitos` circuit files. Opening an empty folder starts it with `main.mitos`.
- Circuit sheet with a grid: scroll or drag with Space held to pan, pinch or ⌘-scroll to zoom.
- Editor: drag parts from the library, drag from pin to pin to wire them. Wires find their own way around parts and follow when parts move. Undo, copy and paste, turning, and properties for each part.
- Live simulation: click a switch and the circuit answers at once. Run, pause, tick the clock or step one change at a time, at 100 to a million gate delays a second.
- Edits save themselves, and never over a change that another program made to the file.
- `mitos path/to/project` opens a project from the command line.
- Parts library with search, every part shown by its symbol. Advanced parts stay hidden until View > Show Advanced Parts.
- Circuits panel, Go to Circuit (⌘P), New Circuit (⌘N).
- Timeline across the bottom of the window (⌘J), with the controls for running, ready for the recorded signals.
- Engine: gates, tri-state buffers, D flip-flops and clocks on wires of 1 to 64 bits. It records every change, rewinds to any of them, and answers why a wire has its value. It notices circuits that oscillate.
- Command palette (⇧⌘P), menus and shortcuts from one list of commands.
- Eleven themes, or follow the system's light or dark setting.
