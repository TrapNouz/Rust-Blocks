//! Rust Blocks engine: data parsing, page rendering, bookmarks, home layout,
//! spring physics and the tracker filter.
//!
//! The ABI is plain integers and one shared buffer in each direction, so no
//! binding generator is needed. JS writes UTF-8 to `input(len)` and reads the
//! reply from `out_ptr()` / `out_len()`.

mod filter;
mod json;
mod motion;
mod render;
mod theme;

use json::Json;
use motion::Motion;
use std::cell::UnsafeCell;
use std::collections::HashMap;
use std::fmt::Write;

pub struct Game {
    uid: u64,
    place: u64,
    name: String,
    players: u64,
    up: u64,
    down: u64,
    ad: bool,
    maturity: String,
}

impl Game {
    fn read(j: &Json) -> Option<Game> {
        let g = Game {
            uid: j.get("universeId").u64(),
            place: j.get("rootPlaceId").u64(),
            name: j.get("name").str().to_owned(),
            players: j.get("playerCount").u64(),
            up: j.get("totalUpVotes").u64(),
            down: j.get("totalDownVotes").u64(),
            ad: j.get("isSponsored").bool(),
            maturity: j.get("ageRecommendationDisplayName").str().to_owned(),
        };
        (g.uid != 0 && g.place != 0 && !g.name.is_empty()).then_some(g)
    }
    fn rating(&self) -> Option<u64> {
        let all = self.up + self.down;
        (all > 0).then(|| self.up * 100 / all)
    }
    /// Only what a bookmark needs to survive: live numbers are fetched again.
    fn save(&self, out: &mut String) {
        let _ = write!(out, "{{\"universeId\":{},\"rootPlaceId\":{},\"name\":\"", self.uid, self.place);
        for c in self.name.chars() {
            match c {
                '"' | '\\' => {
                    out.push('\\');
                    out.push(c);
                }
                c if (c as u32) < 0x20 => {
                    let _ = write!(out, "\\u{:04x}", c as u32);
                }
                c => out.push(c),
            }
        }
        out.push_str("\"}");
    }
}

pub struct Sort {
    id: String,
    name: String,
    info: String,
    games: Vec<Game>,
}

impl Sort {
    fn read(j: &Json) -> Option<Sort> {
        let games: Vec<_> = j.get("games").items().iter().filter_map(Game::read).collect();
        (!games.is_empty()).then(|| Sort {
            id: j.get("sortId").str().to_owned(),
            name: j.get("sortDisplayName").str().to_owned(),
            info: j.get("topicLayoutData").get("infoText").str().to_owned(),
            games,
        })
    }
}

pub struct Filter {
    kind: String,
    name: String,
    selected: String,
    options: Vec<(String, String)>,
}

#[derive(Default)]
pub struct State {
    sorts: Vec<Sort>,
    filters: Vec<Filter>,
    single: Option<Sort>,
    found: Vec<Game>,
    query: String,
    icons: HashMap<u64, String>,
    wide: HashMap<u64, String>,
    user: Option<(u64, String)>,
    marks_on: bool,
    marks: Vec<Game>,
    /// Section id and whether it is hidden, in the user's order.
    layout: Vec<(String, bool)>,
}

impl State {
    pub fn hidden(&self, id: &str) -> bool {
        self.layout.iter().any(|(l, hide)| l == id && *hide)
    }
    /// Sections the user has placed come first, in that order; the rest follow
    /// in Roblox's order.
    pub fn order(&self, id: &str) -> usize {
        if let Some(i) = self.layout.iter().position(|(l, _)| l == id) {
            return i;
        }
        500 + match id {
            "marks" => 0,
            "hero" => 1,
            _ => 2 + self.sorts.iter().position(|s| s.id == id).unwrap_or(400),
        }
    }
    fn find(&self, uid: u64) -> Option<&Game> {
        self.sorts
            .iter()
            .chain(&self.single)
            .flat_map(|s| &s.games)
            .chain(&self.found)
            .find(|g| g.uid == uid)
    }
}

struct Engine {
    st: State,
    input: Vec<u8>,
    out: String,
}

