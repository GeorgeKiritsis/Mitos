//! Whole circuits, checked against what they should do.

use mitos_core::{BuildError, Kind, NetId, Netlist, PartId, Settle, Sim, Since, Value};

const LOW: Value = Value::LOW;
const HIGH: Value = Value::HIGH;

fn v(text: &str) -> Value {
    Value::parse(text).unwrap()
}

/// A netlist with short names for what the tests build over and over.
#[derive(Default)]
struct Bench(Netlist);

impl Bench {
    fn wire(&mut self) -> NetId {
        self.0.net(1).unwrap()
    }

    fn input(&mut self, start: Value) -> (NetId, PartId) {
        let net = self.0.net(start.width()).unwrap();
        (net, self.0.add(Kind::Input { start }, &[], net).unwrap())
    }

    fn gate(&mut self, kind: Kind, inputs: &[NetId]) -> NetId {
        let out = self.wire();
        self.0.add(kind, inputs, out).unwrap();
        out
    }
}

fn nets(sim: &Sim, net: NetId) -> Vec<NetId> {
    let mut nets: Vec<NetId> = sim.why(net, sim.now()).unwrap().iter().map(|c| c.net).collect();
    nets.sort_unstable();
    nets.dedup();
    nets
}

#[test]
fn full_adder_truth_table() {
    for row in 0..8u64 {
        let bit = |i: u64| Value::new(1, row >> i);
        let mut b = Bench::default();
        let ((x, _), (y, _), (carry_in, _)) = (b.input(bit(0)), b.input(bit(1)), b.input(bit(2)));
        let half = b.gate(Kind::Xor, &[x, y]);
        let sum = b.gate(Kind::Xor, &[half, carry_in]);
        let (both, passed) = (b.gate(Kind::And, &[x, y]), b.gate(Kind::And, &[half, carry_in]));
        let carry = b.gate(Kind::Or, &[both, passed]);

        let mut sim = Sim::new(b.0);
        assert_eq!(sim.settle(), Settle::Settled);
        let total = sim.value(sum).bits().unwrap() + 2 * sim.value(carry).bits().unwrap();
        assert_eq!(total, u64::from(row.count_ones()), "row {row:03b}");
    }
}

/// Four flip-flops counting clock edges. Returns the clock and the bits, lowest first.
fn counter(b: &mut Bench, half_period: u64) -> (NetId, [NetId; 4]) {
    let clock = b.wire();
    b.0.add(Kind::Clock { half_period }, &[], clock).unwrap();
    let q = [b.wire(), b.wire(), b.wire(), b.wire()];
    let mut carry = b.input(HIGH).0;
    for bit in q {
        let next = b.gate(Kind::Xor, &[bit, carry]);
        carry = b.gate(Kind::And, &[bit, carry]);
        b.0.add(Kind::DFlipFlop { start: LOW }, &[next, clock], bit).unwrap();
    }
    (clock, q)
}

fn number(q: &[NetId], read: impl Fn(NetId) -> Value) -> u64 {
    q.iter().enumerate().map(|(i, &n)| read(n).bits().expect("known") << i).sum()
}

#[test]
fn counter_counts_through_sixteen_cycles_and_rewinds() {
    let mut b = Bench::default();
    let (_, q) = counter(&mut b, 10);
    let mut sim = Sim::new(b.0);
    // the clock rises at 10, 30, 50, ...
    for cycle in 0..=16 {
        sim.run_until(cycle * 20 + 5);
        assert_eq!(number(&q, |n| sim.value(n)), cycle % 16);
    }
    for cycle in (0..=16).rev() {
        assert_eq!(number(&q, |n| sim.value_at(n, cycle * 20 + 5).unwrap()), cycle % 16);
    }
    assert_eq!(sim.value_at(q[0], sim.now() + 1), None, "the future isn't known");
}

struct Latch {
    sim: Sim,
    set: (NetId, PartId),
    reset: (NetId, PartId),
    q: NetId,
    not_q: NetId,
}

