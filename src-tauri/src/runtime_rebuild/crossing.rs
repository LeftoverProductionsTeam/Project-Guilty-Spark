//! Sampled, on-foot progress for one private CE rehearsal. Start fresh on each launch.
//! Trace format: Forerunner port/linux/game/network_test.c, network_test_log_players.

type Point = [f32; 3];

#[derive(Debug, Clone, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Progress {
    pub(super) started: bool,
    pub(super) reached_other_side: bool,
    pub(super) returned: bool,
    pub(super) last_position: Option<Point>,
    #[serde(skip)]
    tick: u32,
    #[serde(skip)]
    deaths: u32,
    #[serde(skip)]
    along: f32,
    #[serde(skip)]
    interior: bool,
}

fn live(row: &str) -> Option<(Point, u32)> {
    let (player, stats) = row.strip_prefix("player 0: (")?.split_once(" | ")?;
    if player.contains(" player ") || player.contains(" riding")
        || !stats.contains(" | playing to ") || !stats.contains(" | local 0 camera (")
        || !stats.contains(") respawn 0 | ")
    {
        return None;
    }
    let (position, health) = player.split_once(") h")?;
    let body = health.split_once('/')?.0.parse::<f32>().ok()?;
    let deaths = health.split_once(" d")?.1.split_whitespace().next()?.parse().ok()?;
    let mut xyz = position.split_whitespace();
    let mut point = [0f32; 3];
    for axis in &mut point {
        *axis = xyz.next()?.parse().ok()?;
    }
    (body.is_finite() && body > 0. && point.iter().all(|x| x.is_finite()) && xyz.next().is_none())
        .then_some((point, deaths))
}

