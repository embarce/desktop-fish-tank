//! Weather source layer (Open-Meteo, key-free). Pure parsing/normalisation functions
//! plus the blocking HTTP fetches; the caller owns caching and decisions.
//!
//! Precedence when classifying a reading:
//!   storm > snow > rain > fog > wind (dry & windy only) > cloudy > clear > unknown
//! Precipitation always wins over wind, and an unrecognised code with no supporting
//! fields becomes `unknown` rather than being guessed as wind.
use serde::{Deserialize, Serialize};
use std::time::Duration;

/// How long a cached reading stays trusted (6 hours).
pub const FRESH_SECS: u64 = 6 * 3600;
/// Wind speed threshold (km/h) that turns dry weather into `wind`.
pub const WIND_SPEED_KMH: f64 = 30.0;
/// Wind gust threshold (km/h) that turns dry weather into `wind`.
pub const WIND_GUST_KMH: f64 = 42.0;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WeatherPlace {
    pub name: String,
    pub admin1: String,
    pub country: String,
    pub latitude: f64,
    pub longitude: f64,
}

impl Default for WeatherPlace {
    fn default() -> Self {
        Self { name: String::new(), admin1: String::new(), country: String::new(), latitude: 0.0, longitude: 0.0 }
    }
}

/// Normalised weather state shared with the front end. `kind` is one of
/// `clear | cloudy | rain | fog | snow | wind | storm | unknown`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WeatherState {
    pub kind: String,
    pub intensity: f64,
    pub is_day: bool,
    pub temperature_c: Option<f64>,
    pub place: Option<WeatherPlace>,
    /// Unix seconds of the successful fetch; 0 when never fetched.
    #[serde(default)]
    pub fetched_at_secs: u64,
}

impl Default for WeatherState {
    fn default() -> Self {
        Self { kind: "unknown".into(), intensity: 0.0, is_day: true, temperature_c: None, place: None, fetched_at_secs: 0 }
    }
}

/// Map a WMO weather code plus supporting observations to the tank's coarse kind.
pub fn normalize_weather_code(code: u64, precipitation: f64, wind_speed: f64, wind_gusts: f64) -> &'static str {
    let wet_code = matches!(code, 51..=67 | 71..=77 | 80..=86 | 95..=99);
    let wet = wet_code || precipitation > 0.0;
    let windy = wind_speed >= WIND_SPEED_KMH || wind_gusts >= WIND_GUST_KMH;
    match code {
        95..=99 => "storm",
        71..=77 | 85 | 86 => "snow",
        51..=67 | 80..=82 => "rain",
        45 | 48 => "fog",
        0 | 1 | 2 | 3 => if windy { "wind" } else if code <= 1 { "clear" } else { "cloudy" },
        _ => {
            if wet { "rain" }
            else if windy { "wind" }
            else { "unknown" }
        }
    }
}

fn intensity_for(kind: &str, precipitation: f64, wind_speed: f64) -> f64 {
    let value = match kind {
        "rain" | "snow" => 0.4 + precipitation.clamp(0.0, 6.0) * 0.1,
        "wind" => 0.5 + (wind_speed - WIND_SPEED_KMH).clamp(0.0, 40.0) / 80.0,
        "storm" => 1.0,
        "unknown" => 0.0,
        _ => 0.7,
    };
    (value.clamp(0.0, 1.0) * 1000.0).round() / 1000.0
}

/// Build a state from the `current` object of an Open-Meteo forecast response.
pub fn state_from_current(place: Option<WeatherPlace>, current: &serde_json::Value, fetched_at_secs: u64) -> Option<WeatherState> {
    let code = current.get("weather_code")?.as_u64()?;
    let precipitation = current.get("precipitation").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let wind_speed = current.get("wind_speed_10m").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let wind_gusts = current.get("wind_gusts_10m").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let kind = normalize_weather_code(code, precipitation, wind_speed, wind_gusts);
    let is_day = current.get("is_day").and_then(|v| v.as_u64()).map(|v| v != 0).unwrap_or(true);
    Some(WeatherState {
        kind: kind.into(),
        intensity: intensity_for(kind, precipitation, wind_speed),
        is_day,
        temperature_c: current.get("temperature_2m").and_then(|v| v.as_f64()),
        place,
        fetched_at_secs,
    })
}

