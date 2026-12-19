//! Turns Roblox's data into HTML. Every piece of remote text goes through `esc`.

use crate::{Game, Sort, State};
use std::fmt::Write;

/// Cards rendered per shelf up front; the rest arrive as the shelf is scrolled.
pub const SHELF_PAGE: usize = 14;

const BACK: &str = "<svg viewBox=\"0 0 16 16\"><path d=\"M10 3 5 8l5 5\"/></svg>";
const NEXT: &str = "<svg viewBox=\"0 0 16 16\"><path d=\"m6 3 5 5-5 5\"/></svg>";
const DOWN: &str = "<svg viewBox=\"0 0 16 16\"><path d=\"m4 6 4 4 4-4\"/></svg>";
const UP: &str = "<svg viewBox=\"0 0 16 16\"><path d=\"m4 10 4-4 4 4\"/></svg>";
const MARK: &str = "<svg viewBox=\"0 0 16 16\"><path d=\"M4 2.500h8v11l-4-3-4 3z\"/></svg>";
const THUMB: &str = "<svg class=\"ic\" viewBox=\"0 0 16 16\"><path d=\"M2 7h2.500v7H2zM6 14V7l3-5.500c1.200 0 1.800.8 1.500 2L10 6h3c1 0 1.600.8 1.400 1.800l-1.100 4.800c-.2.9-.8 1.400-1.700 1.400z\"/></svg>";

pub fn esc(out: &mut String, s: &str) {
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(c),
        }
    }
}

/// 143792 -> 143.7K, rounding down.
pub fn compact(out: &mut String, n: u64) {
    let (div, unit) = match n {
        0..=999 => {
            let _ = write!(out, "{n}");
            return;
        }
        1_000..=999_999 => (1_000, 'K'),
        1_000_000..=999_999_999 => (1_000_000, 'M'),
        _ => (1_000_000_000, 'B'),
    };
    let tenths = n / (div / 10);
    let _ = write!(out, "{}", tenths / 10);
    if tenths % 10 != 0 {
        let _ = write!(out, ".{}", tenths % 10);
    }
    out.push(unit);
}

pub fn href(out: &mut String, g: &Game) {
    let _ = write!(out, "/games/{}/", g.place);
    let start = out.len();
    for c in g.name.chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c);
        } else if c != '\'' && out.len() > start && !out.ends_with('-') {
            out.push('-');
        }
    }
    while out.len() > start && out.ends_with('-') {
        out.pop();
    }
    if out.len() == start {
        out.push('-');
    }
}

fn src(out: &mut String, url: Option<&String>) {
    if let Some(u) = url {
        out.push_str(" src=\"");
        esc(out, u);
        out.push('"');
    }
}

fn stats(out: &mut String, g: &Game) {
    out.push_str("<span class=\"st\">");
    if let Some(p) = g.rating() {
        let _ = write!(out, "<span class=\"lk\" title=\"Rating\">{THUMB}{p}%</span>");
    }
    out.push_str("<span class=\"pl\" title=\"Playing now\"><i class=\"live\"></i>");
    compact(out, g.players);
    out.push_str("</span></span>");
}

/// The `game-*` names are not styled here: RoValra and similar extensions look
/// for them to attach their own buttons. Their bookmark sits top left, ours top right.
///
/// `i` drives the entrance stagger, `rank` is shown when the list is a ranking.
pub fn card(out: &mut String, st: &State, g: &Game, i: usize, rank: Option<usize>) {
    let _ = write!(out, "<div class=\"card game-card-container\" data-testid=\"game-tile\" data-tilt=\"1\" style=\"--i:{}\"><a class=\"game-card-link\" id=\"{}\" href=\"", i.min(12), g.uid);
    href(out, g);
    let _ = write!(out, "\"><span class=\"art game-card-thumb-container\"><img data-u=\"{}\" alt=\"\" decoding=\"async\"", g.uid);
    src(out, st.icons.get(&g.uid));
    out.push('>');
    if g.ad {
        out.push_str("<em class=\"ad\">Ad</em>");
    }
    out.push_str("</span><span class=\"nm game-card-name\">");
    if let Some(r) = rank {
        let _ = write!(out, "<b class=\"rk\">{r}</b>");
    }
    out.push_str("<span>");
    esc(out, &g.name);
    out.push_str("</span></span>");
    stats(out, g);
    out.push_str("</a>");
    if st.marks_on {
        let on = st.marks.iter().any(|m| m.uid == g.uid);
        let _ = write!(out, "<button type=\"button\" class=\"bm\" data-bm=\"{}\" aria-pressed=\"{on}\" aria-label=\"Bookmark ", g.uid);
        esc(out, &g.name);
        let _ = write!(out, "\">{MARK}</button>");
    }
    out.push_str("</div>");
}

