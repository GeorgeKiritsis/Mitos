//! What a wire carries: 1 to 64 bits, each 0, 1, unknown (X) or floating (Z).

use std::fmt;

/// The widest bus the engine carries.
pub const MAX_WIDTH: u8 = 64;

/// Two bit planes, so a whole bus goes through a gate in a few machine instructions:
///
/// | bit      | `one` | `unk` |
/// |----------|-------|-------|
/// | 0        | 0     | 0     |
/// | 1        | 1     | 0     |
/// | X        | 0     | 1     |
/// | Z        | 1     | 1     |
///
/// Bits above `width` are always clear, so equality is plain equality.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub struct Value {
    width: u8,
    one: u64,
    unk: u64,
}

fn mask(width: u8) -> u64 {
    debug_assert!((1..=MAX_WIDTH).contains(&width));
    u64::MAX >> (MAX_WIDTH - width)
}

impl Value {
    pub const LOW: Value = Value { width: 1, one: 0, unk: 0 };
    pub const HIGH: Value = Value { width: 1, one: 1, unk: 0 };

    /// A known number; bits that don't fit in `width` are dropped.
    pub fn new(width: u8, bits: u64) -> Value {
        Value { width, one: bits & mask(width), unk: 0 }
    }

    /// Every bit unknown: driven, but nobody can tell to what.
    pub fn unknown(width: u8) -> Value {
        Value { width, one: 0, unk: mask(width) }
    }

    /// Every bit floating: nothing drives the wire.
    pub fn floating(width: u8) -> Value {
        Value { width, one: mask(width), unk: mask(width) }
    }

    /// Reads "10xz", most significant bit first.
    pub fn parse(text: &str) -> Option<Value> {
        if text.is_empty() || text.len() > MAX_WIDTH as usize {
            return None;
        }
        let mut v = Value { width: text.len() as u8, one: 0, unk: 0 };
        for c in text.chars() {
            let (one, unk) = match c {
                '0' => (0, 0),
                '1' => (1, 0),
                'x' | 'X' => (0, 1),
                'z' | 'Z' => (1, 1),
                _ => return None,
            };
            v.one = v.one << 1 | one;
            v.unk = v.unk << 1 | unk;
        }
        Some(v)
    }

    /// The two bit planes, as in the table above: `one`, `unk`.
    pub fn raw(self) -> (u64, u64) {
        (self.one, self.unk)
    }

    pub fn width(self) -> u8 {
        self.width
    }

    /// The number on the wire, if every bit of it is known.
    pub fn bits(self) -> Option<u64> {
        (self.unk == 0).then_some(self.one)
    }

    pub fn is_floating(self) -> bool {
        self == Value::floating(self.width)
    }

    /// Masks of the bits known to be 1, known to be 0, and neither. A gate reads Z as unknown.
    pub(crate) fn planes(self) -> (u64, u64, u64) {
        (self.one & !self.unk, !self.one & !self.unk & mask(self.width), self.unk)
    }

    /// From masks of the bits that are 1 and 0; the rest are unknown.
    fn from_planes(width: u8, ones: u64, zeros: u64) -> Value {
        Value { width, one: ones, unk: !(ones | zeros) & mask(width) }
    }

    pub fn not(self) -> Value {
        let (ones, zeros, _) = self.planes();
        Value::from_planes(self.width, zeros, ones)
    }

    /// A single 0 decides an AND, whatever the other inputs are.
    pub fn and(self, other: Value) -> Value {
        let ((a1, a0, _), (b1, b0, _)) = (self.planes(), other.planes());
        Value::from_planes(self.width, a1 & b1, a0 | b0)
    }

    /// A single 1 decides an OR.
    pub fn or(self, other: Value) -> Value {
        let ((a1, a0, _), (b1, b0, _)) = (self.planes(), other.planes());
        Value::from_planes(self.width, a1 | b1, a0 & b0)
    }

    pub fn xor(self, other: Value) -> Value {
        let ((a1, a0, _), (b1, b0, _)) = (self.planes(), other.planes());
        Value::from_planes(self.width, a1 & b0 | a0 & b1, a1 & b1 | a0 & b0)
    }

    /// The value as a gate passes it on: a floating bit comes out unknown.
    pub fn driven(self) -> Value {
        let (ones, zeros, _) = self.planes();
        Value::from_planes(self.width, ones, zeros)
    }

    /// Two drivers on one wire: a floating one gives way, and a disagreement is unknown.
    pub fn join(self, other: Value) -> Value {
        let (az, bz) = (self.one & self.unk, other.one & other.unk);
        let same = !(self.one ^ other.one) & !(self.unk ^ other.unk);
        let pick_self = bz | same;
        let pick_other = az & !pick_self;
        let clash = !(pick_self | pick_other) & mask(self.width);
        Value {
            width: self.width,
            one: self.one & pick_self | other.one & pick_other,
            unk: self.unk & pick_self | other.unk & pick_other | clash,
        }
    }

    /// The bits both agree on; the others unknown. What a register holds when nobody can tell
    /// whether it was clocked.
    pub fn agree(self, other: Value) -> Value {
        let ((a1, a0, _), (b1, b0, _)) = (self.planes(), other.planes());
        Value::from_planes(self.width, a1 & b1, a0 & b0)
    }
}

impl fmt::Display for Value {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        for i in (0..self.width).rev() {
            f.write_str(match (self.one >> i & 1, self.unk >> i & 1) {
                (0, 0) => "0",
                (1, 0) => "1",
                (0, _) => "x",
                _ => "z",
            })?;
        }
        Ok(())
    }
}

impl fmt::Debug for Value {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        fmt::Display::fmt(self, f)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(text: &str) -> Value {
        Value::parse(text).unwrap()
    }

    // Every pair of the four bit values at once: a counts 0 1 x z slowly, b quickly.
    const A: &str = "00001111xxxxzzzz";
    const B: &str = "01xz01xz01xz01xz";

    #[test]
    fn gates_over_every_pair_of_bits() {
        assert_eq!(v(A).and(v(B)), v("000001xx0xxx0xxx"));
        assert_eq!(v(A).or(v(B)), v("01xx1111x1xxx1xx"));
        assert_eq!(v(A).xor(v(B)), v("01xx10xxxxxxxxxx"));
        assert_eq!(v("01xz").not(), v("10xx"));
        assert_eq!(v("01xz").driven(), v("01xx"));
    }

    #[test]
    fn drivers_join_and_registers_agree() {
        assert_eq!(v(A).join(v(B)), v("0xx0x1x1xxxx01xz"));
        assert_eq!(v(A).agree(v(B)), v("0xxxx1xxxxxxxxxx"));
    }

    #[test]
    fn text_round_trips_and_wide_buses_fit() {
        assert_eq!(v("10xz").to_string(), "10xz");
        assert_eq!(Value::parse("102"), None);
        assert_eq!(Value::parse(""), None);
        assert_eq!(Value::new(4, 0x1f).bits(), Some(0xf));
        assert_eq!(Value::new(64, u64::MAX).not().bits(), Some(0));
        assert_eq!(v("1x").bits(), None);
        assert!(Value::floating(64).is_floating());
    }
}
