// Draws a circuit on the sheet. World units are tenths of a grid step, the unit of shapes.ts.
import { appearanceListeners } from "./appearance";
import type { Part, Point, Sheet, Wire } from "./circuit";
import { Level } from "./engine";
import { boxOf, DIGITS, pinsOf, SEGMENTS, shapeOf, turn } from "./shapes";
import { dots } from "./wiring";

export interface Scene {
  sheet: Sheet;
  /** A net's level for each pin of a part, and for a wire. */
  pinLevel(part: Part, pin: number): Level;
  wireLevel(wire: Wire): Level;
  inputValue(part: Part): number;
  selected: Set<string>;
  /** The point a wire would start or end at. */
  target: Point | null;
  /** Parts that aren't placed yet, and the wire being drawn. */
  ghosts: Part[];
  draft: Point[] | null;
  marquee: [number, number, number, number] | null;
}

const NAMES = ["sig-0", "sig-1", "sig-x", "sig-z", "wire", "part", "part-fill", "fg", "muted", "accent", "accent-dim", "bg", "raised"] as const;
let color = {} as Record<(typeof NAMES)[number], string>;
let sansFont = "sans-serif", monoFont = "monospace";

function readColors() {
  const style = getComputedStyle(document.documentElement);
  color = Object.fromEntries(NAMES.map((n) => [n, style.getPropertyValue(`--${n}`).trim()])) as typeof color;
  sansFont = style.getPropertyValue("--font");
  monoFont = style.getPropertyValue("--mono");
}
appearanceListeners.push(readColors);
readColors();

const levelColor = (l: Level) => color[(["sig-0", "sig-1", "sig-x", "sig-z"] as const)[l]];
const levelText = (l: Level) => "01XZ"[l];

const paths = new Map<string, Path2D>();
const path = (d: string) => {
  let p = paths.get(d);
  if (!p) paths.set(d, (p = new Path2D(d)));
  return p;
};
const segments = SEGMENTS.map((d) => new Path2D(d));

type Ctx = CanvasRenderingContext2D;

function trace(ctx: Ctx, points: Point[]) {
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x * 10, y * 10) : ctx.moveTo(x * 10, y * 10)));
}

function text(ctx: Ctx, t: string, x: number, y: number, size: number, fill: string, mono = true) {
  ctx.font = `${mono ? 600 : 500} ${size}px ${mono ? monoFont : sansFont}`;
  ctx.fillStyle = fill;
  ctx.fillText(t, x, y + size * 0.36);
}

