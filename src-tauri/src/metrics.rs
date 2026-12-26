use crate::contract::{Snapshot, ThermalState};
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Copy, Default)]
pub struct Resource {
    pub cpu: Option<f32>,
    pub gpu: Option<f32>,
    pub memory: Option<f32>,
    pub disk: Option<f32>,
    pub net_down: Option<f64>,
    pub net_up: Option<f64>,
}

/// Low-frequency readings that do not come from sysinfo's hot path.
#[derive(Debug, Clone, Default)]
pub struct Ambient {
    pub device_temp_c: Option<f32>,
    pub thermal_state: Option<ThermalState>,
    pub fan_rpm_percent: Option<f32>,
    pub battery_percent: Option<f32>,
    pub charging: Option<bool>,
}

pub fn sample_resources_blocking() -> Resource {
    let mut monitor = sysinfo::System::new();
    monitor.refresh_memory();
    monitor.refresh_cpu_usage();
    std::thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL);
    monitor.refresh_cpu_usage();
    let memory = (monitor.used_memory() as f64 / monitor.total_memory().max(1) as f64 * 100.0) as f32;
    let disks = sysinfo::Disks::new_with_refreshed_list();
    let (available, total) = disks
        .list()
        .iter()
        .fold((0u64, 0u64), |(a, t), disk| (a.saturating_add(disk.available_space()), t.saturating_add(disk.total_space())));
    let (net_down, net_up) = network::sample();
    #[cfg(target_os = "macos")]
    let gpu = gpu::sample();
    #[cfg(not(target_os = "macos"))]
    let gpu = None;
    Resource {
        cpu: Some(monitor.global_cpu_usage().clamp(0.0, 100.0)),
        gpu,
        memory: Some(memory.clamp(0.0, 100.0)),
        disk: (total > 0).then(|| (available as f64 / total as f64 * 100.0) as f32),
        net_down,
        net_up,
    }
}

pub fn sample_resources() -> std::thread::JoinHandle<Resource> {
    std::thread::spawn(sample_resources_blocking)
}

/// Interface byte counters are cumulative; take the delta between consecutive
/// samples to get bytes per second. Skips loopback and initializes on the first
/// sample so a cold start never reports a fake spike.
mod network {
    use super::*;

    struct State { received: u64, transmitted: u64, at: Instant }
    static PREV: Mutex<Option<State>> = Mutex::new(None);

    pub fn sample() -> (Option<f64>, Option<f64>) {
        let networks = sysinfo::Networks::new_with_refreshed_list();
        let (mut received, mut transmitted) = (0u64, 0u64);
        for (name, net) in networks.iter() {
            if name.starts_with("lo") { continue; }
            received = received.saturating_add(net.total_received());
            transmitted = transmitted.saturating_add(net.total_transmitted());
        }
        let now = Instant::now();
        let mut guard = PREV.lock().unwrap_or_else(|p| p.into_inner());
        let result = match guard.as_ref() {
            Some(prev) => {
                let dt = now.duration_since(prev.at).as_secs_f64();
                if dt > 0.05 {
                    (Some(received.saturating_sub(prev.received) as f64 / dt),
                     Some(transmitted.saturating_sub(prev.transmitted) as f64 / dt))
                } else { (None, None) }
            }
            None => (None, None),
        };
        *guard = Some(State { received, transmitted, at: now });
        result
    }
}

/// macOS GPU utilization without sudo: subscribe to IOReport's `GPU Stats`
/// channel group once, diff consecutive samples, and take the active P-state
/// residency share of the `GPUPH` channel (states other than IDLE/DOWN/OFF/UNKNOWN).
/// Loaded dynamically from `/usr/lib/libIOReport.dylib`, which is not in the public SDK.
#[cfg(target_os = "macos")]
mod gpu {
    use super::*;
    use std::ffi::{c_char, c_int, c_long, c_void};

    type Ref = *const c_void;
    type MutRef = *mut c_void;
    const UTF8: u32 = 0x08000100;

