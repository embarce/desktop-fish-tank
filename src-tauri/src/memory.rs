//! Best-effort memory tidy. Nothing here escalates privileges: the app releases
//! its own allocator arenas, tries the system `purge` helper as the current user,
//! and reports the measured change instead of promising a fixed amount.
use crate::contract::{MemoryRelief, PurgeOutcome};

/// Run all available tidy steps once and return what was actually observed.
pub fn relieve_memory() -> MemoryRelief {
    let before = platform::available_bytes();
    let process_released = platform::release_process_memory();
    let purge = platform::system_purge();
    let after = platform::available_bytes();
    let released = match (before, after) {
        (Some(before), Some(after)) => Some(after.saturating_sub(before)),
        _ => None,
    };
    MemoryRelief {
        before_available_bytes: before,
        after_available_bytes: after,
        released_bytes: released,
        process_released_bytes: process_released,
        purge,
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use super::PurgeOutcome;
    use std::io::Read;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    extern "C" {
        /// Reclaims freeable memory held by this process's malloc zones. NULL = all zones.
        fn malloc_zone_pressure_relief(zone: *mut core::ffi::c_void, goal: usize) -> usize;
    }

    pub fn release_process_memory() -> u64 {
        // Only touches this app's own allocator; other applications are unaffected.
        unsafe { malloc_zone_pressure_relief(std::ptr::null_mut(), 0) as u64 }
    }

    pub fn available_bytes() -> Option<u64> {
        let output = Command::new("/usr/bin/vm_stat").env("LC_ALL", "C").stdin(Stdio::null()).output().ok()?;
        if !output.status.success() { return None; }
        parse_vm_stat(&String::from_utf8(output.stdout).ok()?)
    }

    /// Instantly reclaimable pages (free + speculative) in bytes, parsed from `vm_stat`.
    pub fn parse_vm_stat(text: &str) -> Option<u64> {
        let page_size = text.lines().find_map(|line| line.split("page size of").nth(1))
            .and_then(|rest| rest.split_whitespace().next())
            .and_then(|value| value.parse::<u64>().ok())?;
        let pages = |label: &str| -> Option<u64> {
            text.lines().find(|line| line.trim_start().starts_with(label))
                .and_then(|line| line.rsplit(':').next())
                .and_then(|value| value.trim().trim_end_matches('.').parse::<u64>().ok())
        };
        let free = pages("Pages free:")?;
        let speculative = pages("Pages speculative:").unwrap_or(0);
        Some(free.saturating_add(speculative).saturating_mul(page_size))
    }

    /// Try `/usr/sbin/purge` without elevation. Without root it usually exits 1 with
    /// "Operation not permitted", which we report honestly instead of hiding.
    pub fn system_purge() -> PurgeOutcome {
        let mut child = match Command::new("/usr/sbin/purge").stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn() {
            Ok(child) => child,
            Err(_) => return PurgeOutcome::Unavailable,
        };
        let deadline = Instant::now() + Duration::from_secs(8);
        loop {
            match child.try_wait() {
                Ok(Some(status)) => {
                    if status.success() { return PurgeOutcome::Completed; }
                    let mut stderr = String::new();
                    if let Some(mut pipe) = child.stderr.take() { let _ = pipe.read_to_string(&mut stderr); }
                    let lower = stderr.to_ascii_lowercase();
                    return if lower.contains("not permitted") || lower.contains("permission") || lower.contains("must be root") {
                        PurgeOutcome::PermissionDenied
                    } else {
                        PurgeOutcome::Failed
                    };
                }
                Ok(None) => {
                    if Instant::now() >= deadline {
                        let _ = child.kill();
                        let _ = child.wait();
                        return PurgeOutcome::TimedOut;
                    }
                    std::thread::sleep(Duration::from_millis(40));
                }
                Err(_) => return PurgeOutcome::Failed,
            }
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod platform {
    use super::PurgeOutcome;

    pub fn release_process_memory() -> u64 { 0 }
    pub fn available_bytes() -> Option<u64> { None }
    pub fn system_purge() -> PurgeOutcome { PurgeOutcome::Unavailable }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "macos")]
    #[test]
    fn vm_stat_parser_reads_page_size_and_free_pages() {
        let sample = "Mach Virtual Memory Statistics: (page size of 16384 bytes)\n\
Pages free:                                    32892.\n\
Pages active:                                 673499.\n\
Pages inactive:                               656697.\n\
Pages speculative:                             18763.\n";
        assert_eq!(platform::parse_vm_stat(sample), Some((32892 + 18763) * 16384));
        assert_eq!(platform::parse_vm_stat("no header"), None);
        assert_eq!(platform::parse_vm_stat("Mach Virtual Memory Statistics: (page size of 4096 bytes)\nPages free: 10."), Some(40960));
    }

    /// Opt-in because it invokes the system purge helper; never part of `npm run check`.
    #[cfg(target_os = "macos")]
    #[test]
    #[ignore = "runs /usr/sbin/purge"]
    fn relief_without_elevation_reports_measured_values() {
        let report = relieve_memory();
        assert!(report.before_available_bytes.is_some());
        assert!(report.after_available_bytes.is_some());
        assert!(report.released_bytes.is_some());
        // This process has no elevated helper, so the outcome must be truthful, not "completed".
        assert_eq!(report.purge, PurgeOutcome::PermissionDenied);
        eprintln!("memory relief: {report:?}");
    }
}
