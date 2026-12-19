//! Themes: four colors and a roundness in, a complete readable palette out.
//!
//! Themes are shared between strangers, so nothing here passes text through to
//! CSS. Colors are parsed to numbers and written back; anything else is refused.

use crate::json::Json;
use std::fmt::Write;

#[derive(Clone, Copy)]
struct Rgb([f64; 3]);

impl Rgb {
    fn read(s: &str) -> Option<Rgb> {
        let h = s.strip_prefix('#')?;
        if h.len() != 6 || !h.bytes().all(|b| b.is_ascii_hexdigit()) {
            return None;
        }
        let c = |i: usize| u8::from_str_radix(&h[i..i + 2], 16).ok().map(f64::from);
        Some(Rgb([c(0)?, c(2)?, c(4)?]))
    }
    fn hex(self) -> String {
        let [r, g, b] = self.0.map(|v| v.round().clamp(0.0, 255.0) as u8);
        format!("#{r:02x}{g:02x}{b:02x}")
    }
    fn mix(self, to: Rgb, t: f64) -> Rgb {
        let mut o = self.0;
        for i in 0..3 {
            o[i] += (to.0[i] - o[i]) * t;
        }
        Rgb(o)
    }
    /// Relative luminance as WCAG defines it.
    fn light(self) -> f64 {
        let [r, g, b] = self.0.map(|v| {
            let v = v / 255.0;
            if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
        });
        0.2126 * r + 0.7152 * g + 0.0722 * b
    }
}

/// WCAG contrast ratio, from 1 to 21.
fn contrast(a: Rgb, b: Rgb) -> f64 {
    let (a, b) = (a.light(), b.light());
    (a.max(b) + 0.05) / (a.min(b) + 0.05)
}

/// Moves `c` toward `to` only as far as needed to be readable on every ground.
fn readable(c: Rgb, to: Rgb, grounds: &[Rgb]) -> Rgb {
    (0..=20)
        .map(|i| c.mix(to, i as f64 / 20.0))
        .find(|c| grounds.iter().all(|g| contrast(*c, *g) >= 4.5))
        .unwrap_or(to)
}

/// A display name: printable, trimmed and short.
fn label(j: &Json, max: usize, fallback: &str) -> String {
    let s: String = j.str().chars().filter(|c| !c.is_control() && !"\"\\<>".contains(*c)).take(max).collect();
    let s = s.trim();
    if s.is_empty() { fallback.to_owned() } else { s.to_owned() }
}

/// Writes the cleaned theme as JSON on the first line, then `name \t value`
/// lines: `--bx-*` CSS variables, the color scheme, and the text contrast.
pub fn build(out: &mut String, j: &Json) -> Option<()> {
    let color = |k: &str| Rgb::read(j.get(k).str());
    let (bg, panel, text, accent) = (color("bg")?, color("panel")?, color("text")?, color("accent")?);
    let round = match j.get("round") {
        Json::Num(n) => n.clamp(0.0, 200.0).round(),
        _ => 100.0,
    };
    let dark = bg.light() < 0.18;
    let raised = panel.mix(text, 0.07);
    let line = panel.mix(text, 0.16);
    let dim = readable(bg.mix(text, 0.66), text, &[bg, raised]);
    let ink = readable(accent, text, &[bg, panel]);
    let (black, white) = (Rgb([16.0; 3]), Rgb([255.0; 3]));
    let on = if contrast(accent, black) >= contrast(accent, white) { black } else { white };

    let _ = writeln!(
        out,
        "{{\"name\":\"{}\",\"author\":\"{}\",\"bg\":\"{}\",\"panel\":\"{}\",\"text\":\"{}\",\"accent\":\"{}\",\"round\":{round}}}",
        label(j.get("name"), 40, "Untitled"),
        label(j.get("author"), 30, ""),
        bg.hex(),
        panel.hex(),
        text.hex(),
        accent.hex(),
    );
    for (name, c) in [
        ("bg", bg),
        ("1", panel),
        ("2", raised),
        ("line", line),
        ("tx", text),
        ("dim", dim),
        ("ac", accent),
        ("ink", ink),
        ("on", on),
        ("live", if dark { Rgb([74.0, 214.0, 138.0]) } else { Rgb([18.0, 130.0, 72.0]) }),
    ] {
        let _ = writeln!(out, "--bx-{name}\t{}", c.hex());
    }
    let _ = writeln!(out, "--bx-r\t{}", round / 100.0);
    let _ = writeln!(out, "scheme\t{}", if dark { "dark" } else { "light" });
    let _ = write!(out, "contrast\t{:.1}", contrast(text, bg).min(contrast(text, panel)));
    Some(())
}