    #[derive(Clone, Copy)]
    struct Fns {
        cf_string_create: unsafe extern "C" fn(*const c_void, *const c_char, u32) -> Ref,
        cf_string_get_cstring: unsafe extern "C" fn(Ref, *mut c_char, c_long, u32) -> u8,
        cf_release: unsafe extern "C" fn(Ref),
        cf_array_get_count: unsafe extern "C" fn(Ref) -> c_long,
        cf_array_get_value_at_index: unsafe extern "C" fn(Ref, c_long) -> Ref,
        cf_dict_get_value: unsafe extern "C" fn(Ref, Ref) -> Ref,
        cf_dict_create_mutable_copy: unsafe extern "C" fn(*const c_void, c_long, Ref) -> MutRef,
        copy_channels: unsafe extern "C" fn(Ref, Ref, u64, u64, u64) -> Ref,
        create_subscription: unsafe extern "C" fn(*const c_void, MutRef, *mut Ref, u64, *const c_void) -> Ref,
        create_samples: unsafe extern "C" fn(Ref, MutRef, *const c_void) -> Ref,
        create_samples_delta: unsafe extern "C" fn(Ref, Ref, *const c_void) -> Ref,
        channel_get_name: unsafe extern "C" fn(Ref) -> Ref,
        state_get_count: unsafe extern "C" fn(Ref) -> c_int,
        state_get_name: unsafe extern "C" fn(Ref, c_int) -> Ref,
        state_get_residency: unsafe extern "C" fn(Ref, c_int) -> i64,
    }

    struct Sampler {
        fns: Fns,
        subscription: Ref,
        channels: MutRef,
        prev: Option<Ref>,
    }
    // The sampler lives on the metrics thread and is guarded by STATE.
    unsafe impl Send for Sampler {}
    static STATE: Mutex<Option<Option<Sampler>>> = Mutex::new(None);

    extern "C" {
        fn dlopen(path: *const c_char, mode: c_int) -> *mut c_void;
        fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
    }
    const RTLD_LAZY: c_int = 1;

    unsafe fn sym<T: Copy>(handle: *mut c_void, name: &[u8]) -> Option<T> {
        let mut buf = name.to_vec();
        buf.push(0);
        let ptr = dlsym(handle, buf.as_ptr().cast());
        (!ptr.is_null()).then(|| std::mem::transmute_copy(&ptr))
    }

    fn init() -> Option<Sampler> {
        unsafe {
            let cf = dlopen(b"/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation\0".as_ptr().cast(), RTLD_LAZY);
            let ior = dlopen(b"/usr/lib/libIOReport.dylib\0".as_ptr().cast(), RTLD_LAZY);
            if cf.is_null() || ior.is_null() { return None; }
            let fns = Fns {
                cf_string_create: sym(cf, b"CFStringCreateWithCString")?,
                cf_string_get_cstring: sym(cf, b"CFStringGetCString")?,
                cf_release: sym(cf, b"CFRelease")?,
                cf_array_get_count: sym(cf, b"CFArrayGetCount")?,
                cf_array_get_value_at_index: sym(cf, b"CFArrayGetValueAtIndex")?,
                cf_dict_get_value: sym(cf, b"CFDictionaryGetValue")?,
                cf_dict_create_mutable_copy: sym(cf, b"CFDictionaryCreateMutableCopy")?,
                copy_channels: sym(ior, b"IOReportCopyChannelsInGroup")?,
                create_subscription: sym(ior, b"IOReportCreateSubscription")?,
                create_samples: sym(ior, b"IOReportCreateSamples")?,
                create_samples_delta: sym(ior, b"IOReportCreateSamplesDelta")?,
                channel_get_name: sym(ior, b"IOReportChannelGetChannelName")?,
                state_get_count: sym(ior, b"IOReportStateGetCount")?,
                state_get_name: sym(ior, b"IOReportStateGetNameForIndex")?,
                state_get_residency: sym(ior, b"IOReportStateGetResidency")?,
            };
            let group = (fns.cf_string_create)(std::ptr::null(), b"GPU Stats\0".as_ptr().cast(), UTF8);
            if group.is_null() { return None; }
            let channels_ref = (fns.copy_channels)(group, std::ptr::null(), 0, 0, 0);
            (fns.cf_release)(group);
            if channels_ref.is_null() { return None; }
            let channels = (fns.cf_dict_create_mutable_copy)(std::ptr::null(), 0, channels_ref);
            (fns.cf_release)(channels_ref);
            if channels.is_null() { return None; }
            let mut subbed: Ref = std::ptr::null();
            let subscription = (fns.create_subscription)(std::ptr::null(), channels, &mut subbed, 0, std::ptr::null());
            if subscription.is_null() {
                (fns.cf_release)(channels as Ref);
                return None;
            }
            Some(Sampler { fns, subscription, channels, prev: None })
        }
    }