/// Parse geocoding candidates (up to five), keeping only usable rows.
pub fn parse_places(geo: &serde_json::Value) -> Vec<WeatherPlace> {
    let mut out = Vec::new();
    let Some(rows) = geo.get("results").and_then(|v| v.as_array()) else { return out; };
    for row in rows {
        let (Some(lat), Some(lon)) = (row.get("latitude").and_then(|v| v.as_f64()), row.get("longitude").and_then(|v| v.as_f64())) else { continue; };
        if !(-90.0..=90.0).contains(&lat) || !(-180.0..=180.0).contains(&lon) { continue; }
        let name = row.get("name").and_then(|v| v.as_str()).unwrap_or("").chars().take(36).collect::<String>();
        if name.is_empty() { continue; }
        out.push(WeatherPlace {
            name,
            admin1: row.get("admin1").and_then(|v| v.as_str()).unwrap_or("").chars().take(36).collect(),
            country: row.get("country").and_then(|v| v.as_str()).unwrap_or("").chars().take(36).collect(),
            latitude: lat,
            longitude: lon,
        });
        if out.len() >= 5 { break; }
    }
    out
}

/// Cached readings older than six hours (or never fetched) are treated as unknown.
pub fn fresh_kind(state: &WeatherState, now_secs: u64) -> String {
    if state.fetched_at_secs == 0 || now_secs.saturating_sub(state.fetched_at_secs) > FRESH_SECS {
        "unknown".into()
    } else {
        state.kind.clone()
    }
}

/// Apply the six-hour freshness rule to a state before handing it to the UI.
pub fn with_freshness(state: WeatherState, now_secs: u64) -> WeatherState {
    let kind = fresh_kind(&state, now_secs);
    if kind == state.kind { state } else { WeatherState { kind, intensity: 0.0, ..state } }
}

fn agent() -> ureq::Agent {
    ureq::config::Config::builder().timeout_global(Some(Duration::from_secs(7))).build().into()
}

fn clean_query(query: &str) -> String {
    query.chars().filter(|c| c.is_alphanumeric() || c.is_whitespace() || *c == '-' || *c == ',').take(48).collect()
}

pub fn geocode(query: &str) -> Result<Vec<WeatherPlace>, String> {
    let trimmed = clean_query(query).trim().to_string();
    if trimmed.is_empty() { return Err("先填写城市".into()); }
    let endpoint = format!(
        "https://geocoding-api.open-meteo.com/v1/search?name={}&count=5&language=zh&format=json",
        urlencoding::encode(&trimmed)
    );
    let body = agent().get(&endpoint).call().map_err(|_| "城市查询失败")?
        .body_mut().with_config().limit(128 * 1024).read_to_vec().map_err(|_| "城市数据不可读")?;
    let geo: serde_json::Value = serde_json::from_slice(&body).map_err(|_| "城市数据不可读")?;
    let places = parse_places(&geo);
    if places.is_empty() { return Err("没有找到这个城市，换一个写法试试".into()); }
    Ok(places)
}

pub fn fetch_state(place: &WeatherPlace, transport: ureq::Agent, now_secs: u64) -> Result<WeatherState, String> {
    let endpoint = format!(
        "https://api.open-meteo.com/v1/forecast?latitude={}&longitude={}&current=temperature_2m,weather_code,is_day,precipitation,cloud_cover,relative_humidity_2m,wind_speed_10m,wind_gusts_10m&timezone=auto&forecast_days=1",
        place.latitude.clamp(-90.0, 90.0), place.longitude.clamp(-180.0, 180.0)
    );
    let body = transport.get(&endpoint).call().map_err(|_| "天气查询失败")?
        .body_mut().with_config().limit(128 * 1024).read_to_vec().map_err(|_| "天气数据不可读")?;
    let weather: serde_json::Value = serde_json::from_slice(&body).map_err(|_| "天气数据不可读")?;
    let current = weather.get("current").ok_or("天气数据缺少当前读数")?;
    state_from_current(Some(place.clone()), current, now_secs).ok_or_else(|| "缺少天气编码".to_string())
}