fn latch() -> Latch {
    let mut b = Bench::default();
    let (set, reset) = (b.input(LOW), b.input(LOW));
    let (q, not_q) = (b.wire(), b.wire());
    b.0.add(Kind::Nor, &[reset.0, not_q], q).unwrap();
    b.0.add(Kind::Nor, &[set.0, q], not_q).unwrap();
    Latch { sim: Sim::new(b.0), set, reset, q, not_q }
}

#[test]
fn latch_is_unknown_until_set_then_holds() {
    let mut l = latch();
    assert_eq!(l.sim.settle(), Settle::Settled);
    assert_eq!(l.sim.value(l.q), v("x"));

    l.sim.set_input(l.set.1, HIGH);
    l.sim.settle();
    let pulse = l.sim.why(l.set.0, l.sim.now()).unwrap()[0].since;
    l.sim.set_input(l.set.1, LOW);
    l.sim.settle();
    l.sim.run_until(1000);
    assert_eq!((l.sim.value(l.q), l.sim.value(l.not_q)), (HIGH, LOW));

    // Asked long after, the answer is the pulse that set it, not "it holds because it holds".
    let why = l.sim.why(l.q, 1000).unwrap();
    assert!(why.iter().any(|c| c.net == l.set.0 && c.value == HIGH && c.since == pulse), "{why:?}");
    assert!(why.len() <= 4, "{why:?}");
}

#[test]
fn latch_released_from_both_sides_oscillates() {
    let mut l = latch();
    l.sim.set_input(l.set.1, HIGH);
    l.sim.set_input(l.reset.1, HIGH);
    assert_eq!(l.sim.settle(), Settle::Settled);
    assert_eq!((l.sim.value(l.q), l.sim.value(l.not_q)), (LOW, LOW));
    l.sim.set_input(l.set.1, LOW);
    l.sim.set_input(l.reset.1, LOW);
    assert_eq!(l.sim.settle(), Settle::Oscillating(vec![l.q, l.not_q]));
}

#[test]
fn a_clock_faster_than_the_circuit_is_reported() {
    let mut b = Bench::default();
    let clock = b.wire();
    b.0.add(Kind::Clock { half_period: 3 }, &[], clock).unwrap();
    let mut wire = clock;
    for _ in 0..5 {
        wire = b.gate(Kind::Not, &[wire]);
    }
    assert_eq!(Sim::new(b.0).settle(), Settle::ClockTooFast);

    let mut b = Bench::default();
    counter(&mut b, 100);
    let mut sim = Sim::new(b.0);
    assert_eq!(sim.settle(), Settle::Settled);
    assert!(sim.now() < 100, "settling doesn't move the clock");
}

#[test]
fn flip_flop_takes_what_came_before_the_edge() {
    let mut b = Bench::default();
    let (data, clock) = (b.input(v("0101")), b.input(LOW));
    let q = b.0.net(4).unwrap();
    b.0.add(Kind::DFlipFlop { start: v("0000") }, &[data.0, clock.0], q).unwrap();
    let mut sim = Sim::new(b.0);

    // data changes in the same moment as the edge: too late for this one
    sim.set_input(clock.1, HIGH);
    sim.set_input(data.1, v("1111"));
    sim.settle();
    assert_eq!(sim.value(q), v("0101"));

    // an edge that may or may not have come leaves only the bits it wouldn't have changed
    sim.set_input(clock.1, LOW);
    sim.settle();
    sim.set_input(clock.1, v("x"));
    sim.settle();
    assert_eq!(sim.value(q), v("x1x1"));
}

#[test]
fn shared_bus_floats_carries_one_driver_and_clashes() {
    let mut b = Bench::default();
    let bus = b.0.net(4).unwrap();
    let (a, on_a) = (b.input(v("0011")), b.input(LOW));
    let (c, on_c) = (b.input(v("0101")), b.input(LOW));
    b.0.add(Kind::Tristate, &[a.0, on_a.0], bus).unwrap();
    b.0.add(Kind::Tristate, &[c.0, on_c.0], bus).unwrap();
    let mut sim = Sim::new(b.0);
    sim.settle();
    assert_eq!(sim.value(bus), v("zzzz"));
    assert_eq!(nets(&sim, bus), [bus, on_a.0, on_c.0]);

    sim.set_input(on_a.1, HIGH);
    sim.settle();
    assert_eq!(sim.value(bus), v("0011"));
    assert_eq!(nets(&sim, bus), [bus, a.0, on_a.0], "the driver that floats has no part in it");

    sim.set_input(on_c.1, HIGH);
    sim.settle();
    assert_eq!(sim.value(bus), v("0xx1"));
}