fn sub(a: Point, b: Point) -> Point {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

fn dot(a: Point, b: Point) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn distance(a: Point, b: Point) -> f32 {
    let d = sub(a, b);
    dot(d, d).sqrt()
}

// Measure distance along the authored polyline, not straight-line distance from spawn.
fn project(path: &[Point], p: Point) -> Option<(f32, f32)> {
    let mut length = 0.;
    let mut closest = f32::INFINITY;
    let mut along = 0.;
    for pair in path.windows(2) {
        let edge = sub(pair[1], pair[0]);
        let squared = dot(edge, edge);
        if !squared.is_finite() { return None; }
        if squared == 0. { continue; }
        let fraction = (dot(sub(p, pair[0]), edge) / squared).clamp(0., 1.);
        let nearest = std::array::from_fn(|i| pair[0][i] + edge[i] * fraction);
        let gap = distance(p, nearest);
        if gap < closest {
            closest = gap;
            along = length + squared.sqrt() * fraction;
        }
        length += squared.sqrt();
    }
    (length.is_finite() && length > 0. && closest <= 2.).then_some((along, length))
}

impl Progress {
    fn sample(&mut self, path: &[Point], tick: u32, row: &str) {
        let Some((point, deaths)) = live(row) else {
            *self = Self { tick, ..Self::default() };
            return;
        };
        let Some((along, length)) = project(path, point) else {
            *self = Self { tick, deaths, last_position: Some(point), ..Self::default() };
            return;
        };
        // The first rendered frame in each 30-tick second is reported. Allow
        // frame jitter, but never bridge an absent sample or a jump across a bend.
        let elapsed = tick.saturating_sub(self.tick);
        let continuous = deaths == self.deaths && elapsed > 0 && elapsed <= 45
            && tick / 30 == self.tick / 30 + 1
            && self.last_position.is_some_and(|last| {
                let step = distance(last, point);
                step <= 4. * elapsed as f32 / 30. + 0.25
                    && (along - self.along).abs() <= 1.5 * step + 0.25
            });
        if !continuous { *self = Self::default(); }
        self.tick = tick;
        self.deaths = deaths;
        self.along = along;
        self.last_position = Some(point);

        let radius = (length * 0.2).min(2.);
        let home = along <= radius && distance(point, path[0]) <= radius;
        let away = length - along <= radius && distance(point, path[path.len() - 1]) <= radius;
        if !self.started {
            self.started = home;
        } else if along > length * 0.25 && along < length * 0.75 {
            self.interior = true;
        } else if !self.reached_other_side && away && self.interior {
            self.reached_other_side = true;
            self.interior = false;
        } else if self.reached_other_side && home && self.interior {
            self.returned = true;
        }
    }
}

pub(super) fn observe(progress: &mut Progress, path: &[[f32; 3]], text: &str) {
    // diagnostic_tail appends the private debug log, which can repeat stdout.
    // Use a single stream and walk back only to our last observation or reset.
    let (console, debug) = text.split_once("\n--- Private ").unwrap_or((text, ""));
    let trace = if console.contains("network test: tick ") { console } else { debug };
    let mut pending = Vec::new();
    for line in trace.lines().rev() {
        let Some((_, event)) = line.split_once("network test: ") else { continue };
        if event.starts_with("game ") || event.starts_with("cheat:") {
            *progress = Progress::default();
            break;
        }
        let Some((tick, row)) = event.strip_prefix("tick ").and_then(|s| s.split_once(' ')) else { continue };
        let Ok(tick) = tick.parse::<u32>() else { continue };
        if !row.contains(" | host_tick ") { continue; } // trailing partial write
        if pending.last().is_some_and(|&(next, _)| tick > next) {
            *progress = Progress::default();
            break;
        }
        if tick == progress.tick {
            let previous = progress.last_position.map(|p| (p, progress.deaths));
            if live(row) != previous {
                *progress = Progress::default();
            }
            break;
        }
        pending.push((tick, row));
    }
    for (tick, row) in pending.into_iter().rev() {
        progress.sample(path, tick, row);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PATH: [Point; 2] = [[0.; 3], [12., 0., 0.]];

    fn row(tick: u32, x: i32, y: i32) -> String {
        format!("log network test: tick {tick} player 0: ({x}.000 {y}.000 0.100) h1.00/0.75 g2/0 w a0/0 f0 l0/0 as1/0 st0 thr1.00 12:8 s0 k0 d0 f0 t0 m0 | items 4 (+0 -0 !0 x0) | playing to 25 | sent 0 received 0 corrected 0 | hits 0 dealt 0 rejected 0 replayed 0 | local 0 camera (0.0 0.0 0.7) respawn 0 | sight 0 | drift 0 0 0.000000 0.000000 | host_tick 0\n")
    }

    fn walk(first: u32, xs: &[i32]) -> String {
        xs.iter().enumerate().map(|(i, &x)| row(first + i as u32 * 30, x, 0)).collect()
    }

    #[test]
    fn both_legs_require_fresh_interior_samples_despite_overlapping_tails() {
        let mut p = Progress::default();
        let out = walk(30, &[0, 2, 4, 6, 8, 10, 12]);
        let tail = format!("{out}\n--- Private logs/debug.txt ---\n{out}");
        observe(&mut p, &PATH, &tail);
        observe(&mut p, &PATH, &tail);
        assert!(p.started && p.reached_other_side && !p.returned);
        observe(&mut p, &PATH, &(out + &walk(240, &[9, 6, 3])));
        assert!(!p.returned);
        observe(&mut p, &PATH, &walk(300, &[3, 0]));
        assert!(p.returned);
        assert_eq!(p.last_position, Some([0., 0., 0.1]));
        let json = serde_json::to_value(&p).unwrap();
        assert_eq!(json["reachedOtherSide"], true);
        assert_eq!(json.as_object().unwrap().len(), 4);
    }

    #[test]
    fn interruption_or_new_life_cannot_complete_an_old_leg() {
        let middle = row(90, 6, 0);
        for bad in [
            middle.replace("h1.00", "h0.00"),
            middle.replace("g2/0", "riding g2/0"),
            middle.replace("d0 f0", "d1 f0"),
            middle.replace("local 0", "local 1"),
            middle.replace("player 0", "player 1"),
            middle.replace("respawn 0", "respawn 2"),
            middle.replace("(6.000 0.000 0.100) h1.00/0.75", "dead"),
            middle.replace("6.000", "NaN"),
            middle.replace("playing to", "game over to"),
            "network test: cheat: teleport\n".to_owned() + &middle,
            row(90, 6, 4),
            row(30, 6, 0),
            String::new(),
        ] {
            let mut p = Progress::default();
            observe(&mut p, &PATH, &walk(30, &[0, 4]));
            observe(&mut p, &PATH, &bad);
            observe(&mut p, &PATH, &walk(120, &[8, 12]));
            assert!(!p.reached_other_side, "accepted interruption {bad}");
        }
        let mut p = Progress::default();
        observe(&mut p, &PATH, &walk(30, &[0, 6, 12]));
        assert!(!p.reached_other_side);
    }

    #[test]
    fn close_landings_do_not_allow_skipping_a_hairpin() {
        let path = [[0.; 3], [6., 0., 0.], [6., 3., 0.], [0., 3., 0.]];
        let mut p = Progress::default();
        observe(&mut p, &path, &walk(30, &[0, 4]));
        observe(&mut p, &path, &row(90, 4, 3));
        observe(&mut p, &path, &row(120, 0, 3));
        assert!(!p.reached_other_side);
        let mut p = Progress::default();
        let around = walk(30, &[0, 3, 6]) + &row(120, 6, 3) + &row(150, 3, 3) + &row(180, 0, 3);
        observe(&mut p, &path, &format!("\n--- Private logs/debug.txt ---\n{around}"));
        assert!(p.reached_other_side && !p.returned);
    }
}
