//! The Mitos simulation engine: event-driven, recorded, explainable.
//!
//! Build a [`Netlist`], give it to a [`Sim`] and run it. Every change is kept in the sim's
//! [`History`], which is what [`Sim::value_at`] rewinds through and [`Sim::why`] walks back.
//!
//! ```
//! use mitos_core::{Kind, Netlist, Sim, Value};
//!
//! let mut n = Netlist::new();
//! let (a, b, out) = (n.net(1)?, n.net(1)?, n.net(1)?);
//! n.add(Kind::Input { start: Value::HIGH }, &[], a)?;
//! let set_b = n.add(Kind::Input { start: Value::HIGH }, &[], b)?;
//! n.add(Kind::And, &[a, b], out)?;
//!
//! let mut sim = Sim::new(n);
//! sim.run_until(10);
//! assert_eq!(sim.value(out), Value::HIGH);
//!
//! sim.set_input(set_b, Value::LOW);
//! sim.settle();
//! assert_eq!(sim.value(out), Value::LOW);
//! assert_eq!(sim.value_at(out, 10), Some(Value::HIGH)); // rewind
//!
//! // out is 0 because of b; a had no part in it
//! let why = sim.why(out, sim.now()).unwrap();
//! assert_eq!(why.iter().map(|c| c.net).collect::<Vec<_>>(), [out, b]);
//! # Ok::<(), mitos_core::BuildError>(())
//! ```

mod history;
mod netlist;
mod sim;
mod value;
mod why;

pub use history::{Event, History};
pub use netlist::{BuildError, Kind, NetId, Netlist, PartId, Time};
pub use sim::{Settle, Sim, DEFAULT_HISTORY};
pub use value::{Value, MAX_WIDTH};
pub use why::{Cause, Since};