    impl Sampler {
        fn cfstr(&self, text: &str) -> Ref {
            let mut buf = text.as_bytes().to_vec();
            buf.push(0);
            unsafe { (self.fns.cf_string_create)(std::ptr::null(), buf.as_ptr().cast(), UTF8) }
        }
        fn from_cfstr(&self, value: Ref) -> Option<String> {
            if value.is_null() { return None; }
            let mut buf = [0u8; 256];
            let ok = unsafe { (self.fns.cf_string_get_cstring)(value, buf.as_mut_ptr().cast(), buf.len() as c_long, UTF8) };
            if ok == 0 { return None; }
            let end = buf.iter().position(|b| *b == 0).unwrap_or(buf.len());
            Some(String::from_utf8_lossy(&buf[..end]).into_owned())
        }
        unsafe fn read_delta(&self, delta: Ref) -> Option<f32> {
            let key = self.cfstr("IOReportChannels");
            let arr = (self.fns.cf_dict_get_value)(delta, key);
            (self.fns.cf_release)(key);
            if arr.is_null() { return None; }
            let count = (self.fns.cf_array_get_count)(arr);
            for i in 0..count {
                let ch = (self.fns.cf_array_get_value_at_index)(arr, i);
                if ch.is_null() { continue; }
                if self.from_cfstr((self.fns.channel_get_name)(ch)).as_deref() != Some("GPUPH") { continue; }
                let states = (self.fns.state_get_count)(ch);
                if states <= 0 { continue; }
                let (mut total, mut active) = (0i64, 0i64);
                for j in 0..states {
                    let ns = (self.fns.state_get_residency)(ch, j);
                    if ns <= 0 { continue; }
                    total += ns;
                    let name = self.from_cfstr((self.fns.state_get_name)(ch, j)).unwrap_or_default().to_ascii_uppercase();
                    if !matches!(name.as_str(), "IDLE" | "DOWN" | "OFF" | "UNKNOWN" | "") { active += ns; }
                }
                if total > 0 { return Some((active as f64 / total as f64 * 100.0).clamp(0.0, 100.0) as f32); }
            }
            None
        }
    }

    pub fn sample() -> Option<f32> {
        let mut guard = STATE.lock().unwrap_or_else(|p| p.into_inner());
        if guard.is_none() { *guard = Some(init()); }
        let sampler = guard.as_mut()?.as_mut()?;
        unsafe {
            let curr = (sampler.fns.create_samples)(sampler.subscription, sampler.channels, std::ptr::null());
            if curr.is_null() { return None; }
            let reading = sampler.prev.and_then(|prev| {
                let delta = (sampler.fns.create_samples_delta)(prev, curr, std::ptr::null());
                if delta.is_null() { return None; }
                let value = sampler.read_delta(delta);
                (sampler.fns.cf_release)(delta);
                value
            });
            if let Some(prev) = sampler.prev { (sampler.fns.cf_release)(prev); }
            sampler.prev = Some(curr);
            reading
        }
    }
}

/// Cadence-aware cache: temperature/thermal every 10 s, battery every 30 s.
/// A failed probe yields `None`; the UI keeps its previous stage briefly and
/// then settles to unknown instead of turning a failure into a zero.
pub struct AmbientSampler {
    last_slow: Option<Instant>,
    last_battery: Option<Instant>,
    cached: Ambient,
}

