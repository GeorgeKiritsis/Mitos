//! The Mitos simulation engine.
//!
//! Phase 1 holds only the value type every later part builds on. The scheduler, the event log
//! that time-travel replays and the "why" queries over it arrive in phase 2 (see Status in
//! the README).

/// One wire bit in four-valued logic.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Logic {
    Zero,
    One,
    /// Unknown: driven, but to a value nobody can tell (an uninitialised latch, a conflict).
    X,
    /// High impedance: nothing drives the wire.
    Z,
}

impl Logic {
    /// A Z read by a gate input counts as unknown.
    fn known(self) -> Option<bool> {
        match self {
            Logic::Zero => Some(false),
            Logic::One => Some(true),
            Logic::X | Logic::Z => None,
        }
    }

    pub fn not(self) -> Logic {
        match self.known() {
            Some(b) => Logic::from(!b),
            None => Logic::X,
        }
    }

    /// 0 is the controlling value of AND: one 0 decides the output whatever the other input is.
    pub fn and(self, other: Logic) -> Logic {
        match (self.known(), other.known()) {
            (Some(false), _) | (_, Some(false)) => Logic::Zero,
            (Some(true), Some(true)) => Logic::One,
            _ => Logic::X,
        }
    }

    /// 1 is the controlling value of OR.
    pub fn or(self, other: Logic) -> Logic {
        match (self.known(), other.known()) {
            (Some(true), _) | (_, Some(true)) => Logic::One,
            (Some(false), Some(false)) => Logic::Zero,
            _ => Logic::X,
        }
    }

    pub fn xor(self, other: Logic) -> Logic {
        match (self.known(), other.known()) {
            (Some(a), Some(b)) => Logic::from(a ^ b),
            _ => Logic::X,
        }
    }
}

impl From<bool> for Logic {
    fn from(b: bool) -> Self {
        if b { Logic::One } else { Logic::Zero }
    }
}

#[cfg(test)]
mod tests {
    use super::Logic::{self, *};

    #[test]
    fn controlling_values_decide_through_unknowns() {
        assert_eq!(Zero.and(X), Zero);
        assert_eq!(One.or(Z), One);
        assert_eq!(One.and(X), X);
        assert_eq!(Zero.or(Z), X);
    }

    #[test]
    fn truth_tables() {
        let bits = [Zero, One];
        for a in bits {
            for b in bits {
                let (x, y) = (a == One, b == One);
                assert_eq!(a.and(b), Logic::from(x && y));
                assert_eq!(a.or(b), Logic::from(x || y));
                assert_eq!(a.xor(b), Logic::from(x ^ y));
            }
            assert_eq!(a.not(), Logic::from(a != One));
        }
        assert_eq!(Z.not(), X);
    }
}
