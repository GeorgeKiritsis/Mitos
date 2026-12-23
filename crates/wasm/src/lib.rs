//! The engine as the page calls it (src/engine.ts is the other side). Numbers go through a
//! shared buffer of 32-bit words, so this needs no binding generator: a plain cargo build is all.

use mitos_core::{BuildError, Kind, NetId, Netlist, PartId, Settle, Sim, Value};
use std::cell::RefCell;

thread_local! {
    static SIM: RefCell<Option<Sim>> = const { RefCell::new(None) };
    static WORDS: RefCell<Vec<u32>> = const { RefCell::new(Vec::new()) };
}

/// Makes room for `len` words and says where. Growing memory moves it: look again after each call.
#[no_mangle]
pub extern "C" fn buffer(len: usize) -> *mut u32 {
    WORDS.with_borrow_mut(|w| {
        w.resize(len, 0);
        w.as_mut_ptr()
    })
}

/// Replaces the circuit with the one in the buffer:
///
/// - the number of nets, then each one's width
/// - the number of parts, then for each: kind, output, delay, setting, number of inputs, inputs
///
/// The setting is the starting value (0, 1, or 2 for unknown) or a clock's half period.
/// Returns 0, or the position of the part that doesn't fit plus 1.
#[no_mangle]
pub extern "C" fn load() -> u32 {
    let built = WORDS.with_borrow(|words| build(words));
    match built {
        Ok(netlist) => {
            SIM.set(Some(Sim::new(netlist)));
            0
        }
        Err(part) => part + 1,
    }
}

fn build(words: &[u32]) -> Result<Netlist, u32> {
    let mut words = words.iter().copied();
    let mut next = || words.next().ok_or(0u32);
    let mut netlist = Netlist::new();
    let mut widths = Vec::new();
    for _ in 0..next()? {
        let width = u8::try_from(next()?).map_err(|_| 0u32)?;
        netlist.net(width).map_err(|_| 0u32)?;
        widths.push(width);
    }
    for part in 0..next()? {
        let (kind, output, delay, setting) = (next()?, next()?, next()?, next()?);
        let mut inputs = Vec::new();
        for _ in 0..next()? {
            inputs.push(NetId(next()?));
        }
        let width = *widths.get(output as usize).ok_or(part)?;
        let start = value(width, setting);
        let kind = match kind {
            0 => Kind::Input { start },
            1 => Kind::Constant(start),
            2 => Kind::Clock { half_period: setting.into() },
            3 => Kind::Buffer,
            4 => Kind::Not,
            5 => Kind::And,
            6 => Kind::Or,
            7 => Kind::Nand,
            8 => Kind::Nor,
            9 => Kind::Xor,
            10 => Kind::Xnor,
            11 => Kind::Tristate,
            12 => Kind::DFlipFlop { start },
            _ => return Err(part),
        };
        let added: Result<PartId, BuildError> = netlist.add_with_delay(kind, &inputs, NetId(output), delay.into());
        added.map_err(|_| part)?;
    }
    Ok(netlist)
}

fn value(width: u8, setting: u32) -> Value {
    if setting > 1 { Value::unknown(width) } else { Value::new(width, setting.into()) }
}

fn with<T>(default: T, f: impl FnOnce(&mut Sim) -> T) -> T {
    SIM.with_borrow_mut(|sim| sim.as_mut().map_or(default, f))
}

/// Sets an input from the next moment on. `width` is its wire's.
#[no_mangle]
pub extern "C" fn set_input(part: u32, width: u8, setting: u32) {
    with((), |sim| sim.set_input(PartId(part), value(width, setting)));
}

/// Goes to the next moment when something changes. 0 if nothing is due.
#[no_mangle]
pub extern "C" fn step() -> u32 {
    with(0, |sim| sim.step().into())
}

/// Runs up to `time`, but through no more than `moments` moments, and returns the time reached.
/// Times are f64 because that is what the page counts in: exact up to 2^53.
#[no_mangle]
pub extern "C" fn run(time: f64, moments: u32) -> f64 {
    with(0.0, |sim| {
        let time = time as u64;
        for _ in 0..moments {
            if sim.next_time().is_none_or(|t| t > time) {
                sim.run_until(time);
                break;
            }
            sim.step();
        }
        sim.now() as f64
    })
}

#[no_mangle]
pub extern "C" fn now() -> f64 {
    with(0.0, |sim| sim.now() as f64)
}

/// Runs until the values rest, with the clocks stopped. 0 if they never will.
#[no_mangle]
pub extern "C" fn rest() -> u32 {
    with(1, |sim| (sim.rest() == Settle::Settled).into())
}

/// Fills the buffer with every net's value now: the low 32 bits of its two planes (see
/// `Value::raw`), one word each.
#[no_mangle]
pub extern "C" fn values() -> *const u32 {
    with((), |sim| {
        WORDS.with_borrow_mut(|words| {
            words.clear();
            words.extend(sim.values().iter().flat_map(|v| {
                let (one, unk) = v.raw();
                [one as u32, unk as u32]
            }));
        });
    });
    WORDS.with_borrow(|w| w.as_ptr())
}