impl AmbientSampler {
    pub fn new() -> Self { Self { last_slow: None, last_battery: None, cached: Ambient::default() } }

    pub fn force(&mut self) -> Ambient {
        self.last_slow = None;
        self.last_battery = None;
        self.tick()
    }

    pub fn tick(&mut self) -> Ambient {
        let now = Instant::now();
        if self.last_slow.map_or(true, |last| now.duration_since(last) >= Duration::from_secs(10)) {
            self.cached.device_temp_c = probe_temperature();
            self.cached.thermal_state = probe_thermal_state();
            self.cached.fan_rpm_percent = probe_fan_percent();
            self.last_slow = Some(now);
        }
        if self.last_battery.map_or(true, |last| now.duration_since(last) >= Duration::from_secs(30)) {
            let (percent, charging) = probe_battery();
            self.cached.battery_percent = percent;
            self.cached.charging = charging;
            self.last_battery = Some(now);
        }
        self.cached.clone()
    }
}

/// Keep a last good reading on a transient sampler error. Never turn an error into zero pressure.
pub fn apply_sample(snapshot: &mut Snapshot, result: &Resource, errors: Vec<String>) {
    if let Some(value) = result.cpu { snapshot.cpu_percent = Some(value); }
    if let Some(value) = result.gpu { snapshot.gpu_percent = Some(value); }
    if let Some(value) = result.memory { snapshot.memory_percent = Some(value); }
    if let Some(value) = result.disk { snapshot.disk_free_percent = Some(value); }
    if let Some(value) = result.net_down { snapshot.network_down_bps = Some(value); }
    if let Some(value) = result.net_up { snapshot.network_up_bps = Some(value); }
    let known = [
        ("cpu", snapshot.cpu_percent.is_some()),
        ("gpu", snapshot.gpu_percent.is_some()),
        ("memory", snapshot.memory_percent.is_some()),
        ("disk", snapshot.disk_free_percent.is_some()),
        ("battery", snapshot.battery_percent.is_some()),
        ("charging", snapshot.charging.is_some()),
        ("network", snapshot.network_down_bps.is_some() && snapshot.network_up_bps.is_some()),
    ];
    // Recovering with a new value clears the failure even when no old value existed.
    // Other failures stay visible until they recover as well.
    snapshot.errors.retain(|name| !known.iter().any(|(key, ok)| key == name && *ok));
    // A stale error passed by an old sampler must not re-add an already recovered reading.
    for error in errors {
        if !known.iter().any(|(key, ok)| key == &error && *ok) && !snapshot.errors.iter().any(|item| item == &error) { snapshot.errors.push(error); }
    }
    snapshot.errors.sort();
}

/// Apply temperature / thermal-state / battery / optional fan with field-level errors.
pub fn apply_ambient(snapshot: &mut Snapshot, ambient: &Ambient) {
    let mut set_error = |name: &str, ok: bool| {
        if ok {
            snapshot.errors.retain(|item| item != name);
        } else if !snapshot.errors.iter().any(|item| item == name) {
            snapshot.errors.push(name.to_owned());
            snapshot.errors.sort();
        }
    };
    match ambient.device_temp_c {
        Some(value) if value.is_finite() => snapshot.device_temp_c = Some(value),
        _ => {}
    }
    set_error("temperature", ambient.device_temp_c.is_some());
    if let Some(state) = ambient.thermal_state { snapshot.thermal_state = Some(state); }
    set_error("thermal-state", ambient.thermal_state.is_some());
    if let Some(value) = ambient.battery_percent { snapshot.battery_percent = Some(value); }
    set_error("battery", ambient.battery_percent.is_some());
    if let Some(value) = ambient.charging { snapshot.charging = Some(value); }
    set_error("charging", ambient.charging.is_some());
    if let Some(value) = ambient.fan_rpm_percent { snapshot.fan_rpm_percent = Some(value); }
    set_error("fan", ambient.fan_rpm_percent.is_some());
}