struct Shared<T>(UnsafeCell<T>);
// SAFETY: wasm32-unknown-unknown without threads has exactly one thread, and no
// export calls back into JS, so two borrows can never overlap.
unsafe impl<T> Sync for Shared<T> {}

static ENGINE: Shared<Option<Engine>> = Shared(UnsafeCell::new(None));
static MOTION: Shared<Motion> = Shared(UnsafeCell::new(Motion::new()));

fn engine() -> &'static mut Engine {
    // SAFETY: see `Shared`.
    unsafe { &mut *ENGINE.0.get() }.get_or_insert_with(|| Engine {
        st: State::default(),
        input: Vec::new(),
        out: String::new(),
    })
}
fn motion() -> &'static mut Motion {
    // SAFETY: see `Shared`.
    unsafe { &mut *MOTION.0.get() }
}

impl Engine {
    fn text(&self) -> &str {
        std::str::from_utf8(&self.input).unwrap_or("")
    }
    fn render(&mut self, f: impl FnOnce(&mut String, &State)) {
        self.out.clear();
        f(&mut self.out, &self.st);
    }
    fn save_marks(&mut self) {
        self.render(|o, st| {
            o.push('[');
            for (i, g) in st.marks.iter().enumerate() {
                if i > 0 {
                    o.push(',');
                }
                g.save(o);
            }
            o.push(']');
        })
    }
}

// ---- shared buffers ----

#[no_mangle]
pub extern "C" fn input(len: usize) -> *mut u8 {
    let e = engine();
    e.input.clear();
    e.input.resize(len, 0);
    e.input.as_mut_ptr()
}
#[no_mangle]
pub extern "C" fn out_ptr() -> *const u8 {
    engine().out.as_ptr()
}
#[no_mangle]
pub extern "C" fn out_len() -> usize {
    engine().out.len()
}

// ---- data in ----

/// Loads a page of charts. Returns the number of charts now held, or -1 if the
/// reply was not usable. The token for the next page is left in the output.
#[no_mangle]
pub extern "C" fn load_sorts(append: u32) -> i32 {
    let e = engine();
    e.out.clear();
    let Some(j) = json::parse(e.text()) else { return -1 };
    let Json::Arr(list) = j.get("sorts") else { return -1 };
    if append == 0 {
        e.st.sorts.clear();
        e.st.filters.clear();
    }
    for s in list {
        for f in s.get("filters").items() {
            let options = f.get("filterOptions").items().iter();
            e.st.filters.push(Filter {
                kind: f.get("filterType").str().to_owned(),
                name: f.get("filterDisplayName").str().to_owned(),
                selected: f.get("selectedOptionId").str().to_owned(),
                options: options
                    .map(|o| (o.get("optionId").str().to_owned(), o.get("optionDisplayName").str().to_owned()))
                    .collect(),
            });
        }
        if let Some(s) = Sort::read(s) {
            if !e.st.sorts.iter().any(|h| h.id == s.id) {
                e.st.sorts.push(s);
            }
        }
    }
    e.out.push_str(j.get("nextSortsPageToken").str());
    e.st.sorts.len() as i32
}

#[no_mangle]
pub extern "C" fn load_chart() -> i32 {
    let e = engine();
    e.st.single = json::parse(e.text()).as_ref().and_then(Sort::read);
    e.st.single.as_ref().map_or(-1, |s| s.games.len() as i32)
}

#[no_mangle]
pub extern "C" fn set_query() {
    let e = engine();
    e.st.query = e.text().to_owned();
    e.st.found.clear();
}

/// Adds a page of search results; the next page token is left in the output.
#[no_mangle]
pub extern "C" fn load_search() -> i32 {
    let e = engine();
    e.out.clear();
    let Some(j) = json::parse(e.text()) else { return -1 };
    let Json::Arr(groups) = j.get("searchResults") else { return -1 };
    for g in groups.iter().filter(|g| g.get("contentGroupType").str() == "Game") {
        for g in g.get("contents").items().iter().filter_map(Game::read) {
            if !e.st.found.iter().any(|h| h.uid == g.uid) {
                e.st.found.push(g);
            }
        }
    }
    e.out.push_str(j.get("nextPageToken").str());
    e.st.found.len() as i32
}