#[test]
fn why_leaves_out_what_made_no_difference() {
    // (a AND b) OR c, the circuit on the welcome screen
    let mut b = Bench::default();
    let (a, b_in, c) = (b.input(HIGH), b.input(HIGH), b.input(LOW));
    let and = b.gate(Kind::And, &[a.0, b_in.0]);
    let out = b.gate(Kind::Or, &[and, c.0]);
    let mut sim = Sim::new(b.0);
    sim.settle();
    assert_eq!(nets(&sim, out), [a.0, b_in.0, and, out]);

    // b falls: a is 1 and doesn't matter; c is 0 and now does
    sim.set_input(b_in.1, LOW);
    sim.settle();
    assert_eq!(nets(&sim, out), [b_in.0, c.0, and, out]);

    // and the earlier moment still has its own answer
    let before: Vec<NetId> = sim.why(out, 2).unwrap().iter().map(|c| c.net).collect();
    assert!(before.contains(&a.0) && !before.contains(&c.0));
}

#[test]
fn why_goes_back_through_the_clock_edge() {
    let mut b = Bench::default();
    let (clock, q) = counter(&mut b, 10);
    let mut sim = Sim::new(b.0);
    sim.run_until(95); // edges at 10, 30, 50, 70, 90: five
    assert_eq!(number(&q, |n| sim.value(n)), 5);
    let why = sim.why(q[2], 95).unwrap();
    assert_eq!(why[0].since, Since::Time(71), "bit 2 rose on the fourth edge");
    assert!(why[0].because.iter().any(|&i| why[i].net == clock && why[i].since == Since::Time(70)));
}

#[test]
fn forgotten_history_says_so() {
    let mut b = Bench::default();
    let (_, q) = counter(&mut b, 10);
    let mut sim = Sim::with_history(b.0, 20);
    sim.run_until(405);
    assert_eq!(sim.history().events().len(), 20);
    let horizon = sim.history().horizon();
    assert!(horizon > 300);
    assert_eq!(sim.value_at(q[0], horizon - 1), None);
    assert_eq!(sim.why(q[0], horizon - 1), None);
    assert_eq!(number(&q, |n| sim.value_at(n, 405).unwrap()), 20 % 16);
    let why = sim.why(q[3], 405).unwrap();
    assert!(why.iter().any(|c| c.since == Since::Forgotten), "{why:?}");
}

#[test]
fn impossible_circuits_are_refused() {
    let mut n = Netlist::new();
    let (one, four) = (n.net(1).unwrap(), n.net(4).unwrap());
    assert_eq!(n.net(0), Err(BuildError::BadWidth(0)));
    assert_eq!(n.net(65), Err(BuildError::BadWidth(65)));
    assert!(matches!(n.add(Kind::And, &[one], one), Err(BuildError::WrongInputCount { .. })));
    assert!(matches!(n.add(Kind::And, &[one, four], one), Err(BuildError::WidthMismatch { .. })));
    assert!(matches!(n.add(Kind::Not, &[NetId(9)], one), Err(BuildError::NoSuchNet(_))));
    assert_eq!(n.add_with_delay(Kind::Not, &[one], one, 0), Err(BuildError::ZeroDelay));
    assert_eq!(n.add(Kind::Clock { half_period: 0 }, &[], one), Err(BuildError::ZeroDelay));
    // a refused part leaves nothing behind
    assert_eq!(Sim::new(n).value(one), v("z"));
}

// ---------- random circuits ----------

/// xorshift: the same circuits on every run.
struct Random(u64);

impl Random {
    fn below(&mut self, n: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % n as u64) as usize
    }
}

