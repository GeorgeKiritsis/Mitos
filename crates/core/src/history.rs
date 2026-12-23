//! The record of every change. Rewinding reads it, waveforms draw it and "why" walks it.
//!
//! Each net keeps the ids of its own changes, so its value at any moment is a binary search
//! away: no snapshots, and no running the circuit again.

use crate::netlist::{NetId, PartId, Time};
use crate::value::Value;
use std::collections::VecDeque;

/// One net taking a new value.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Event {
    pub time: Time,
    pub net: NetId,
    pub value: Value,
    /// The part whose output changed it.
    pub part: PartId,
}

/// Changes are numbered from 0 for the whole run, also after the oldest are forgotten.
pub(crate) type EventId = u64;

struct Track {
    /// The value before the oldest change still kept.
    before: Value,
    /// Some of this net's changes are no longer kept.
    cut: bool,
    changes: VecDeque<EventId>,
}

pub struct History {
    events: VecDeque<Event>,
    /// The id of `events[0]`.
    first: EventId,
    tracks: Vec<Track>,
    limit: usize,
    /// Values are known from this moment on.
    horizon: Time,
}

impl History {
    pub(crate) fn new(start: impl Iterator<Item = Value>, limit: usize) -> History {
        let tracks = start.map(|before| Track { before, cut: false, changes: VecDeque::new() }).collect();
        History { events: VecDeque::new(), first: 0, tracks, limit: limit.max(1), horizon: 0 }
    }

    pub(crate) fn record(&mut self, event: Event) {
        if self.events.len() == self.limit {
            self.forget_oldest();
        }
        self.tracks[event.net.0 as usize].changes.push_back(self.first + self.events.len() as u64);
        self.events.push_back(event);
    }

    fn forget_oldest(&mut self) {
        let Some(old) = self.events.pop_front() else { return };
        self.first += 1;
        self.horizon = old.time;
        let track = &mut self.tracks[old.net.0 as usize];
        track.changes.pop_front();
        track.before = old.value;
        track.cut = true;
    }

    /// Every change still kept, oldest first.
    pub fn events(&self) -> impl ExactSizeIterator<Item = &Event> {
        self.events.iter()
    }

    /// One net's changes still kept, oldest first: its waveform.
    pub fn changes(&self, net: NetId) -> impl ExactSizeIterator<Item = &Event> {
        self.tracks[net.0 as usize].changes.iter().map(|&id| self.get(id))
    }

    /// The earliest moment that can be rewound to.
    pub fn horizon(&self) -> Time {
        self.horizon
    }

    fn get(&self, id: EventId) -> &Event {
        &self.events[(id - self.first) as usize]
    }

    /// The change that gave `net` the value it has at `time`, if one is kept.
    pub(crate) fn last_change(&self, net: NetId, time: Time) -> Option<(EventId, &Event)> {
        let changes = &self.tracks[net.0 as usize].changes;
        let after = changes.partition_point(|&id| self.get(id).time <= time);
        let id = *changes.get(after.checked_sub(1)?)?;
        Some((id, self.get(id)))
    }

    /// The net's value once everything at `time` has happened; None before the horizon.
    pub(crate) fn value_at(&self, net: NetId, time: Time) -> Option<Value> {
        if time < self.horizon {
            return None;
        }
        Some(self.last_change(net, time).map_or(self.tracks[net.0 as usize].before, |(_, e)| e.value))
    }

    /// Whether changes of this net have been forgotten.
    pub(crate) fn is_cut(&self, net: NetId) -> bool {
        self.tracks[net.0 as usize].cut
    }
}