fn hero(out: &mut String, st: &State, s: &Sort) {
    let _ = write!(out, "<section class=\"hero\" style=\"order:{};view-transition-name:bx-s-hero\"><div class=\"stage\">", st.order("hero"));
    for (i, g) in s.games.iter().take(5).enumerate() {
        let (on, hide) = if i == 0 { (" on", "") } else { ("", " tabindex=\"-1\" aria-hidden=\"true\"") };
        let _ = write!(out, "<a class=\"slide{on}\" data-slide=\"{i}\" data-tilt=\".28\"{hide} href=\"");
        href(out, g);
        let _ = write!(out, "\"><img class=\"wide\" data-w=\"{}\" alt=\"\"", g.uid);
        src(out, st.wide.get(&g.uid));
        let _ = write!(out, "><span class=\"cap\"><span class=\"k\">Number {} in ", i + 1);
        esc(out, &s.name);
        out.push_str("</span><strong>");
        esc(out, &g.name);
        let _ = write!(out, "</strong><span class=\"now\"><i class=\"live\"></i><b data-count=\"{}\">", g.players);
        compact(out, g.players);
        out.push_str("</b>&nbsp;playing now");
        if let Some(p) = g.rating() {
            let _ = write!(out, "<span class=\"sep\"></span>{p}% rating");
        }
        if !g.maturity.is_empty() {
            out.push_str("<span class=\"sep\"></span>");
            esc(out, &g.maturity);
        }
        out.push_str("</span></span></a>");
    }
    out.push_str("</div><ol class=\"podium\">");
    for (i, g) in s.games.iter().take(5).enumerate() {
        let on = if i == 0 { " on" } else { "" };
        let _ = write!(out, "<li style=\"--i:{i}\"><button type=\"button\" class=\"pod{on}\" data-tilt=\".35\" data-pod=\"{i}\"><b>{}</b><img data-u=\"{}\" alt=\"\"", i + 1, g.uid);
        src(out, st.icons.get(&g.uid));
        out.push_str("><span class=\"pn\"><span>");
        esc(out, &g.name);
        out.push_str("</span>");
        stats(out, g);
        out.push_str("</span></button></li>");
    }
    out.push_str("</ol></section>");
}

/// `id` names the section in the user's layout; `link` is its full page, if any.
fn shelf_open(out: &mut String, st: &State, id: &str, name: &str, info: &str, link: Option<usize>) {
    let _ = write!(out, "<section class=\"shelf rv\" data-shelf=\"");
    esc(out, id);
    let _ = write!(out, "\" style=\"order:{};view-transition-name:bx-s-", st.order(id));
    out.extend(id.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }));
    out.push_str("\"><header><h2>");
    esc(out, name);
    out.push_str("</h2>");
    if !info.is_empty() {
        out.push_str("<p>");
        esc(out, info);
        out.push_str("</p>");
    }
    if let Some(n) = link {
        out.push_str("<a class=\"all\" data-go data-tilt=\".3\" href=\"/charts/");
        esc(out, id);
        let _ = write!(out, "\">See all {n}</a>");
    }
    let _ = write!(out, "<button type=\"button\" class=\"ar\" data-dir=\"-1\" data-tilt=\".5\" aria-label=\"Scroll back\" disabled>{BACK}</button><button type=\"button\" class=\"ar\" data-dir=\"1\" data-tilt=\".5\" aria-label=\"Scroll forward\">{NEXT}</button></header><div class=\"rail\">");
}

pub fn marks(out: &mut String, st: &State) {
    if !st.marks_on || st.hidden("marks") {
        return;
    }
    shelf_open(out, st, "marks", "Bookmarks", "", None);
    for (i, g) in st.marks.iter().enumerate() {
        card(out, st, g, i, None);
    }
    if st.marks.is_empty() {
        let _ = write!(out, "<p class=\"none\">Nothing saved yet. Press {MARK} on any game to keep it here. Bookmarks stay in this browser and never touch your Roblox favorites.</p>");
    }
    out.push_str("</div></section>");
}

