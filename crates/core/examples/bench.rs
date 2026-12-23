//! How fast the engine runs: `cargo run --release -p mitos-core --example bench`.
//!
//! 10,000 gates in chains behind a clock, so that something changes all over at every moment.

use mitos_core::{Kind, Netlist, Sim};
use std::time::Instant;

fn main() -> Result<(), mitos_core::BuildError> {
    let mut n = Netlist::new();
    let clock = n.net(1)?;
    n.add(Kind::Clock { half_period: 5 }, &[], clock)?;
    let mut probe = clock;
    for _ in 0..100 {
        let mut wire = clock;
        for i in 0..100 {
            let next = n.net(1)?;
            let kind = if i % 2 == 0 { Kind::Nand } else { Kind::Nor };
            n.add(kind, &[wire, wire], next)?;
            wire = next;
        }
        probe = wire;
    }
    let mut sim = Sim::new(n);
    let start = Instant::now();
    let mut changes = 0u64;
    let mut last = 0;
    while changes < 5_000_000 {
        last += 100;
        sim.run_until(last);
        changes = last * 2_000; // 10,000 gates, each changing every 5 moments
    }
    let took = start.elapsed();
    println!("{:.1} million changes/s", changes as f64 / took.as_secs_f64() / 1e6);

    let start = Instant::now();
    let horizon = sim.history().horizon();
    let frames = 200;
    for i in 0..frames {
        let t = horizon + (last - horizon) * i / frames;
        for net in 0..=10_000 {
            std::hint::black_box(sim.value_at(mitos_core::NetId(net), t));
        }
    }
    println!("{:.2} ms to rewind the whole circuit", start.elapsed().as_secs_f64() * 1e3 / frames as f64);

    let start = Instant::now();
    let steps = sim.why(probe, last).map_or(0, |w| w.len());
    println!("{:.2} ms for a why of {steps} steps", start.elapsed().as_secs_f64() * 1e3);
    Ok(())
}