#[cfg(target_os = "linux")]
fn clamp_temp(value: f32) -> Option<f32> {
    (value.is_finite() && (-20.0..=130.0).contains(&value)).then_some(value)
}

#[cfg(target_os = "linux")]
fn read_trim(path: std::path::PathBuf) -> Option<String> {
    std::fs::read_to_string(path).ok().map(|text| text.trim().to_owned())
}

#[cfg(target_os = "linux")]
fn probe_temperature() -> Option<f32> {
    let mut best: Option<f32> = None;
    let mut consider = |raw: f32| {
        let celsius = raw / 1000.0;
        if let Some(value) = clamp_temp(celsius) {
            if value >= 0.0 && best.map_or(true, |current| value > current) { best = Some(value); }
        }
    };
    if let Ok(entries) = std::fs::read_dir("/sys/class/hwmon") {
        for entry in entries.flatten() {
            let dir = entry.path();
            let chip = read_trim(dir.join("name")).unwrap_or_default().to_lowercase();
            let known_chip = ["coretemp", "k10temp", "zenpower", "cpu_thermal", "soc_thermal", "x86_pkg_temp"]
                .iter().any(|name| chip.contains(name));
            let Ok(files) = std::fs::read_dir(&dir) else { continue };
            for file in files.flatten() {
                let name = file.file_name().to_string_lossy().to_string();
                if !(name.starts_with("temp") && name.ends_with("_input")) { continue; }
                let label = read_trim(dir.join(name.replace("_input", "_label"))).unwrap_or_default().to_lowercase();
                let trusted = known_chip || ["package", "tctl", "tdie", "cpu", "soc", "core"].iter().any(|word| label.contains(word));
                if !trusted { continue; }
                if let Some(value) = read_trim(file.path()).and_then(|text| text.parse::<f32>().ok()) { consider(value); }
            }
        }
    }
    if let Ok(entries) = std::fs::read_dir("/sys/class/thermal") {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if !name.starts_with("thermal_zone") { continue; }
            let dir = entry.path();
            let kind = read_trim(dir.join("type")).unwrap_or_default().to_lowercase();
            let trusted = ["x86_pkg_temp", "cpu", "soc", "package", "k10temp", "zenpower"].iter().any(|word| kind.contains(word));
            if !trusted { continue; }
            if let Some(value) = read_trim(dir.join("temp")).and_then(|text| text.parse::<f32>().ok()) { consider(value); }
        }
    }
    best
}

#[cfg(not(target_os = "linux"))]
fn probe_temperature() -> Option<f32> { None }

#[cfg(target_os = "macos")]
fn probe_thermal_state() -> Option<ThermalState> {
    use objc2_foundation::{NSProcessInfo, NSProcessInfoThermalState};
    let state = NSProcessInfo::processInfo().thermalState();
    if state == NSProcessInfoThermalState::Nominal { Some(ThermalState::Nominal) }
    else if state == NSProcessInfoThermalState::Fair { Some(ThermalState::Fair) }
    else if state == NSProcessInfoThermalState::Serious { Some(ThermalState::Serious) }
    else if state == NSProcessInfoThermalState::Critical { Some(ThermalState::Critical) }
    else { None }
}

#[cfg(not(target_os = "macos"))]
fn probe_thermal_state() -> Option<ThermalState> { None }

#[cfg(target_os = "linux")]
fn probe_fan_percent() -> Option<f32> {
    let entries = std::fs::read_dir("/sys/class/hwmon").ok()?;
    let mut best: Option<f32> = None;
    for entry in entries.flatten() {
        let dir = entry.path();
        let Ok(files) = std::fs::read_dir(&dir) else { continue };
        for file in files.flatten() {
            let name = file.file_name().to_string_lossy().to_string();
            if !(name.starts_with("fan") && name.ends_with("_input")) { continue; }
            let max_name = name.replace("_input", "_max");
            let Some(max) = read_trim(dir.join(max_name)).and_then(|text| text.parse::<f32>().ok()) else { continue };
            let Some(current) = read_trim(file.path()).and_then(|text| text.parse::<f32>().ok()) else { continue };
            if max > 0.0 && current.is_finite() {
                let percent = (current / max * 100.0).clamp(0.0, 100.0);
                if best.map_or(true, |value| percent > value) { best = Some(percent); }
            }
        }
    }
    best
}