fn filters(out: &mut String, st: &State) {
    for f in &st.filters {
        let now = f.options.iter().find(|o| o.0 == f.selected).map_or("All", |o| &o.1);
        out.push_str("<div class=\"menu\" data-filter=\"");
        esc(out, &f.kind);
        out.push_str("\"><button type=\"button\" class=\"mb\" data-tilt=\".3\" aria-haspopup=\"true\" aria-expanded=\"false\"><small>");
        esc(out, &f.name);
        out.push_str("</small>");
        esc(out, now);
        let _ = write!(out, "{DOWN}</button><div class=\"ml\" inert>");
        for (i, (id, name)) in f.options.iter().enumerate() {
            let _ = write!(out, "<button type=\"button\" style=\"--i:{}\" data-opt=\"", i.min(10));
            esc(out, id);
            out.push('"');
            if *id == f.selected {
                out.push_str(" aria-current=\"true\"");
            }
            out.push('>');
            esc(out, name);
            out.push_str("</button>");
        }
        out.push_str("</div></div>");
    }
}

fn featured(st: &State) -> Option<&Sort> {
    st.sorts.iter().find(|s| s.games.len() >= 5)
}

pub fn hero_ids(out: &mut String, st: &State) {
    if let (Some(s), false) = (featured(st), st.hidden("hero")) {
        let ids: Vec<_> = s.games.iter().take(5).map(|g| g.uid.to_string()).collect();
        out.push_str(&ids.join(","));
    }
}

pub fn charts(out: &mut String, st: &State) {
    out.push_str("<div class=\"head\"><h1>Charts</h1><div class=\"filters games-list-header\">");
    filters(out, st);
    out.push_str("<button type=\"button\" class=\"mb\" data-tilt=\".3\" data-customize>Customize</button></div></div><div id=\"bx-shelves\">");
    marks(out, st);
    if let (Some(s), false) = (featured(st), st.hidden("hero")) {
        hero(out, st, s);
    }
    shelves(out, st, 0);
    out.push_str("</div><div id=\"bx-more\"></div>");
}

pub fn shelves(out: &mut String, st: &State, from: usize) {
    for s in st.sorts.iter().skip(from).filter(|s| !st.hidden(&s.id)) {
        shelf_open(out, st, &s.id, &s.name, &s.info, Some(s.games.len()));
        for (i, g) in s.games.iter().take(SHELF_PAGE).enumerate() {
            card(out, st, g, i, Some(i + 1));
        }
        out.push_str("</div></section>");
    }
}

pub fn shelf_more(out: &mut String, st: &State, id: &str, from: usize) {
    if let Some(s) = st.sorts.iter().find(|s| s.id == id) {
        for (i, g) in s.games.iter().enumerate().skip(from).take(SHELF_PAGE) {
            card(out, st, g, i - from, Some(i + 1));
        }
    }
}

/// The list of home sections, in the user's order, with move and show controls.
pub fn customize(out: &mut String, st: &State) {
    let mut all: Vec<(&str, &str)> = Vec::new();
    if st.marks_on {
        all.push(("marks", "Bookmarks"));
    }
    all.push(("hero", "Featured top five"));
    all.extend(st.sorts.iter().map(|s| (s.id.as_str(), s.name.as_str())));
    all.sort_by_key(|(id, _)| st.order(id));
    let last = all.len() - 1;
    for (i, (id, name)) in all.iter().enumerate() {
        let shown = !st.hidden(id);
        out.push_str("<li data-sec=\"");
        esc(out, id);
        let _ = write!(out, "\" style=\"--i:{i};view-transition-name:bx-c-");
        out.extend(id.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }));
        out.push_str("\"><label class=\"sw\"><input type=\"checkbox\"");
        out.push_str(if shown { " checked" } else { "" });
        out.push_str("><i></i><span>");
        esc(out, name);
        out.push_str("</span></label>");
        for (dir, off, label, icon) in [("-1", i == 0, "up", UP), ("1", i == last, "down", DOWN)] {
            let off = if off { " disabled" } else { "" };
            let _ = write!(out, "<button type=\"button\" class=\"ar\" data-move=\"{dir}\" data-tilt=\".5\" aria-label=\"Move ");
            esc(out, name);
            let _ = write!(out, " {label}\"{off}>{icon}</button>");
        }
        out.push_str("</li>");
    }
}