/// Reads a thumbnail reply and writes `id \t url` lines for JS to apply.
/// `kind`: 0 = square game icons, 1 = wide game art, 2 = user headshots.
#[no_mangle]
pub extern "C" fn load_images(kind: u32) -> i32 {
    let e = engine();
    e.out.clear();
    let Some(j) = json::parse(e.text()) else { return -1 };
    let mut n = 0;
    for d in j.get("data").items() {
        let (id, img) = if kind == 1 {
            (d.get("universeId").u64(), d.get("thumbnails").items().first().unwrap_or(&Json::Null))
        } else {
            (d.get("targetId").u64(), d)
        };
        let url = img.get("imageUrl").str();
        if id == 0 || !url.starts_with("https://") || url.contains(['\t', '\n']) {
            continue;
        }
        let _ = writeln!(e.out, "{id}\t{url}");
        match kind {
            0 => drop(e.st.icons.insert(id, url.to_owned())),
            1 => drop(e.st.wide.insert(id, url.to_owned())),
            _ => {} // user ids must not mix with game ids
        }
        n += 1;
    }
    n
}

#[no_mangle]
pub extern "C" fn load_user() {
    let e = engine();
    e.st.user = json::parse(e.text()).and_then(|j| {
        let id = j.get("id").u64();
        (id != 0).then(|| (id, j.get("displayName").str().to_owned()))
    });
}

// ---- bookmarks ----

#[no_mangle]
pub extern "C" fn marks_enable(on: u32) {
    engine().st.marks_on = on == 1;
}

/// Replaces the bookmarks, keeping live numbers already fetched for them.
#[no_mangle]
pub extern "C" fn load_marks() -> i32 {
    let e = engine();
    let Some(Json::Arr(list)) = json::parse(e.text()) else { return -1 };
    let old = std::mem::take(&mut e.st.marks);
    for mut g in list.iter().filter_map(Game::read) {
        if let Some(o) = old.iter().find(|o| o.uid == g.uid) {
            (g.players, g.up, g.down) = (o.players, o.up, o.down);
        }
        e.st.marks.push(g);
    }
    e.st.marks.len() as i32
}

/// Adds or removes a game. Returns 1 if it is now bookmarked, 0 if it was
/// removed, -1 if unknown. The list to store is left in the output.
#[no_mangle]
pub extern "C" fn toggle_mark(uid: f64) -> i32 {
    let e = engine();
    let uid = uid as u64;
    let now = if let Some(i) = e.st.marks.iter().position(|m| m.uid == uid) {
        e.st.marks.remove(i);
        0
    } else if let Some(g) = e.st.find(uid) {
        let g = Game { name: g.name.clone(), maturity: String::new(), ad: false, ..*g };
        e.st.marks.insert(0, g);
        1
    } else {
        return -1;
    };
    e.save_marks();
    now
}

/// Same, for a game page, where the input holds one game as JSON.
#[no_mangle]
pub extern "C" fn toggle_mark_input() -> i32 {
    let e = engine();
    let Some(g) = json::parse(e.text()).as_ref().and_then(Game::read) else { return -1 };
    let now = if let Some(i) = e.st.marks.iter().position(|m| m.uid == g.uid) {
        e.st.marks.remove(i);
        0
    } else {
        e.st.marks.insert(0, g);
        1
    };
    e.save_marks();
    now
}

#[no_mangle]
pub extern "C" fn is_marked(uid: f64) -> u32 {
    engine().st.marks.iter().any(|m| m.uid == uid as u64) as u32
}

#[no_mangle]
pub extern "C" fn mark_ids() {
    engine().render(|o, st| {
        let ids: Vec<_> = st.marks.iter().map(|g| g.uid.to_string()).collect();
        o.push_str(&ids.join(","));
    })
}

