//! The simulator: runs a netlist one moment at a time and records every change.

use crate::history::{Event, History};
use crate::netlist::{Kind, NetId, Netlist, PartId, Time};
use crate::value::Value;
use std::cmp::Reverse;
use std::collections::BinaryHeap;

/// How many changes are kept unless asked otherwise: about 50 MB when full.
pub const DEFAULT_HISTORY: usize = 1_000_000;

/// A part's output, due to change.
#[derive(PartialEq, Eq)]
struct Due {
    time: Time,
    /// Of two answers from one part at one moment, the later one stands.
    order: u64,
    part: PartId,
    value: Value,
}

impl Ord for Due {
    fn cmp(&self, other: &Due) -> std::cmp::Ordering {
        (self.time, self.order).cmp(&(other.time, other.order))
    }
}

impl PartialOrd for Due {
    fn partial_cmp(&self, other: &Due) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}

/// How `settle` ended.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Settle {
    /// Nothing more changes until an input or a clock does.
    Settled,
    /// A clock is about to toggle while values are still on their way.
    ClockTooFast,
    /// These nets keep changing and never come to rest.
    Oscillating(Vec<NetId>),
}

pub struct Sim {
    pub(crate) netlist: Netlist,
    now: Time,
    values: Vec<Value>,
    /// What each part drives now, and what it will once everything due has happened.
    outputs: Vec<Value>,
    upcoming: Vec<Value>,
    due: BinaryHeap<Reverse<Due>>,
    order: u64,
    /// When each clock toggles next.
    clocks: Vec<(PartId, Time)>,
    history: History,

    // Scratch space, kept to avoid allocating at every moment. A mark equal to `moment` means
    // "already seen at this moment".
    moment: u64,
    net_mark: Vec<u64>,
    part_mark: Vec<u64>,
    /// Each net's value before the last moment that touched it.
    before: Vec<Value>,
    touched: Vec<(NetId, PartId)>,
    awake: Vec<PartId>,
}

impl Sim {
    pub fn new(netlist: Netlist) -> Sim {
        Sim::with_history(netlist, DEFAULT_HISTORY)
    }

    /// Keeps the last `limit` changes. Time 0 has already happened when this returns: inputs,
    /// constants, clocks and flip-flops have their starting values.
    pub fn with_history(netlist: Netlist, limit: usize) -> Sim {
        let start = |net: &crate::netlist::Net| {
            if net.drivers.is_empty() { Value::floating(net.width) } else { Value::unknown(net.width) }
        };
        let values: Vec<Value> = netlist.nets.iter().map(start).collect();
        let outputs: Vec<Value> = netlist.parts.iter().map(|p| Value::unknown(netlist.nets[p.output.0 as usize].width)).collect();
        let (nets, parts) = (values.len(), outputs.len());
        let mut sim = Sim {
            history: History::new(values.iter().copied(), limit),
            before: values.clone(),
            values,
            upcoming: outputs.clone(),
            outputs,
            netlist,
            now: 0,
            due: BinaryHeap::new(),
            order: 0,
            clocks: Vec::new(),
            moment: 0,
            net_mark: vec![0; nets],
            part_mark: vec![0; parts],
            touched: Vec::new(),
            awake: Vec::new(),
        };
        for i in 0..parts {
            let part = PartId(i as u32);
            match sim.netlist.parts[i].kind {
                Kind::Input { start } | Kind::Constant(start) | Kind::DFlipFlop { start } => sim.schedule(part, 0, start),
                Kind::Clock { .. } => {
                    sim.clocks.push((part, 0));
                    sim.schedule(part, 0, Value::LOW);
                }
                // everything else answers to what it sees at time 0
                _ => sim.awake.push(part),
            }
        }
        sim.run_moment(0);
        sim
    }

    pub fn now(&self) -> Time {
        self.now
    }

    /// The net's value now.
    pub fn value(&self, net: NetId) -> Value {
        self.values[net.0 as usize]
    }

