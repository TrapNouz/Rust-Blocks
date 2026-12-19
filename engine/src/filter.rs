//! Decides which requests are pure telemetry and can be dropped.
//!
//! Deliberately NOT listed: PerimeterX / Arkose (bot checks that sign-in needs),
//! `metrics.roblox.com/v1/thumbnails` (read by the thumbnail loader) and anything
//! under `apis.roblox.com` (shared with real features).

pub fn is_tracker(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://").or_else(|| url.strip_prefix("http://")) else {
        return false;
    };
    let (host, path) = rest.split_once('/').unwrap_or((rest, ""));
    let host = host.split(':').next().unwrap_or("");
    let under = |d: &str| host == d || host.strip_suffix(d).is_some_and(|p| p.ends_with('.'));

    [
        "ecsv2.roblox.com",
        "ingest.sentry.io",
        "ingest.us.sentry.io",
        "google-analytics.com",
        "googletagmanager.com",
        "scorecardresearch.com",
        "doubleclick.net",
        "analytics.tiktok.com",
        "sc-static.net",
        "tr.snapchat.com",
    ]
    .iter()
    .any(|d| under(d))
        || (host == "metrics.roblox.com" && path.starts_with("v1/csp/"))
}
