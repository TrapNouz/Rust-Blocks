//! Spring physics for everything that follows the pointer.
//!
//! Each slot owns four springs. JS binds an element to a slot, forwards pointer
//! events, calls `step` once per frame and reads positions straight from memory.

pub const SLOTS: usize = 96;
pub const CH: usize = 4; // tilt-x (deg), tilt-y (deg), scale, lift (px)

const STEP: f32 = 1.0 / 240.0;
const REST: [f32; CH] = [0.0, 0.0, 1.0, 0.0];
const EPS: [f32; CH] = [0.01, 0.01, 0.0004, 0.02];

#[derive(Clone, Copy, PartialEq)]
enum Use {
    Free,
    Tilt { held: bool, pressed: bool, strength: f32 },
    /// Channel 0 travels to a target: scroll offsets and counting numbers.
    Glide,
}

pub struct Motion {
    pub pos: [f32; SLOTS * CH],
    vel: [f32; SLOTS * CH],
    goal: [f32; SLOTS * CH],
    uses: [Use; SLOTS],
}

impl Motion {
    pub const fn new() -> Self {
        Motion {
            pos: [0.0; SLOTS * CH],
            vel: [0.0; SLOTS * CH],
            goal: [0.0; SLOTS * CH],
            uses: [Use::Free; SLOTS],
        }
    }

    fn claim(&mut self, u: Use, rest: [f32; CH]) -> i32 {
        let Some(s) = self.uses.iter().position(|u| *u == Use::Free) else { return -1 };
        self.uses[s] = u;
        for c in 0..CH {
            self.pos[s * CH + c] = rest[c];
            self.goal[s * CH + c] = rest[c];
            self.vel[s * CH + c] = 0.0;
        }
        s as i32
    }

    pub fn tilt(&mut self, strength: f32) -> i32 {
        self.claim(Use::Tilt { held: true, pressed: false, strength }, REST)
    }

    /// `x`, `y` are the pointer position inside the element, from -1 to 1.
    pub fn pointer(&mut self, s: usize, x: f32, y: f32) {
        let Some(Use::Tilt { held, pressed, strength }) = self.uses.get_mut(s) else { return };
        *held = true;
        let (k, down) = (*strength, *pressed);
        let g = &mut self.goal[s * CH..s * CH + CH];
        g[0] = -y.clamp(-1.0, 1.0) * 9.0 * k;
        g[1] = x.clamp(-1.0, 1.0) * 9.0 * k;
        (g[2], g[3]) = pose(k, down);
    }

    pub fn press(&mut self, s: usize, down: bool) {
        let Some(Use::Tilt { pressed, strength, .. }) = self.uses.get_mut(s) else { return };
        *pressed = down;
        let i = s * CH;
        (self.goal[i + 2], self.goal[i + 3]) = pose(*strength, down);
        if !down {
            self.vel[i + 2] += 1.4; // pop back past rest
        }
    }

    pub fn leave(&mut self, s: usize) {
        let Some(Use::Tilt { held, pressed, .. }) = self.uses.get_mut(s) else { return };
        *held = false;
        *pressed = false;
        self.goal[s * CH..s * CH + CH].copy_from_slice(&REST);
    }

    pub fn glide(&mut self, from: f32, to: f32) -> i32 {
        let s = self.claim(Use::Glide, [from, 0.0, 0.0, 0.0]);
        if s >= 0 {
            self.goal[s as usize * CH] = to;
        }
        s
    }

    pub fn free(&mut self, s: usize) {
        if let Some(u) = self.uses.get_mut(s) {
            *u = Use::Free;
        }
    }

    /// Advance all springs; returns how many slots are still moving.
    /// A slot that has come to rest with nothing holding it frees itself.
    pub fn step(&mut self, dt: f32) -> u32 {
        let n = (dt.clamp(0.001, 0.05) / STEP).round().max(1.0) as u32;
        let mut live = 0;
        for s in 0..SLOTS {
            let (stiff, damp, held) = match self.uses[s] {
                Use::Free => continue,
                Use::Tilt { held, .. } => (260.0, 19.0, held),
                Use::Glide => (95.0, 19.5, false),
            };
            let glide = self.uses[s] == Use::Glide;
            let mut still = true;
            for c in 0..CH {
                let i = s * CH + c;
                let (mut x, mut v, g) = (self.pos[i], self.vel[i], self.goal[i]);
                for _ in 0..n {
                    v += (stiff * (g - x) - damp * v) * STEP;
                    x += v * STEP;
                }
                // Glides cover hundreds of pixels, so half a pixel is at rest.
                let eps = if glide { 0.4 } else { EPS[c] };
                if (g - x).abs() < eps && v.abs() < eps * 20.0 {
                    x = g;
                    v = 0.0;
                } else {
                    still = false;
                }
                self.pos[i] = x;
                self.vel[i] = v;
            }
            if !still {
                live += 1;
            } else if !held {
                self.uses[s] = Use::Free;
            }
        }
        live
    }

    pub fn in_use(&self, s: usize) -> bool {
        self.uses.get(s).is_some_and(|u| *u != Use::Free)
    }
}

/// Scale and lift for a hovered or pressed element.
fn pose(k: f32, down: bool) -> (f32, f32) {
    if down {
        (1.0 - 0.07 * k.max(0.5), 0.0)
    } else {
        (1.0 + 0.035 * k, -5.0 * k)
    }
}