    /// Every net's value now, in the order the nets were made.
    pub fn values(&self) -> &[Value] {
        &self.values
    }

    /// The net's value at an earlier moment, or None if it is forgotten or still to come.
    pub fn value_at(&self, net: NetId, time: Time) -> Option<Value> {
        if time > self.now { None } else { self.history.value_at(net, time) }
    }

    pub fn history(&self) -> &History {
        &self.history
    }

    /// Sets an input from the next moment on.
    ///
    /// # Panics
    /// If `part` isn't an input, or `value` has another width than its wire.
    pub fn set_input(&mut self, part: PartId, value: Value) {
        assert!(matches!(self.netlist.parts[part.0 as usize].kind, Kind::Input { .. }), "part {} isn't an input", part.0);
        assert_eq!(self.outputs[part.0 as usize].width(), value.width(), "the value is as wide as the input");
        self.schedule(part, self.now + 1, value);
    }

    /// Goes to the next moment when something changes. False if nothing is due.
    pub fn step(&mut self) -> bool {
        let Some(time) = self.next_time() else { return false };
        self.run_moment(time);
        true
    }

    /// Runs everything up to and including `time`.
    pub fn run_until(&mut self, time: Time) {
        while self.next_time().is_some_and(|t| t <= time) {
            self.step();
        }
        self.now = self.now.max(time);
    }

    /// Runs until the values come to rest, without letting any clock toggle.
    pub fn settle(&mut self) -> Settle {
        // A signal passes each part at most once on its way through a circuit without loops, so
        // all the delays added up are enough. A loop that comes to rest gets as long again.
        let longest: Time = self.netlist.parts.iter().map(|p| p.delay).sum();
        let deadline = self.now + 1 + 2 * longest;
        loop {
            // every clock always has exactly one toggle due
            if self.due.len() == self.clocks.len() {
                return Settle::Settled;
            }
            let Some(time) = self.next_time() else { return Settle::Settled };
            if self.clocks.iter().any(|&(_, toggle)| toggle <= time) {
                return Settle::ClockTooFast;
            }
            if time > deadline {
                let recent = self.now.saturating_sub(longest);
                let busy = |net: &NetId| self.history.last_change(*net, self.now).is_some_and(|(_, e)| e.time >= recent);
                return Settle::Oscillating((0..self.values.len() as u32).map(NetId).filter(busy).collect());
            }
            self.step();
        }
    }

    /// Like `settle`, but with the clocks stopped meanwhile: each toggles later by as long as this
    /// took. For a paused simulation, where changing an input shouldn't bring the next tick closer.
    pub fn rest(&mut self) -> Settle {
        let start = self.now;
        let clocks = std::mem::take(&mut self.clocks);
        let is_clock = |part: PartId| clocks.iter().any(|&(id, _)| id == part);
        let (ticks, due): (Vec<_>, Vec<_>) = std::mem::take(&mut self.due).into_iter().partition(|Reverse(d)| is_clock(d.part));
        self.due = due.into();
        let end = self.settle();
        let passed = self.now - start;
        self.due.extend(ticks.into_iter().map(|Reverse(d)| Reverse(Due { time: d.time + passed, ..d })));
        self.clocks = clocks.into_iter().map(|(id, toggle)| (id, toggle + passed)).collect();
        end
    }

    /// The next moment when something is due to change.
    pub fn next_time(&self) -> Option<Time> {
        self.due.peek().map(|Reverse(d)| d.time)
    }

    fn schedule(&mut self, part: PartId, time: Time, value: Value) {
        self.upcoming[part.0 as usize] = value;
        self.order += 1;
        self.due.push(Reverse(Due { time, order: self.order, part, value }));
    }