export function drawScene(ctx: Ctx, scene: Scene) {
  const { sheet, selected } = scene;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  // selection, under everything
  ctx.strokeStyle = color["accent-dim"];
  ctx.lineWidth = 8;
  ctx.beginPath();
  for (const w of sheet.wires) if (selected.has(w.id)) trace(ctx, w.points);
  ctx.stroke();

  for (const level of [Level.Low, Level.Floating, Level.Unknown, Level.High]) {
    ctx.beginPath();
    for (const w of sheet.wires) if (scene.wireLevel(w) === level) trace(ctx, w.points);
    wireStyle(ctx, level);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  const ends = new Set(sheet.wires.flatMap((w) => [w.points[0], w.points[w.points.length - 1]].map(String)));
  for (const p of sheet.parts) drawPart(ctx, p, scene, ends, selected.has(p.id));

  const at = new Map<string, Level>();
  for (const w of sheet.wires) for (const e of [w.points[0], w.points[w.points.length - 1]]) at.set(String(e), scene.wireLevel(w));
  for (const d of dots(sheet)) {
    ctx.fillStyle = levelColor(at.get(String(d)) ?? Level.Floating);
    disc(ctx, d[0] * 10, d[1] * 10, 3);
    ctx.fill();
  }

  if (scene.draft) {
    ctx.beginPath();
    trace(ctx, scene.draft);
    ctx.strokeStyle = color.accent;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.globalAlpha = 0.6;
  for (const g of scene.ghosts) drawPart(ctx, g, scene, ends, false);
  ctx.globalAlpha = 1;
  if (scene.target) {
    ctx.strokeStyle = color.accent;
    ctx.lineWidth = 1.5;
    disc(ctx, scene.target[0] * 10, scene.target[1] * 10, 4.5);
    ctx.stroke();
  }
  if (scene.marquee) {
    const [x0, y0, x1, y1] = scene.marquee;
    ctx.fillStyle = color["accent-dim"];
    ctx.strokeStyle = color.accent;
    ctx.lineWidth = 1;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
  }
}

function disc(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
}

/** A 1 is thicker and a floating wire dashed, so the colours aren't all there is to go by. */
function wireStyle(ctx: Ctx, level: Level) {
  ctx.strokeStyle = levelColor(level);
  ctx.lineWidth = level === Level.High ? 2.4 : 1.6;
  ctx.setLineDash(level === Level.Floating ? [3, 4] : []);
}

function drawPart(ctx: Ctx, p: Part, scene: Scene, ends: Set<string>, selected: boolean) {
  const shape = shapeOf(p);
  const pins = pinsOf(p);
  const [x, y] = [p.x * 10, p.y * 10];

  pins.forEach((pin, i) => {
    ctx.beginPath();
    ctx.moveTo(pin.at[0] * 10, pin.at[1] * 10);
    ctx.lineTo(x + pin.root[0], y + pin.root[1]);
    wireStyle(ctx, scene.pinLevel(p, i));
    ctx.stroke();
    if (ends.has(String(pin.at))) return;
    ctx.setLineDash([]);
    ctx.fillStyle = color.bg;
    ctx.lineWidth = 1.2;
    disc(ctx, pin.at[0] * 10, pin.at[1] * 10, 2);
    ctx.fill();
    ctx.stroke();
  });
  ctx.setLineDash([]);

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(((p.rot ?? 0) * Math.PI) / 2);
  ctx.fillStyle = color["part-fill"];
  ctx.strokeStyle = selected ? color.accent : color.part;
  ctx.lineWidth = selected ? 2.2 : 1.5;
  ctx.fill(path(shape.body));
  ctx.stroke(path(shape.body));
  if (shape.lines) ctx.stroke(path(shape.lines));
  ctx.restore();

  // letters stay upright however the part is turned
  for (const t of shape.texts) {
    const [tx, ty] = turn(t.at, p.rot);
    text(ctx, t.text, x + tx, y + ty, t.size, color.part);
  }
  ctx.save();
  ctx.translate(x, y);
  drawFace(ctx, p, scene);
  ctx.restore();
  if (p.label) drawLabel(ctx, p);
}

/** What a part shows of its value. */
function drawFace(ctx: Ctx, p: Part, scene: Scene) {
  const level = (i = 0) => scene.pinLevel(p, i);
  switch (p.kind) {
    case "pin-in": { const v = scene.inputValue(p); return text(ctx, String(v), 0, 0, 12, levelColor(v)); }
    case "constant": { const v = p.value ?? 1; return text(ctx, String(v), 0, 0, 12, levelColor(v)); }
    case "pin-out": return text(ctx, levelText(level()), 0, 0, 12, levelColor(level()));
    case "switch": {
      const on = scene.inputValue(p) === 1;
      ctx.strokeStyle = color.part;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(-3.5, -6.5, 7, 13);
      ctx.fillStyle = levelColor(on ? 1 : 0);
      return ctx.fillRect(-2, on ? -5 : 0.5, 4, 4.5);
    }
    case "button": {
      const on = scene.inputValue(p) === 1;
      ctx.fillStyle = on ? levelColor(1) : color.raised;
      ctx.strokeStyle = color.part;
      ctx.lineWidth = 1.2;
      disc(ctx, 0, 0, on ? 5 : 6);
      ctx.fill();
      return ctx.stroke();
    }
    case "led":
      if (level() === Level.Low) return;
      ctx.fillStyle = levelColor(level());
      disc(ctx, 0, 0, 7);
      return ctx.fill();
    case "seven-segment": return digit(ctx, SEGMENTS.map((_, i) => level(i)));
    case "hex-display": {
      const bits = [0, 1, 2, 3].map(level);
      const known = bits.every((b) => b < 2);
      const lit = known ? DIGITS[bits.reduce((v, b, i) => v + (b << i), 0)] : 0x40;
      return digit(ctx, SEGMENTS.map((_, i) => ((lit >> i) & 1 ? (known ? Level.High : Level.Unknown) : Level.Low)));
    }
  }
}

function digit(ctx: Ctx, on: Level[]) {
  ctx.lineWidth = 3.2;
  on.forEach((level, i) => {
    ctx.strokeStyle = levelColor(level);
    ctx.globalAlpha *= level === Level.Low ? 0.25 : 1;
    ctx.stroke(segments[i]);
    if (level === Level.Low) ctx.globalAlpha *= 4;
  });
}

/** The label goes where no pin is: behind a part with one pin, above any other. */
function drawLabel(ctx: Ctx, p: Part) {
  const [x0, y0, x1, y1] = boxOf(p);
  const pins = pinsOf(p);
  const [dx, dy] = pins.length === 1 ? pins[0].dir : [0, 1];
  const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
  ctx.textAlign = dx > 0 ? "right" : dx < 0 ? "left" : "center";
  const x = dx > 0 ? x0 - 5 : dx < 0 ? x1 + 5 : mx;
  const y = dy > 0 ? y0 - 9 : dy < 0 ? y1 + 9 : my;
  // over wires, on a patch of paper
  ctx.font = `500 11px ${sansFont}`;
  ctx.strokeStyle = color.bg;
  ctx.lineWidth = 4;
  ctx.strokeText(p.label!, x, y + 11 * 0.36);
  text(ctx, p.label!, x, y, 11, color.fg, false);
  ctx.textAlign = "center";
}

/** The box around everything on a sheet, or null for an empty one. */
export function bounds(sheet: Sheet): [number, number, number, number] | null {
  const boxes = [
    ...sheet.parts.map((p) => { const b = boxOf(p); const side = p.label ? 14 + p.label.length * 6 : 0; return [b[0] - side, b[1] - (side && 14), b[2] + side, b[3]]; }),
    ...sheet.parts.flatMap((p) => pinsOf(p).map((q) => [q.at[0] * 10, q.at[1] * 10, q.at[0] * 10, q.at[1] * 10])),
    ...sheet.wires.flatMap((w) => w.points.map(([x, y]) => [x * 10, y * 10, x * 10, y * 10])),
  ];
  if (!boxes.length) return null;
  return boxes.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]) as [number, number, number, number];
}