#[cfg(not(target_os = "linux"))]
fn probe_fan_percent() -> Option<f32> { None }

#[cfg(target_os = "linux")]
fn probe_battery() -> (Option<f32>, Option<bool>) {
    let Ok(entries) = std::fs::read_dir("/sys/class/power_supply") else { return (None, None) };
    let mut percent: Option<f32> = None;
    let mut charging: Option<bool> = None;
    let mut plugged: Option<bool> = None;
    for entry in entries.flatten() {
        let dir = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let kind = read_trim(dir.join("type")).unwrap_or_default();
        if name.starts_with("BAT") || kind.eq_ignore_ascii_case("battery") {
            if let Some(value) = read_trim(dir.join("capacity")).and_then(|text| text.parse::<f32>().ok()) {
                if value.is_finite() { percent = Some(value.clamp(0.0, 100.0)); }
            }
            if let Some(status) = read_trim(dir.join("status")) {
                let lower = status.to_lowercase();
                charging = Some(lower == "charging" || lower == "full");
            }
        }
        if kind.eq_ignore_ascii_case("mains") || kind.eq_ignore_ascii_case("usb") {
            if let Some(online) = read_trim(dir.join("online")) {
                if online == "1" { plugged = Some(true); }
                else if plugged.is_none() { plugged = Some(false); }
            }
        }
    }
    if percent.is_none() { return (None, None); }
    let connected = match (plugged, charging) {
        (Some(true), _) => Some(true),
        (_, Some(true)) => Some(true),
        (Some(false), Some(value)) => Some(value),
        (None, value) => value,
    };
    (percent, connected)
}

/// Parse `pmset -g batt` output. The real percentage token carries a trailing semicolon
/// (`69%; charging; ...`), and the status word must be compared whole so `discharging`
/// never matches `charging`. Returns `(percent, on_ac)`; `(None, None)` when no battery.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn parse_pmset_batt(text: &str) -> (Option<f32>, Option<bool>) {
    let mut percent: Option<f32> = None;
    let mut status_text = String::new();
    for line in text.lines() {
        let mut segments = line.split(';');
        let Some(head) = segments.next() else { continue };
        let Some(token) = head.split_whitespace().find(|token| token.trim_end_matches(';').ends_with('%')) else { continue };
        let cleaned = token.trim_end_matches(';');
        let digits: String = cleaned.chars().take_while(|c| c.is_ascii_digit() || *c == '.').collect();
        if let Ok(value) = digits.parse::<f32>() {
            percent = Some(value.clamp(0.0, 100.0));
            status_text = segments.next().unwrap_or("").trim().to_lowercase();
        }
    }
    let Some(percent) = percent else { return (None, None) };
    // On battery pmset draws from 'Battery Power' and reports `discharging`; while plugged in it
    // either draws from 'AC Power' or reports `charging` / `charged` / `finishing charge`.
    let on_ac = text.contains("AC Power")
        || status_text == "charging" || status_text == "charged" || status_text.starts_with("finishing");
    (Some(percent), Some(on_ac))
}

#[cfg(target_os = "macos")]
fn probe_battery() -> (Option<f32>, Option<bool>) {
    let Ok(output) = std::process::Command::new("pmset").args(["-g", "batt"]).output() else { return (None, None) };
    if !output.status.success() { return (None, None); }
    parse_pmset_batt(&String::from_utf8_lossy(&output.stdout))
}

#[cfg(target_os = "windows")]
fn probe_battery() -> (Option<f32>, Option<bool>) {
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    let mut status: SYSTEM_POWER_STATUS = unsafe { std::mem::zeroed() };
    if unsafe { GetSystemPowerStatus(&mut status) }.is_err() { return (None, None); }
    // BatteryFlag 128 = no system battery; BatteryLifePercent 255 = unknown.
    if status.BatteryFlag & 128 != 0 || status.BatteryLifePercent == 255 { return (None, None); }
    let plugged = match status.ACLineStatus { 0 => Some(false), 1 => Some(true), _ => None };
    (Some(status.BatteryLifePercent as f32), plugged)
}