/// Fetch a fresh reading for an explicit place (blocking; call from a worker thread).
pub fn fetch_place(place: &WeatherPlace) -> Result<WeatherState, String> {
    let now_secs = chrono::Utc::now().timestamp().max(0) as u64;
    fetch_state(place, agent(), now_secs)
}

/// Human hint line, e.g. "杭州 · 22°C". Precise places carry their coordinates in
/// `admin1` (e.g. "30.25°N, 120.17°E") and show them in parentheses.
pub fn hint_line(state: &WeatherState) -> String {
    let name = state.place.as_ref().map(|p| {
        if p.admin1.contains('°') { format!("{}（{}）", p.name, p.admin1) } else { p.name.clone() }
    }).unwrap_or_default();
    match state.temperature_c {
        Some(t) => format!("{name} · {t:.0}°C"),
        None => name,
    }
}

/// Parse an ipwho.is response into a coarse city-level place.
/// Returns None when the service reports failure or lacks usable coordinates.
pub fn parse_ipwho_place(value: &serde_json::Value) -> Option<WeatherPlace> {
    if value.get("success").and_then(|v| v.as_bool()) == Some(false) { return None; }
    let lat = value.get("latitude").and_then(|v| v.as_f64())?;
    let lon = value.get("longitude").and_then(|v| v.as_f64())?;
    if !(-90.0..=90.0).contains(&lat) || !(-180.0..=180.0).contains(&lon) { return None; }
    let text = |key: &str| value.get(key).and_then(|v| v.as_str()).unwrap_or("").trim().chars().take(36).collect::<String>();
    let city = text("city");
    let region = text("region");
    let country = text("country");
    let name = if city.is_empty() { region.clone() } else { city };
    if name.is_empty() { return None; }
    Some(WeatherPlace { name, admin1: region, country, latitude: lat, longitude: lon })
}

/// Parse an ipinfo.io response (`loc` is "lat,lon").
pub fn parse_ipinfo_place(value: &serde_json::Value) -> Option<WeatherPlace> {
    let loc = value.get("loc").and_then(|v| v.as_str())?;
    let (lat_text, lon_text) = loc.split_once(',')?;
    let lat: f64 = lat_text.trim().parse().ok()?;
    let lon: f64 = lon_text.trim().parse().ok()?;
    if !lat.is_finite() || !lon.is_finite() || !(-90.0..=90.0).contains(&lat) || !(-180.0..=180.0).contains(&lon) { return None; }
    let text = |key: &str| value.get(key).and_then(|v| v.as_str()).unwrap_or("").trim().chars().take(36).collect::<String>();
    let city = text("city");
    let region = text("region");
    let country = text("country");
    let name = if city.is_empty() { region.clone() } else { city };
    if name.is_empty() { return None; }
    Some(WeatherPlace { name, admin1: region, country, latitude: lat, longitude: lon })
}

fn read_json(url: &str, limit: usize) -> Result<serde_json::Value, String> {
    let mut response = agent().get(url).call().map_err(|_| "网络不通".to_string())?;
    let body = response.body_mut().with_config().limit(limit as u64).read_to_vec().map_err(|_| "IP 定位数据不可读".to_string())?;
    serde_json::from_slice(&body).map_err(|_| "IP 定位数据不可读".to_string())
}

/// Best-effort localized labels: keep the IP coordinates but ask Open-Meteo for the
/// Chinese city name when it matches the same area (e.g. Guangzhou → 广州).
fn localize_place(place: WeatherPlace) -> WeatherPlace {
    if place.name.is_empty() { return place; }
    let Ok(places) = geocode(&place.name) else { return place; };
    let Some(found) = places.into_iter().find(|candidate| {
        (candidate.latitude - place.latitude).abs() < 0.8 && (candidate.longitude - place.longitude).abs() < 0.8
    }) else { return place; };
    WeatherPlace { name: found.name, admin1: found.admin1, country: found.country, ..place }
}

/// Coarse city-level lookup from the caller's public IP. Sends the IP to ipwho.is first,
/// then ipinfo.io if that fails; never precise, callers should still let the user correct it.
pub fn ip_locate() -> Result<WeatherPlace, String> {
    let place = read_json("https://ipwho.is/", 64 * 1024).ok().and_then(|v| parse_ipwho_place(&v))
        .or_else(|| read_json("https://ipinfo.io/json", 64 * 1024).ok().and_then(|v| parse_ipinfo_place(&v)))
        .ok_or_else(|| "IP 定位失败，请手动填写城市".to_string())?;
    Ok(localize_place(place))
}