/// Merges replies from the game-details and votes endpoints into the bookmarks.
#[no_mangle]
pub extern "C" fn refresh_marks() {
    let e = engine();
    let Some(j) = json::parse(e.text()) else { return };
    for d in j.get("data").items() {
        let id = d.get("id").u64();
        let Some(g) = e.st.marks.iter_mut().find(|g| g.uid == id) else { continue };
        if let Json::Num(_) = d.get("playing") {
            g.players = d.get("playing").u64();
        }
        if let Json::Num(_) = d.get("upVotes") {
            g.up = d.get("upVotes").u64();
            g.down = d.get("downVotes").u64();
        }
        if !d.get("name").str().is_empty() {
            g.name = d.get("name").str().to_owned();
        }
    }
}

// ---- home layout ----

/// Input: section ids separated by newlines, with a leading `-` when hidden.
#[no_mangle]
pub extern "C" fn set_layout() {
    let e = engine();
    e.st.layout = e
        .text()
        .lines()
        .filter(|l| !l.is_empty())
        .map(|l| l.strip_prefix('-').map_or((l.to_owned(), false), |id| (id.to_owned(), true)))
        .collect();
}

// ---- pages out ----

#[no_mangle]
pub extern "C" fn page_charts() {
    engine().render(render::charts)
}
#[no_mangle]
pub extern "C" fn page_marks() {
    engine().render(render::marks)
}
#[no_mangle]
pub extern "C" fn page_customize() {
    engine().render(render::customize)
}
#[no_mangle]
pub extern "C" fn page_shelves(from: usize) {
    engine().render(|o, s| render::shelves(o, s, from))
}
/// Input: the chart id.
#[no_mangle]
pub extern "C" fn page_shelf_more(from: usize) {
    let id = engine().text().to_owned();
    engine().render(|o, s| render::shelf_more(o, s, &id, from))
}
#[no_mangle]
pub extern "C" fn page_chart() {
    engine().render(render::chart)
}
#[no_mangle]
pub extern "C" fn page_search(from: usize) {
    engine().render(|o, s| render::search(o, s, from))
}
#[no_mangle]
pub extern "C" fn page_skeleton(hero: u32) {
    engine().render(|o, _| render::skeleton(o, hero == 1))
}
#[no_mangle]
pub extern "C" fn page_account() {
    engine().render(render::account)
}
#[no_mangle]
pub extern "C" fn hero_ids() {
    engine().render(render::hero_ids)
}
#[no_mangle]
pub extern "C" fn format_count(n: f64) {
    engine().render(|o, _| render::compact(o, n.max(0.0) as u64))
}

// ---- themes ----

/// Input: a theme as JSON. Returns 1 with the palette in the output, or 0.
#[no_mangle]
pub extern "C" fn read_theme() -> u32 {
    let e = engine();
    e.out.clear();
    json::parse(e.text()).and_then(|j| theme::build(&mut e.out, &j)).is_some() as u32
}

// ---- tracker filter ----

#[no_mangle]
pub extern "C" fn is_tracker() -> u32 {
    filter::is_tracker(engine().text()) as u32
}

// ---- motion ----

#[no_mangle]
pub extern "C" fn motion_pos() -> *const f32 {
    motion().pos.as_ptr()
}
#[no_mangle]
pub extern "C" fn motion_tilt(strength: f32) -> i32 {
    motion().tilt(strength)
}
#[no_mangle]
pub extern "C" fn motion_pointer(s: usize, x: f32, y: f32) {
    motion().pointer(s, x, y)
}
#[no_mangle]
pub extern "C" fn motion_press(s: usize, down: u32) {
    motion().press(s, down == 1)
}
#[no_mangle]
pub extern "C" fn motion_leave(s: usize) {
    motion().leave(s)
}
#[no_mangle]
pub extern "C" fn motion_glide(from: f32, to: f32) -> i32 {
    motion().glide(from, to)
}
#[no_mangle]
pub extern "C" fn motion_free(s: usize) {
    motion().free(s)
}
#[no_mangle]
pub extern "C" fn motion_step(dt: f32) -> u32 {
    motion().step(dt)
}
#[no_mangle]
pub extern "C" fn motion_in_use(s: usize) -> u32 {
    motion().in_use(s) as u32
}