#[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
fn probe_battery() -> (Option<f32>, Option<bool>) { (None, None) }

#[cfg(test)]
mod tests {
    use super::*;
    use crate::contract::Platform;
    fn snapshot() -> Snapshot { Snapshot { revision: 0, sampled_at: String::new(), cpu_percent: None, gpu_percent: None, network_down_bps: None, network_up_bps: None, memory_percent: Some(40.), disk_free_percent: None, battery_percent: None, charging: None, device_temp_c: None, thermal_state: None, fan_rpm_percent: None, focus_minutes: 0, platform: Platform::current(), errors: vec![] } }
    #[test]
    fn unavailable_sampler_is_unknown_not_zero() {
        let mut s = snapshot();
        apply_sample(&mut s, &Resource::default(), vec!["cpu".into(), "battery".into()]);
        assert_eq!(s.cpu_percent, None);
        assert_eq!(s.gpu_percent, None);
        assert_eq!(s.network_down_bps, None);
        assert_eq!(s.memory_percent, Some(40.));
        assert_eq!(s.errors.len(), 2);
    }
    #[test]
    fn transient_error_preserves_last_reading_and_clears() {
        let mut s = snapshot();
        apply_sample(&mut s, &Resource { cpu: Some(21.), gpu: Some(12.), net_down: Some(1024.), net_up: Some(256.), ..Resource::default() }, vec!["cpu".into()]);
        apply_sample(&mut s, &Resource::default(), vec!["cpu".into()]);
        assert_eq!(s.cpu_percent, Some(21.));
        assert_eq!(s.gpu_percent, Some(12.));
        assert_eq!(s.network_down_bps, Some(1024.));
        assert_eq!(s.network_up_bps, Some(256.));
        apply_sample(&mut s, &Resource { cpu: Some(42.), ..Resource::default() }, vec!["cpu".into()]);
        assert_eq!(s.cpu_percent, Some(42.));
        assert!(s.errors.is_empty());
    }
    #[test]
    fn absent_ambient_values_are_unknown_with_field_errors() {
        let mut s = snapshot();
        apply_ambient(&mut s, &Ambient::default());
        assert_eq!(s.device_temp_c, None);
        assert_eq!(s.thermal_state, None);
        assert!(s.errors.contains(&"temperature".to_string()));
        assert!(s.errors.contains(&"thermal-state".to_string()));
        let mut good = Ambient::default();
        good.device_temp_c = Some(84.0);
        good.thermal_state = Some(ThermalState::Serious);
        good.battery_percent = Some(18.0);
        good.charging = Some(false);
        apply_ambient(&mut s, &good);
        assert_eq!(s.device_temp_c, Some(84.0));
        assert_eq!(s.thermal_state, Some(ThermalState::Serious));
        assert_eq!(s.battery_percent, Some(18.0));
        assert!(!s.errors.contains(&"temperature".to_string()));
    }
    #[test]
    fn parses_real_pmset_battery_output() {
        let charging = "Now drawing from 'AC Power'\n -InternalBattery-0 (id=36175971)\t69%; charging; (no estimate) present: true\n";
        assert_eq!(parse_pmset_batt(charging), (Some(69.0), Some(true)));
        let discharging = "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=36175971)\t42%; discharging; 4:12 remaining present: true\n";
        assert_eq!(parse_pmset_batt(discharging), (Some(42.0), Some(false)));
        let charged = "Now drawing from 'AC Power'\n -InternalBattery-0 (id=36175971)\t100%; charged; 0:00 remaining present: true\n";
        assert_eq!(parse_pmset_batt(charged), (Some(100.0), Some(true)));
        let desktop = "Now drawing from 'AC Power'\n";
        assert_eq!(parse_pmset_batt(desktop), (None, None));
    }
}
