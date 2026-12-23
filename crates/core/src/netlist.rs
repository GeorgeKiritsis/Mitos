//! A circuit as the engine sees it: parts joined by nets. No positions, no drawing.

use crate::value::{Value, MAX_WIDTH};
use std::fmt;

/// A net: everything joined by one wire, so everything that always has the same value.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct NetId(pub u32);

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct PartId(pub u32);

/// Simulation time, in gate delays.
pub type Time = u64;

/// What a part does. Each has one output; its inputs are listed in the order given here.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    /// Set from outside, by a click or a test. No inputs.
    Input { start: Value },
    /// Always the same value. No inputs.
    Constant(Value),
    /// 0 at first, then toggles every `half_period`. No inputs.
    Clock { half_period: Time },
    /// One input.
    Buffer,
    /// One input.
    Not,
    /// Two or more inputs, like all six gates.
    And,
    Or,
    Nand,
    Nor,
    /// 1 when an odd number of inputs are 1.
    Xor,
    Xnor,
    /// Inputs: data, enable. Floats while enable is 0.
    Tristate,
    /// Inputs: data, clock. Takes the data's value from just before each rising edge.
    DFlipFlop { start: Value },
}

pub(crate) struct Part {
    pub kind: Kind,
    pub inputs: Box<[NetId]>,
    pub output: NetId,
    pub delay: Time,
}

pub(crate) struct Net {
    pub width: u8,
    /// Parts whose output is on this net.
    pub drivers: Vec<PartId>,
    /// Parts with an input on this net, each once.
    pub readers: Vec<PartId>,
}

/// Why a circuit can't be simulated.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BuildError {
    /// A bus must be 1 to 64 bits wide.
    BadWidth(u8),
    NoSuchNet(NetId),
    WrongInputCount { kind: Kind, given: usize },
    /// The part can't join wires of these two widths.
    WidthMismatch { expected: u8, found: u8, net: NetId },
    /// A part that answers in no time could loop forever at one instant.
    ZeroDelay,
}

impl fmt::Display for BuildError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            BuildError::BadWidth(w) => write!(f, "a wire can't be {w} bits wide (1 to {MAX_WIDTH})"),
            BuildError::NoSuchNet(n) => write!(f, "there is no net {}", n.0),
            BuildError::WrongInputCount { kind, given } => write!(f, "{kind:?} can't have {given} inputs"),
            BuildError::WidthMismatch { expected, found, net } => {
                write!(f, "net {} is {found} bits wide where {expected} are needed", net.0)
            }
            BuildError::ZeroDelay => write!(f, "delays start at 1"),
        }
    }
}

impl std::error::Error for BuildError {}

#[derive(Default)]
pub struct Netlist {
    pub(crate) nets: Vec<Net>,
    pub(crate) parts: Vec<Part>,
}

impl Netlist {
    pub fn new() -> Netlist {
        Netlist::default()
    }

    pub fn net(&mut self, width: u8) -> Result<NetId, BuildError> {
        if !(1..=MAX_WIDTH).contains(&width) {
            return Err(BuildError::BadWidth(width));
        }
        self.nets.push(Net { width, drivers: Vec::new(), readers: Vec::new() });
        Ok(NetId(self.nets.len() as u32 - 1))
    }

    /// Adds a part that answers one gate delay after its inputs change.
    pub fn add(&mut self, kind: Kind, inputs: &[NetId], output: NetId) -> Result<PartId, BuildError> {
        self.add_with_delay(kind, inputs, output, 1)
    }

    pub fn add_with_delay(&mut self, kind: Kind, inputs: &[NetId], output: NetId, delay: Time) -> Result<PartId, BuildError> {
        if delay == 0 || matches!(kind, Kind::Clock { half_period: 0 }) {
            return Err(BuildError::ZeroDelay);
        }
        let count_fits = match kind {
            Kind::Input { .. } | Kind::Constant(_) | Kind::Clock { .. } => inputs.is_empty(),
            Kind::Buffer | Kind::Not => inputs.len() == 1,
            Kind::And | Kind::Or | Kind::Nand | Kind::Nor | Kind::Xor | Kind::Xnor => inputs.len() >= 2,
            Kind::Tristate | Kind::DFlipFlop { .. } => inputs.len() == 2,
        };
        if !count_fits {
            return Err(BuildError::WrongInputCount { kind, given: inputs.len() });
        }

        let out_width = self.width(output)?;
        let expect = |net: NetId, expected: u8, found: u8| {
            if expected == found { Ok(()) } else { Err(BuildError::WidthMismatch { expected, found, net }) }
        };
        match kind {
            Kind::Input { start: v } | Kind::Constant(v) | Kind::DFlipFlop { start: v } => expect(output, v.width(), out_width)?,
            Kind::Clock { .. } => expect(output, 1, out_width)?,
            _ => {}
        }
        for (i, &net) in inputs.iter().enumerate() {
            // enable and clock are single wires; every other input is as wide as the output
            let single = i == 1 && matches!(kind, Kind::Tristate | Kind::DFlipFlop { .. });
            expect(net, if single { 1 } else { out_width }, self.width(net)?)?;
        }

        let id = PartId(self.parts.len() as u32);
        self.nets[output.0 as usize].drivers.push(id);
        for net in inputs {
            let readers = &mut self.nets[net.0 as usize].readers;
            // one part's inputs are added together, so a repeat can only be the last one
            if readers.last() != Some(&id) {
                readers.push(id);
            }
        }
        self.parts.push(Part { kind, inputs: inputs.into(), output, delay });
        Ok(id)
    }

    fn width(&self, net: NetId) -> Result<u8, BuildError> {
        self.nets.get(net.0 as usize).map(|n| n.width).ok_or(BuildError::NoSuchNet(net))
    }
}