const GATES: [Kind; 8] = [Kind::And, Kind::Or, Kind::Nand, Kind::Nor, Kind::Xor, Kind::Xnor, Kind::Not, Kind::Buffer];

/// Gates fed only by earlier wires, so without loops. The first wires are the inputs.
fn random_gates(b: &mut Bench, r: &mut Random, inputs: &[Value], gates: usize) -> (Vec<NetId>, Vec<PartId>) {
    let (mut wires, parts): (Vec<NetId>, Vec<PartId>) = inputs.iter().map(|&v| b.input(v)).unzip();
    for _ in 0..gates {
        let kind = GATES[r.below(GATES.len())];
        let count = if matches!(kind, Kind::Not | Kind::Buffer) { 1 } else { 2 + r.below(3) };
        let from: Vec<NetId> = (0..count).map(|_| wires[r.below(wires.len())]).collect();
        wires.push(b.gate(kind, &from));
    }
    (wires, parts)
}

#[test]
fn rewinding_shows_exactly_what_was_there() {
    for seed in 1..=60 {
        let mut r = Random(seed);
        let mut b = Bench::default();
        let (wires, inputs) = random_gates(&mut b, &mut r, &[LOW; 6], 40);
        let mut sim = Sim::new(b.0);
        let mut seen = Vec::new();
        for time in 0..80 {
            sim.run_until(time);
            seen.push(wires.iter().map(|&w| sim.value(w)).collect::<Vec<_>>());
            if r.below(4) == 0 {
                sim.set_input(inputs[r.below(6)], Value::new(1, r.below(2) as u64));
            }
        }
        for (time, values) in seen.iter().enumerate() {
            let rewound: Vec<Value> = wires.iter().map(|&w| sim.value_at(w, time as u64).unwrap()).collect();
            assert_eq!(&rewound, values, "seed {seed}, time {time}");
        }
    }
}

#[test]
fn the_inputs_in_an_answer_are_enough_for_it() {
    let mut left_out = 0;
    for seed in 1..=200 {
        let mut r = Random(seed);
        let start: Vec<Value> = (0..8).map(|_| Value::new(1, r.below(2) as u64)).collect();
        let build = |start: &[Value]| {
            let mut b = Bench::default();
            let (wires, _) = random_gates(&mut b, &mut Random(seed + 1000), start, 40);
            let mut sim = Sim::new(b.0);
            assert_eq!(sim.settle(), Settle::Settled);
            (sim, *wires.last().unwrap())
        };
        let (sim, out) = build(&start);
        let named = nets(&sim, out);
        // take away every input the answer doesn't mention: the output must not notice
        let kept: Vec<Value> = (0..8u32).map(|i| if named.contains(&NetId(i)) { start[i as usize] } else { v("x") }).collect();
        left_out += kept.iter().filter(|k| k.bits().is_none()).count();
        assert_eq!(build(&kept).0.value(out), sim.value(out), "seed {seed}");
    }
    assert!(left_out > 400, "answers should leave inputs out, or the test shows nothing: {left_out}");
}

#[test]
fn changing_inputs_at_rest_does_not_bring_the_clock_closer() {
    let mut n = Netlist::new();
    let (a, b, c) = (n.net(1).unwrap(), n.net(1).unwrap(), n.net(1).unwrap());
    let input = n.add(Kind::Input { start: LOW }, &[], a).unwrap();
    n.add(Kind::Not, &[a], b).unwrap();
    n.add(Kind::Clock { half_period: 5 }, &[], c).unwrap();
    let mut sim = Sim::new(n);
    for i in 0..40 {
        let v = if i % 2 == 0 { HIGH } else { LOW };
        sim.set_input(input, v);
        assert_eq!(sim.rest(), Settle::Settled);
        assert_eq!(sim.value(b), v.not());
        assert_eq!(sim.value(c), LOW);
    }
    let paused = sim.now();
    sim.run_until(paused + 4);
    assert_eq!(sim.value(c), LOW);
    sim.run_until(paused + 5);
    assert_eq!(sim.value(c), HIGH);
}
