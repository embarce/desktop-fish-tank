//! Writing-companion milestone counter and rhythm bands. It only counts accepted
//! plain-text copy events that the clipboard watcher has already observed; no
//! clipboard content is read or stored here, nothing is written to disk, and no
//! system permission is needed. Only timestamps (u64 ms) live in memory.
use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

/// Accepted text copies needed before one plankton drifts onto the water.
pub const COPIES_PER_MILESTONE: u32 = 5;
/// Emitted to open windows when the counter reaches a milestone (bands only, no timestamps).
pub const MILESTONE_EVENT: &str = "typing-milestone";
/// Keep the timestamps of the last 30 minutes, capped in memory.
const HISTORY_WINDOW_MS: u64 = 30 * 60 * 1000;
const MAX_SAMPLES: usize = 120;
/// Three copies within a minute read as a brisk writing rhythm.
const BRISK_WINDOW_MS: u64 = 60 * 1000;
const BRISK_HITS: usize = 3;
/// Four minutes without an event reads as idle.
const STEADY_WINDOW_MS: u64 = 4 * 60 * 1000;
/// Fifteen copies within half an hour read as a swell of writing.
const SWELL_HITS: usize = 15;

#[derive(Debug, Clone, serde::Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TypingStatus { pub enabled: bool, pub active: bool }

/// Coarse writing bands derived from copy timestamps (never content).
#[derive(Debug, Clone, Copy, serde::Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WritingBands {
    /// `idle` | `steady` | `brisk`
    pub rhythm: &'static str,
    /// `calm` | `some` | `swell`
    pub volume: &'static str,
    /// True while writing is brisk: the next plankton milestone drops three specks instead of one.
    pub bloom: bool,
}

#[derive(Debug, Clone, serde::Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WritingState { pub rhythm: String, pub volume: String, pub bloom_ready: bool }

pub struct Runtime {
    pub enabled: AtomicBool,
    pub active: AtomicBool,
    pub count: AtomicU32,
    /// Copy timestamps (unix ms), pruned to the last 30 minutes and at most 120 rows.
    recent: Mutex<VecDeque<u64>>,
}

pub fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

impl Runtime {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            enabled: AtomicBool::new(false),
            active: AtomicBool::new(false),
            count: AtomicU32::new(0),
            recent: Mutex::new(VecDeque::new()),
        })
    }
    pub fn status(&self) -> TypingStatus {
        TypingStatus { enabled: self.enabled.load(Ordering::SeqCst), active: self.active.load(Ordering::SeqCst) }
    }
    fn live(&self) -> bool {
        self.enabled.load(Ordering::SeqCst) && self.active.load(Ordering::SeqCst)
    }
    fn prune(history: &mut VecDeque<u64>, now_ms: u64) {
        let cutoff = now_ms.saturating_sub(HISTORY_WINDOW_MS);
        while let Some(&front) = history.front() {
            if front < cutoff { history.pop_front(); } else { break; }
        }
        while history.len() > MAX_SAMPLES { history.pop_front(); }
    }
    /// Bands for an instant, without recording anything.
    pub fn state_at(&self, now_ms: u64) -> WritingState {
        let mut history = self.recent.lock().unwrap_or_else(|p| p.into_inner());
        Self::prune(&mut history, now_ms);
        let last60 = history.iter().filter(|&&t| t + BRISK_WINDOW_MS >= now_ms && t <= now_ms).count();
        let newest = history.back().copied();
        let rhythm = if last60 >= BRISK_HITS { "brisk" }
            else if newest.is_some_and(|t| t + STEADY_WINDOW_MS >= now_ms && t <= now_ms) { "steady" }
            else { "idle" };
        let volume = if history.len() >= SWELL_HITS { "swell" }
            else if history.is_empty() { "calm" }
            else { "some" };
        WritingState { rhythm: rhythm.into(), volume: volume.into(), bloom_ready: rhythm == "brisk" }
    }
    pub fn writing_state(&self) -> WritingState { self.state_at(now_ms()) }
    fn bands_for(&self, now_ms: u64) -> WritingBands {
        let state = self.state_at(now_ms);
        let rhythm = if state.rhythm == "brisk" { "brisk" } else if state.rhythm == "steady" { "steady" } else { "idle" };
        let volume = if state.volume == "swell" { "swell" } else if state.volume == "some" { "some" } else { "calm" };
        WritingBands { rhythm, volume, bloom: state.bloom_ready }
    }
    /// Record one accepted copy at an explicit clock (for tests). Returns the milestone bands on
    /// the copy that completes a milestone, `None` otherwise.
    pub fn record_copy_at(&self, now_ms: u64) -> Option<WritingBands> {
        if !self.live() { return None; }
        {
            let mut history = self.recent.lock().unwrap_or_else(|p| p.into_inner());
            history.push_back(now_ms);
            Self::prune(&mut history, now_ms);
        }
        let count = self.count.fetch_add(1, Ordering::Relaxed) + 1;
        if count < COPIES_PER_MILESTONE { return None; }
        self.count.store(0, Ordering::Relaxed);
        Some(self.bands_for(now_ms))
    }
    /// Record one accepted copy while the companion is enabled and the tank is visible.
    /// Returns true on the copy that completes a milestone.
    pub fn record_copy(&self) -> bool {
        self.record_copy_at(now_ms()).is_some()
    }
}

pub fn set_enabled(runtime: &Arc<Runtime>, enabled: bool) -> TypingStatus {
    runtime.enabled.store(enabled, Ordering::SeqCst);
    if !enabled {
        runtime.active.store(false, Ordering::SeqCst);
        runtime.count.store(0, Ordering::SeqCst);
        runtime.recent.lock().unwrap_or_else(|p| p.into_inner()).clear();
    }
    runtime.status()
}