/// Map a normalised kind onto the legacy contract enum. Unknown maps to None.
pub fn contract_weather(kind: &str) -> Option<crate::contract::Weather> {
    use crate::contract::Weather::*;
    match kind {
        "clear" => Some(Clear),
        "cloudy" => Some(Cloudy),
        "rain" => Some(Rain),
        "fog" => Some(Fog),
        "snow" => Some(Snow),
        "wind" => Some(Wind),
        "storm" => Some(Storm),
        "unknown" => Some(Unknown),
        _ => Some(Unknown),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn current(code: u64, extra: &str) -> serde_json::Value {
        serde_json::from_str(&format!("{{\"weather_code\":{code}{extra}}}")).unwrap()
    }

    #[test]
    fn wet_weather_beats_wind_and_unknown_stays_unknown() {
        // Rain with a gale behind it is still rain.
        assert_eq!(normalize_weather_code(61, 2.0, 55.0, 70.0), "rain");
        // Dry code with strong wind becomes wind.
        assert_eq!(normalize_weather_code(0, 0.0, 31.0, 0.0), "wind");
        assert_eq!(normalize_weather_code(2, 0.0, 10.0, 43.0), "wind");
        assert_eq!(normalize_weather_code(0, 0.0, 29.9, 41.9), "clear");
        // Unrecognised code with no supporting field is unknown, never wind.
        assert_eq!(normalize_weather_code(777, 0.0, 0.0, 0.0), "unknown");
        // Thunder, snow, fog and cloud remain distinct.
        assert_eq!(normalize_weather_code(96, 0.0, 0.0, 0.0), "storm");
        assert_eq!(normalize_weather_code(73, 0.0, 0.0, 0.0), "snow");
        assert_eq!(normalize_weather_code(45, 0.0, 50.0, 60.0), "fog");
        assert_eq!(normalize_weather_code(3, 0.0, 0.0, 0.0), "cloudy");
    }

    #[test]
    fn parses_current_reading_with_missing_fields_tolerated() {
        let state = state_from_current(None, &current(61, ",\"is_day\":0,\"temperature_2m\":18.4,\"precipitation\":3.2,\"wind_speed_10m\":12.0"), 1000).unwrap();
        assert_eq!(state.kind, "rain");
        assert!(!state.is_day);
        assert_eq!(state.temperature_c, Some(18.4));
        assert!(state.intensity > 0.4 && state.intensity <= 1.0);
        assert_eq!(state.fetched_at_secs, 1000);
        // A truncated current object without weather_code yields nothing.
        assert!(state_from_current(None, &serde_json::json!({"temperature_2m": 20.0}), 1000).is_none());
        // Unknown code without observations stays unknown with zero intensity.
        let unknown = state_from_current(None, &current(12345, ""), 10).unwrap();
        assert_eq!(unknown.kind, "unknown");
        assert_eq!(unknown.intensity, 0.0);
        assert!(unknown.is_day);
    }

    #[test]
    fn parses_up_to_five_geocoding_candidates_and_skips_bad_rows() {
        let geo = serde_json::json!({"results": [
            {"name": "朝阳", "admin1": "北京", "country": "中国", "latitude": 39.9, "longitude": 116.4},
            {"name": "朝阳", "admin1": "辽宁", "country": "中国", "latitude": 41.5, "longitude": 120.4},
            {"name": "", "latitude": 1.0, "longitude": 1.0},
            {"name": "bad", "latitude": 999.0, "longitude": 1.0},
            {"name": "A", "latitude": 1.0, "longitude": 2.0},
            {"name": "B", "latitude": 1.0, "longitude": 2.0},
            {"name": "C", "latitude": 1.0, "longitude": 2.0},
            {"name": "D", "latitude": 1.0, "longitude": 2.0}
        ]});
        let places = parse_places(&geo);
        assert_eq!(places.len(), 5);
        assert_eq!(places[0].name, "朝阳");
        assert_eq!(places[1].admin1, "辽宁");
        assert!(parse_places(&serde_json::json!({})).is_empty());
    }

    #[test]
    fn six_hour_rule_turns_stale_or_never_fetched_into_unknown() {
        let state = WeatherState { kind: "rain".into(), intensity: 0.8, is_day: true, temperature_c: Some(12.0), place: None, fetched_at_secs: 10_000 };
        assert_eq!(fresh_kind(&state, 10_000 + FRESH_SECS), "rain");
        assert_eq!(fresh_kind(&state, 10_000 + FRESH_SECS + 1), "unknown");
        assert_eq!(with_freshness(state.clone(), 10_000 + FRESH_SECS + 1).kind, "unknown");
        assert_eq!(with_freshness(state, 10_000 + 60).intensity, 0.8);
        assert_eq!(fresh_kind(&WeatherState::default(), 99), "unknown");
    }

    #[test]
    fn hint_and_contract_mapping() {
        let place = WeatherPlace { name: "杭州".into(), admin1: "浙江".into(), country: "中国".into(), latitude: 30.2, longitude: 120.1 };
        let state = WeatherState { kind: "clear".into(), intensity: 0.7, is_day: true, temperature_c: Some(22.4), place: Some(place), fetched_at_secs: 1 };
        assert_eq!(hint_line(&state), "杭州 · 22°C");
        assert_eq!(contract_weather("clear"), Some(crate::contract::Weather::Clear));
        assert_eq!(contract_weather("unknown"), Some(crate::contract::Weather::Unknown));
        assert_eq!(contract_weather("storm"), Some(crate::contract::Weather::Storm));
        // Precise places keep their coordinate label visible in the hint line.
        let precise = WeatherPlace { name: "当前位置".into(), admin1: "30.25°N, 120.17°E".into(), country: "".into(), latitude: 30.25, longitude: 120.17 };
        let state = WeatherState { kind: "rain".into(), intensity: 0.8, is_day: true, temperature_c: Some(18.0), place: Some(precise), fetched_at_secs: 1 };
        assert_eq!(hint_line(&state), "当前位置（30.25°N, 120.17°E） · 18°C");
    }

    #[test]
    fn parses_ipwho_and_ipinfo_responses_into_city_places() {
        let ipwho = serde_json::json!({
            "success": true, "city": "Guangzhou", "region": "Guangdong Sheng", "country": "China",
            "latitude": 23.1166689, "longitude": 113.2518369
        });
        let place = parse_ipwho_place(&ipwho).unwrap();
        assert_eq!(place.name, "Guangzhou");
        assert_eq!(place.admin1, "Guangdong Sheng");
        assert_eq!(place.country, "China");
        assert!((place.latitude - 23.1166689).abs() < 1e-6);
        // Region is the fallback name when the city is missing.
        let region_only = serde_json::json!({"success": true, "region": "Tibet", "latitude": 29.65, "longitude": 91.1});
        assert_eq!(parse_ipwho_place(&region_only).unwrap().name, "Tibet");
        // Failed lookups, empty names and out-of-range coordinates are rejected.
        assert!(parse_ipwho_place(&serde_json::json!({"success": false, "city": "Nowhere", "latitude": 1.0, "longitude": 2.0})).is_none());
        assert!(parse_ipwho_place(&serde_json::json!({"success": true, "latitude": 1.0, "longitude": 2.0})).is_none());
        assert!(parse_ipwho_place(&serde_json::json!({"success": true, "city": "Bad", "latitude": 91.0, "longitude": 2.0})).is_none());

        let ipinfo = serde_json::json!({"city": "Guangzhou", "region": "Guangdong", "country": "CN", "loc": "23.1167,113.2500"});
        let place = parse_ipinfo_place(&ipinfo).unwrap();
        assert_eq!(place.name, "Guangzhou");
        assert_eq!(place.admin1, "Guangdong");
        assert!((place.longitude - 113.25).abs() < 1e-6);
        assert!(parse_ipinfo_place(&serde_json::json!({"city": "X", "loc": "not-a-loc"})).is_none());
        assert!(parse_ipinfo_place(&serde_json::json!({"city": "X", "loc": "23.0"})).is_none());
        assert!(parse_ipinfo_place(&serde_json::json!({"loc": "23.0,113.0"})).is_none());
    }
}