    /// Everything that happens at one moment: outputs change, their nets follow, and the parts
    /// that read those nets answer after their delay.
    fn run_moment(&mut self, time: Time) {
        self.now = time;
        self.moment += 1;

        while self.next_time() == Some(time) {
            let Some(Reverse(due)) = self.due.pop() else { break };
            let p = due.part.0 as usize;
            if let Kind::Clock { half_period } = self.netlist.parts[p].kind {
                let toggle = time + half_period;
                self.schedule(due.part, toggle, due.value.not());
                if let Some(clock) = self.clocks.iter_mut().find(|(id, _)| *id == due.part) {
                    clock.1 = toggle;
                }
            }
            self.outputs[p] = due.value;
            let net = self.netlist.parts[p].output;
            if self.net_mark[net.0 as usize] != self.moment {
                self.net_mark[net.0 as usize] = self.moment;
                self.touched.push((net, due.part));
            }
        }

        let mut touched = std::mem::take(&mut self.touched);
        for (net, part) in touched.drain(..) {
            let n = net.0 as usize;
            let drivers = &self.netlist.nets[n].drivers;
            let value = drivers[1..].iter().fold(self.outputs[drivers[0].0 as usize], |v, d| v.join(self.outputs[d.0 as usize]));
            self.before[n] = self.values[n];
            if value == self.values[n] {
                continue;
            }
            self.values[n] = value;
            self.history.record(Event { time, net, value, part });
            for &reader in &self.netlist.nets[n].readers {
                if self.part_mark[reader.0 as usize] != self.moment {
                    self.part_mark[reader.0 as usize] = self.moment;
                    self.awake.push(reader);
                }
            }
        }
        self.touched = touched;

        let mut awake = std::mem::take(&mut self.awake);
        for part in awake.drain(..) {
            let p = part.0 as usize;
            let answer = self.answer(part);
            if answer != self.upcoming[p] {
                self.schedule(part, time + self.netlist.parts[p].delay, answer);
            }
        }
        self.awake = awake;
    }

    fn answer(&self, part: PartId) -> Value {
        let p = &self.netlist.parts[part.0 as usize];
        if let Kind::DFlipFlop { .. } = p.kind {
            let held = self.upcoming[part.0 as usize];
            // starting up isn't a clock edge, whatever the clock starts at
            if self.now == 0 {
                return held;
            }
            let (data, clock) = (p.inputs[0], p.inputs[1]);
            return match (self.just_before(clock).bits(), self.value(clock).bits()) {
                (Some(0), Some(1)) => self.just_before(data).driven(),
                (Some(1), _) | (_, Some(0)) => held,
                // the clock may or may not have risen
                _ if self.just_before(clock) == self.value(clock) => held,
                _ => held.agree(self.just_before(data)),
            };
        }
        combine(p.kind, p.inputs.iter().map(|&n| self.value(n)), self.upcoming[part.0 as usize].width())
    }

    fn just_before(&self, net: NetId) -> Value {
        let n = net.0 as usize;
        if self.net_mark[n] == self.moment { self.before[n] } else { self.values[n] }
    }
}

/// The output of a part without memory.
pub(crate) fn combine(kind: Kind, mut inputs: impl Iterator<Item = Value>, width: u8) -> Value {
    let Some(first) = inputs.next() else { return Value::unknown(width) };
    match kind {
        Kind::Buffer => first.driven(),
        Kind::Not => first.not(),
        Kind::And => inputs.fold(first, Value::and),
        Kind::Nand => inputs.fold(first, Value::and).not(),
        Kind::Or => inputs.fold(first, Value::or),
        Kind::Nor => inputs.fold(first, Value::or).not(),
        Kind::Xor => inputs.fold(first, Value::xor),
        Kind::Xnor => inputs.fold(first, Value::xor).not(),
        Kind::Tristate => match inputs.next().and_then(Value::bits) {
            Some(0) => Value::floating(width),
            Some(_) => first.driven(),
            None => Value::unknown(width),
        },
        Kind::Input { .. } | Kind::Constant(_) | Kind::Clock { .. } | Kind::DFlipFlop { .. } => Value::unknown(width),
    }
}
