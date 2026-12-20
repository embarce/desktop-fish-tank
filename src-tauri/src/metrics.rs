use crate::contract::Snapshot;

#[derive(Debug)]
pub struct Resource {
    pub cpu: Option<f32>,
    pub memory: Option<f32>,
    pub disk: Option<f32>,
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
    Resource {
        cpu: Some(monitor.global_cpu_usage().clamp(0.0, 100.0)),
        memory: Some(memory.clamp(0.0, 100.0)),
        disk: (total > 0).then(|| (available as f64 / total as f64 * 100.0) as f32),
    }
}

pub fn sample_resources() -> std::thread::JoinHandle<Resource> {
    std::thread::spawn(sample_resources_blocking)
}

/// Keep a last good reading on a transient sampler error. Never turn an error into zero pressure.
pub fn apply_sample(snapshot: &mut Snapshot, result: &Resource, errors: Vec<String>) {
    let mut known = vec![("cpu", result.cpu.is_some())];
    for (value, field) in [(result.cpu, 0), (result.memory, 1), (result.disk, 2)] {
        if let Some(value) = value {
            match field {
                0 => snapshot.cpu_percent = Some(value),
                1 => snapshot.memory_percent = Some(value),
                _ => snapshot.disk_free_percent = Some(value),
            }
        }
    }
    known.extend([
        ("memory", snapshot.memory_percent.is_some()), ("disk", snapshot.disk_free_percent.is_some()),
        ("battery", snapshot.battery_percent.is_some()), ("charging", snapshot.charging.is_some()),
    ]);
    // Recovering with a new value clears the failure even when no old value existed.
    // Other failures stay visible until they recover as well.
    snapshot.errors.retain(|name| !known.iter().any(|(key, ok)| key == name && *ok));
    // A stale error passed by an old sampler must not re-add an already recovered reading.
    for error in errors {
        if !known.iter().any(|(key, ok)| key == &error && *ok) && !snapshot.errors.iter().any(|item| item == &error) { snapshot.errors.push(error); }
    }
    snapshot.errors.sort();
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::contract::Platform;
    fn snapshot() -> Snapshot { Snapshot { revision: 0, sampled_at: String::new(), cpu_percent: None, memory_percent: Some(40.), disk_free_percent: None, battery_percent: None, charging: None, focus_minutes: 0, platform: Platform::current(), errors: vec![] } }
    #[test]
    fn unavailable_sampler_is_unknown_not_zero() {
        let mut s = snapshot();
        apply_sample(&mut s, &Resource { cpu: None, memory: None, disk: None }, vec!["cpu".into(), "battery".into()]);
        assert_eq!(s.cpu_percent, None);
        assert_eq!(s.memory_percent, Some(40.));
        assert_eq!(s.errors.len(), 2);
    }
    #[test]
    fn transient_error_preserves_last_reading_and_clears() {
        let mut s = snapshot();
        apply_sample(&mut s, &Resource { cpu: Some(21.), memory: None, disk: None }, vec!["cpu".into()]);
        apply_sample(&mut s, &Resource { cpu: None, memory: None, disk: None }, vec!["cpu".into()]);
        assert_eq!(s.cpu_percent, Some(21.));
        apply_sample(&mut s, &Resource { cpu: Some(42.), memory: None, disk: None }, vec!["cpu".into()]);
        assert_eq!(s.cpu_percent, Some(42.));
        assert!(s.errors.is_empty());
    }
}