pub fn set_active(runtime: &Runtime, active: bool) {
    runtime.active.store(active && runtime.enabled.load(Ordering::SeqCst), Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_only_while_enabled_and_active_and_fires_at_each_milestone() {
        let runtime = Runtime::new();
        for _ in 0..COPIES_PER_MILESTONE { assert!(!runtime.record_copy(), "disabled counts nothing"); }
        set_enabled(&runtime, true);
        for _ in 0..COPIES_PER_MILESTONE { assert!(!runtime.record_copy(), "hidden tank counts nothing"); }
        set_active(&runtime, true);
        for _ in 1..COPIES_PER_MILESTONE { assert!(!runtime.record_copy()); }
        assert!(runtime.record_copy());
        for _ in 1..COPIES_PER_MILESTONE { assert!(!runtime.record_copy(), "remainder resets after a milestone"); }
        assert!(runtime.record_copy());
    }

    #[test]
    fn disabling_clears_the_partial_count_and_hiding_only_pauses() {
        let runtime = Runtime::new();
        set_enabled(&runtime, true);
        set_active(&runtime, true);
        for _ in 1..COPIES_PER_MILESTONE { assert!(!runtime.record_copy()); }
        set_active(&runtime, false);
        assert_eq!(runtime.count.load(Ordering::SeqCst), COPIES_PER_MILESTONE - 1);
        for _ in 0..COPIES_PER_MILESTONE { assert!(!runtime.record_copy(), "hidden tank counts nothing"); }
        set_active(&runtime, true);
        assert!(runtime.record_copy(), "hidden copies did not advance or reset the partial count");

        for _ in 1..COPIES_PER_MILESTONE { assert!(!runtime.record_copy()); }
        set_enabled(&runtime, false);
        assert_eq!(runtime.status(), TypingStatus { enabled: false, active: false });
        assert_eq!(runtime.count.load(Ordering::SeqCst), 0);
        set_enabled(&runtime, true);
        set_active(&runtime, true);
        for _ in 1..COPIES_PER_MILESTONE { assert!(!runtime.record_copy()); }
        assert!(runtime.record_copy(), "re-enabling does not resume an old partial count");
    }

    #[test]
    fn bands_follow_the_documented_thresholds_and_emit_only_coarse_labels() {
        let rt = Runtime::new();
        set_enabled(&rt, true);
        set_active(&rt, true);
        let t0 = 1_700_000_000_000u64;
        assert_eq!(rt.state_at(t0).rhythm, "idle");
        assert_eq!(rt.state_at(t0).volume, "calm");
        // Two copies are not brisk yet.
        assert!(rt.record_copy_at(t0).is_none());
        assert!(rt.record_copy_at(t0 + 10_000).is_none());
        let state = rt.state_at(t0 + 20_000);
        assert_eq!(state.rhythm, "steady");
        assert!(!state.bloom_ready);
        // Third copy within 60 s turns brisk; the fifth copy completes the milestone with bloom.
        assert!(rt.record_copy_at(t0 + 20_000).is_none());
        assert_eq!(rt.state_at(t0 + 25_000).rhythm, "brisk");
        assert!(rt.state_at(t0 + 25_000).bloom_ready);
        assert!(rt.record_copy_at(t0 + 30_000).is_none());
        let bands = rt.record_copy_at(t0 + 40_000).expect("fifth copy completes the milestone");
        assert_eq!(bands.rhythm, "brisk");
        assert_eq!(bands.bloom, true);
        // After four quiet minutes the rhythm reads idle again.
        assert_eq!(rt.state_at(t0 + 40_000 + STEADY_WINDOW_MS).rhythm, "steady");
        assert_eq!(rt.state_at(t0 + 40_000 + STEADY_WINDOW_MS + 1).rhythm, "idle");
        // The serialized payload carries only coarse labels, never timestamps.
        let json = serde_json::to_string(&bands).unwrap();
        assert_eq!(json, r#"{"rhythm":"brisk","volume":"some","bloom":true}"#);
        assert!(!json.contains("1700000"));
    }

    #[test]
    fn fifteen_copies_in_thirty_minutes_read_as_a_swell_and_old_ones_age_out() {
        let rt = Runtime::new();
        set_enabled(&rt, true);
        set_active(&rt, true);
        let t0 = 2_000_000_000_000u64;
        for i in 0..14 { rt.record_copy_at(t0 + i * 60_000); }
        assert_eq!(rt.state_at(t0 + 14 * 60_000).volume, "some");
        rt.record_copy_at(t0 + 14 * 60_000);
        assert_eq!(rt.state_at(t0 + 14 * 60_000).volume, "swell");
        // Thirty minutes later those timestamps are outside the history window.
        assert_eq!(rt.state_at(t0 + 14 * 60_000 + HISTORY_WINDOW_MS + 1).volume, "calm");
    }

    #[test]
    fn disabling_clears_the_history_and_the_queue_stays_bounded() {
        let rt = Runtime::new();
        set_enabled(&rt, true);
        set_active(&rt, true);
        let t0 = 3_000_000_000_000u64;
        for i in 0..300 { rt.record_copy_at(t0 + i * 100); }
        assert!(rt.recent.lock().unwrap().len() <= MAX_SAMPLES);
        set_enabled(&rt, false);
        assert_eq!(rt.state_at(t0 + 30_500).volume, "calm");
        assert!(rt.recent.lock().unwrap().is_empty());
    }
}
