//! Why does this wire have this value? Walks the record back from a net to the inputs, clock
//! edges and constants that decided it, leaving out everything that made no difference.

use crate::history::EventId;
use crate::netlist::{Kind, NetId, PartId, Time};
use crate::sim::{combine, Sim};
use crate::value::Value;
use std::collections::HashMap;

/// When a net took the value being explained.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Since {
    Time(Time),
    /// It never changed: it has had this value from the start.
    Start,
    /// It changed so long ago that the record no longer holds it.
    Forgotten,
}

/// One step of the answer: a net, its value, and what made it so.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Cause {
    pub net: NetId,
    pub value: Value,
    pub since: Since,
    /// The part that set it.
    pub part: Option<PartId>,
    /// The steps that decided it, as positions in the list. Empty where the thread ends.
    pub because: Vec<usize>,
}

impl Sim {
    /// The chain of causes behind `net`'s value at `time`: the net itself first, then what
    /// decided it, and so on back. None if that moment is forgotten or still to come.
    ///
    /// Each step explains the moment its net *took* its value. So the answer for a latch is the
    /// pulse that set it, however long ago, and not "it holds because it holds"; and since every
    /// step lies earlier than the last, the walk always ends.
    pub fn why(&self, net: NetId, time: Time) -> Option<Vec<Cause>> {
        self.value_at(net, time)?;
        let mut found = Found::default();
        self.visit(&mut found, net, time);
        let mut next = 0;
        while next < found.causes.len() {
            if let Since::Time(changed) = found.causes[next].since {
                let because = self.decided_by(found.causes[next].net, changed);
                let mut because: Vec<usize> = because.into_iter().filter_map(|(net, t)| self.visit(&mut found, net, t)).collect();
                // a wire that goes into the same gate twice is still one cause
                because.sort_unstable();
                because.dedup();
                found.causes[next].because = because;
            }
            next += 1;
        }
        Some(found.causes)
    }

    /// The step for the value `net` had at `time`, added unless the walk has been there.
    fn visit(&self, found: &mut Found, net: NetId, time: Time) -> Option<usize> {
        let change = self.history().last_change(net, time);
        let key = (net, change.map(|(id, _)| id));
        if let Some(&at) = found.seen.get(&key) {
            return Some(at);
        }
        let cause = match change {
            Some((_, e)) => Cause { net, value: e.value, since: Since::Time(e.time), part: Some(e.part), because: Vec::new() },
            None => {
                let cut = self.history().is_cut(net);
                // what a net held before the oldest change kept is known only from the horizon on
                let value = self.history().value_at(net, time.max(self.history().horizon()))?;
                Cause { net, value, since: if cut { Since::Forgotten } else { Since::Start }, part: None, because: Vec::new() }
            }
        };
        found.causes.push(cause);
        found.seen.insert(key, found.causes.len() - 1);
        Some(found.causes.len() - 1)
    }

    /// The nets, each at a moment, that gave `net` the value it took at `time`.
    fn decided_by(&self, net: NetId, time: Time) -> Vec<(NetId, Time)> {
        let drivers = &self.netlist.nets[net.0 as usize].drivers;
        if let [only] = drivers[..] {
            return self.part_decided_by(only, time);
        }
        // on a shared wire the drivers that float have no say, unless they all do
        let speaks = |part: &&PartId| !self.floats_at(**part, time);
        let speaking: Vec<&PartId> = drivers.iter().filter(speaks).collect();
        let answering = if speaking.is_empty() { drivers.iter().collect() } else { speaking };
        answering.into_iter().flat_map(|&part| self.part_decided_by(part, time)).collect()
    }

    fn part_decided_by(&self, part: PartId, time: Time) -> Vec<(NetId, Time)> {
        let p = &self.netlist.parts[part.0 as usize];
        // what the part drives at `time` is its answer to what it saw one delay earlier
        let Some(seen) = time.checked_sub(p.delay) else { return Vec::new() };
        match p.kind {
            Kind::Input { .. } | Kind::Constant(_) | Kind::Clock { .. } => Vec::new(),
            Kind::DFlipFlop { .. } => {
                let (data, clock) = (p.inputs[0], p.inputs[1]);
                match self.last_rise(clock, seen) {
                    Some(edge) => vec![(clock, edge), (data, edge - 1)],
                    None => Vec::new(),
                }
            }
            _ => {
                let inputs: Option<Vec<Value>> = p.inputs.iter().map(|&n| self.value_at(n, seen)).collect();
                // past the horizon the values are gone, but the nets can still be named
                let Some(inputs) = inputs else { return p.inputs.iter().map(|&n| (n, seen)).collect() };
                deciding(p.kind, &inputs).into_iter().map(|i| (p.inputs[i], seen)).collect()
            }
        }
    }

    /// The last time up to `time` when a clock rose, or may have. Time 0 is no edge.
    fn last_rise(&self, clock: NetId, time: Time) -> Option<Time> {
        let mut until = time;
        loop {
            let (_, change) = self.history().last_change(clock, until)?;
            let at = change.time;
            if at == 0 {
                return None;
            }
            if change.value.bits() != Some(0) && self.value_at(clock, at - 1).and_then(Value::bits) != Some(1) {
                return Some(at);
            }
            until = at - 1;
        }
    }

    fn floats_at(&self, part: PartId, time: Time) -> bool {
        let p = &self.netlist.parts[part.0 as usize];
        let Kind::Tristate = p.kind else { return false };
        let Some(seen) = time.checked_sub(p.delay) else { return false };
        let inputs: Option<Vec<Value>> = p.inputs.iter().map(|&n| self.value_at(n, seen)).collect();
        let width = self.netlist.nets[p.output.0 as usize].width;
        inputs.is_some_and(|i| combine(p.kind, i.into_iter(), width).is_floating())
    }
}

#[derive(Default)]
struct Found {
    causes: Vec<Cause>,
    seen: HashMap<(NetId, Option<EventId>), usize>,
}

/// Which inputs decided the output of a part without memory. An AND that is 0 because one
/// input is 0 owes nothing to the others; on a bus that is judged bit by bit.
fn deciding(kind: Kind, inputs: &[Value]) -> Vec<usize> {
    let all = || (0..inputs.len()).collect();
    let pick = |matters: &dyn Fn(Value) -> bool| (0..inputs.len()).filter(|&i| matters(inputs[i])).collect();
    let fold = |op: fn(Value, Value) -> Value| inputs[1..].iter().fold(inputs[0], |a, &b| op(a, b)).planes();
    match kind {
        Kind::And | Kind::Nand => {
            let (ones, zeros, unknown) = fold(Value::and);
            if ones != 0 { all() } else { pick(&|v| v.planes().1 & zeros != 0 || v.planes().2 & unknown != 0) }
        }
        Kind::Or | Kind::Nor => {
            let (ones, zeros, unknown) = fold(Value::or);
            if zeros != 0 { all() } else { pick(&|v| v.planes().0 & ones != 0 || v.planes().2 & unknown != 0) }
        }
        Kind::Xor | Kind::Xnor => {
            let (ones, zeros, unknown) = fold(Value::xor);
            if ones | zeros != 0 { all() } else { pick(&|v| v.planes().2 & unknown != 0) }
        }
        // switched off, or unclear whether it is: the data doesn't come into it
        Kind::Tristate if inputs[1].bits() != Some(1) => vec![1],
        _ => all(),
    }
}
