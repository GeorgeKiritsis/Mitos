#!/usr/bin/env node
// Builds the engine for the page: crates/wasm to src/engine.wasm. Needs the WebAssembly target
// once: rustup target add wasm32-unknown-unknown
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const TARGET = "wasm32-unknown-unknown";
try {
  execFileSync("cargo", ["build", "--quiet", "--release", "--package", "mitos-wasm", "--target", TARGET], { stdio: "inherit" });
} catch {
  console.error(`\nThe engine didn't build. If the target is missing: rustup target add ${TARGET}`);
  process.exit(1);
}
const built = fs.readFileSync(`target/${TARGET}/release/mitos_wasm.wasm`);
// written only when it changed, so a running dev server reloads only for a new engine
if (!fs.existsSync("src/engine.wasm") || !built.equals(fs.readFileSync("src/engine.wasm"))) fs.writeFileSync("src/engine.wasm", built);
console.log(`engine.wasm: ${Math.round(built.length / 1024)} KB`);