pub fn chart(out: &mut String, st: &State) {
    let Some(s) = &st.single else { return };
    let _ = write!(out, "<div class=\"head\"><a class=\"bk\" data-go data-tilt=\".4\" href=\"/charts\">{BACK}Charts</a><h1>");
    esc(out, &s.name);
    out.push_str("</h1>");
    if !s.info.is_empty() {
        out.push_str("<p>");
        esc(out, &s.info);
        out.push_str("</p>");
    }
    out.push_str("</div><div class=\"grid\">");
    for (i, g) in s.games.iter().enumerate() {
        card(out, st, g, i, Some(i + 1));
    }
    out.push_str("</div>");
}

pub fn search(out: &mut String, st: &State, from: usize) {
    if from == 0 {
        out.push_str("<div class=\"head\"><h1>Results for <q>");
        esc(out, &st.query);
        out.push_str("</q></h1><nav class=\"tabs\"><a aria-current=\"page\">Experiences</a>");
        let mut q = String::new();
        for b in st.query.bytes() {
            if b.is_ascii_alphanumeric() {
                q.push(b as char);
            } else {
                let _ = write!(q, "%{b:02X}");
            }
        }
        for (label, base) in [
            ("People", "/search/users?keyword="),
            ("Marketplace", "/catalog?CatalogContext=1&amp;keyword="),
            ("Communities", "/search/communities?keyword="),
        ] {
            let _ = write!(out, "<a data-tilt=\".3\" href=\"{base}{q}\">{label}</a>");
        }
        out.push_str("</nav></div>");
        if st.found.is_empty() {
            out.push_str("<p class=\"none\">No experiences match that search. Try fewer or different words.</p>");
            return;
        }
        out.push_str("<div class=\"grid\">");
    }
    for (i, g) in st.found.iter().enumerate().skip(from) {
        card(out, st, g, i - from, None);
    }
    if from == 0 {
        out.push_str("</div><div id=\"bx-more\"></div>");
    }
}

pub fn skeleton(out: &mut String, hero: bool) {
    out.push_str("<div class=\"sk\" aria-hidden=\"true\"><i class=\"s h\"></i>");
    if hero {
        out.push_str("<div class=\"hero\"><i class=\"s stage\"></i><div class=\"podium\">");
        out.push_str(&"<i class=\"s pod\"></i>".repeat(5));
        out.push_str("</div></div>");
    }
    out.push_str("<div class=\"grid\">");
    for i in 0..18 {
        let _ = write!(out, "<i class=\"s c\" style=\"--i:{i}\"></i>");
    }
    out.push_str("</div></div>");
}

pub fn account(out: &mut String, st: &State) {
    let Some((id, name)) = &st.user else {
        out.push_str("<a class=\"btn ghost\" data-tilt=\".4\" href=\"/login\">Log In</a><a class=\"btn\" data-tilt=\".4\" href=\"/account/signupredir\">Sign Up</a>");
        return;
    };
    let _ = write!(out, "<div class=\"menu right\"><button type=\"button\" class=\"mb me\" data-tilt=\".3\" aria-haspopup=\"true\" aria-expanded=\"false\"><img data-h=\"{id}\" alt=\"\"><span>");
    esc(out, name);
    let _ = write!(out, "</span>{DOWN}</button><div class=\"ml\" inert>");
    let links = [
        ("Roblox home", "/home?bx=off".to_owned()),
        ("Profile", format!("/users/{id}/profile")),
        ("Friends", "/users/friends".to_owned()),
        ("Messages", "/my/messages/".to_owned()),
        ("Avatar", "/my/avatar".to_owned()),
        ("Inventory", format!("/users/{id}/inventory")),
        ("Communities", "/my/communities".to_owned()),
        ("Roblox settings", "/my/account".to_owned()),
    ];
    for (i, (label, url)) in links.iter().enumerate() {
        let _ = write!(out, "<a style=\"--i:{i}\" href=\"{url}\">{label}</a>");
    }
    out.push_str("</div></div>");
}
