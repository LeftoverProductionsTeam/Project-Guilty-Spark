//! Sampled progress for one private CE rehearsal. Start fresh on each launch.
//! Trace format: Forerunner port/linux/game/network_test.c, network_test_log_players.

type Point = [f32; 3];

#[derive(Debug, Clone, Copy, PartialEq)]
struct Driver {
    body: u32,
    vehicle: u32,
    multiplayer_model: bool,
}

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
    #[serde(skip)]
    driver: Option<Driver>,
    parked: bool,
}

fn live(row: &str, riding: bool) -> Option<(Point, u32)> {
    let (player, stats) = row.strip_prefix("player 0: (")?.split_once(" | ")?;
    if player.contains(" player ") || player.contains(" riding") != riding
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
fn project(path: &[Point], p: Point, lane: f32) -> Option<(f32, f32)> {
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
    (length.is_finite() && length > 0. && closest <= lane).then_some((along, length))
}

impl Progress {
    fn sample(&mut self, path: &[Point], tick: u32, row: &str, driver: Option<Driver>) {
        let driving = driver.is_some();
        let Some((point, deaths)) = live(row, driving) else {
            *self = Self { tick, ..Self::default() };
            return;
        };
        let lane = if driving { 3.5 } else { 2. };
        let Some((along, length)) = project(path, point, lane) else {
            *self = Self { tick, deaths, last_position: Some(point), ..Self::default() };
            return;
        };
        // The first rendered frame in each 30-tick second is reported. Allow
        // frame jitter, but never bridge an absent sample or a jump across a bend.
        let elapsed = tick.saturating_sub(self.tick);
        let speed = if driving { 10. } else { 4. };
        let continuous = driver == self.driver && deaths == self.deaths && elapsed > 0 && elapsed <= 45
            && tick / 30 == self.tick / 30 + 1
            && self.last_position.is_some_and(|last| {
                let step = distance(last, point);
                step <= speed * elapsed as f32 / 30. + 0.25
                    && (along - self.along).abs() <= 1.5 * step + 0.25
            });
        if !continuous { *self = Self::default(); }
        self.tick = tick;
        self.deaths = deaths;
        self.along = along;
        self.last_position = Some(point);
        self.driver = driver;

        let radius = (length * 0.2).min(lane);
        let home = along <= radius && distance(point, path[0]) <= radius;
        let away = length - along <= radius && distance(point, path[path.len() - 1]) <= radius;
        if driving && !self.started {
            // A stationary player in the driver's seat has not started a crossing.
            self.started = self.parked && along > radius;
            self.parked |= home && distance(point, path[0]) <= 1.5;
        } else if !self.started {
            self.started = home;
        }
        if !self.started { return; }
        if along > length * 0.25 && along < length * 0.75 {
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
            if live(row, false) != previous {
                *progress = Progress::default();
            }
            break;
        }
        pending.push((tick, row));
    }
    for (tick, row) in pending.into_iter().rev() {
        progress.sample(path, tick, row, None);
    }
}

fn datum(value: &str) -> Option<u32> {
    let id = u32::from_str_radix(value, 16).ok()?;
    (value.len() == 8 && id != u32::MAX).then_some(id)
}

// Like scripts/workshop-drive.mjs, join the absolute item slot to the salted
// vehicle datum from the seat report. Never carry a slot's tag into another tick.
#[derive(Default)]
struct DriveFrame<'a> {
    body: Option<u32>,
    vehicle: Option<u32>,
    player: Option<&'a str>,
    model: Option<bool>,
    slots: std::collections::BTreeSet<u32>,
    invalid: bool,
}

impl<'a> DriveFrame<'a> {
    fn record(&mut self, kind: &str, row: &'a str) {
        let mut fields = row.split_whitespace();
        match kind {
            "body" if fields.next() == Some("0") => {
                self.invalid |= self.body.is_some();
                self.body = fields.next().and_then(datum);
                self.invalid |= self.body.is_none();
            }
            "seated" if fields.next() == Some("0") => {
                self.invalid |= self.vehicle.is_some();
                self.vehicle = fields.next().and_then(datum);
                self.invalid |= self.vehicle.is_none() || fields.next() != Some("seat")
                    || fields.next() != Some("0") || fields.next().is_some();
            }
            "tick" => {
                self.invalid |= self.player.is_some() || !row.contains(" | host_tick ");
                self.player = Some(row);
            }
            "wreck" => {
                self.invalid |= fields.next() == Some("unit") && fields.next().and_then(datum) == self.vehicle;
            }
            "item" => {
                let Some(super::TracedItem { slot, path, .. }) = super::traced_item(row) else {
                    self.invalid = true;
                    return;
                };
                self.invalid |= !self.slots.insert(slot);
                if self.vehicle.map(|v| v & 0xffff) != Some(slot) { return; }
                self.model = match path.replace('\\', "/").to_ascii_lowercase().as_str() {
                    "vehicles/warthog/mp_warthog" => Some(true),
                    "vehicles/warthog/warthog" => Some(false),
                    _ => None,
                };
                // tick position is the parent vehicle (three decimals), item
                // position is the same origin rounded to two decimals.
                let position = self.player.and_then(|p| live(p, true));
                self.invalid |= !position.is_some_and(|(point, _)| {
                    point.into_iter().zip(row.split_whitespace().skip(2)).all(|(x, v)| {
                        v.parse::<f32>().is_ok_and(|y| (x - y).abs() <= 0.006)
                    })
                });
            }
            _ => {}
        }
    }

    fn finish(&self, count: &str) -> Option<(&'a str, Driver)> {
        if self.invalid || count.parse::<usize>().ok()? != self.slots.len() { return None; }
        let (body, vehicle) = (self.body?, self.vehicle?);
        if (body & 0xffff) == (vehicle & 0xffff) { return None; }
        Some((self.player?, Driver { body, vehicle, multiplayer_model: self.model? }))
    }
}

pub(super) fn observe_drive(progress: &mut Progress, path: &[[f32; 3]], text: &str) {
    let (console, debug) = text.split_once("\n--- Private ").unwrap_or((text, ""));
    let trace = if console.contains("network test: tick ") { console } else { debug };
    // The native event order is body, seated, tick, item rows, items total.
    // An incomplete tail can finish next poll. Do not splice two snapshots.
    let cursor = format!("network test: items {} ", progress.tick);
    // A new match can reach the previous tick number again between polls.
    // Never skip its reset marker just because the last timestamp repeats.
    let fresh = match trace.rsplit_once(&cursor) {
        Some((before, rest)) if !before.contains(&cursor) => rest,
        _ => trace,
    };
    let mut frame = DriveFrame::default();
    let mut time = 0;
    for line in fresh.split_inclusive('\n').filter(|l| l.ends_with('\n')) {
        let Some((_, event)) = line.split_once("network test: ") else { continue };
        if event.starts_with("game ") || event.starts_with("cheat:") {
            *progress = Progress::default();
            frame = DriveFrame::default();
            continue;
        }
        let Some((kind, row)) = event.trim_end().split_once(' ') else { continue };
        if !matches!(kind, "body" | "seated" | "tick" | "wreck" | "item" | "items") { continue; }
        let Some((stamp, details)) = row.split_once(' ') else { continue };
        let Ok(tick) = stamp.parse::<u32>() else { continue };
        if tick != time {
            frame = DriveFrame::default();
            time = tick;
        }
        if kind == "items" {
            if let Some((player, driver)) = frame.finish(details) {
                progress.sample(path, tick, player, Some(driver));
            } else {
                // A living player waiting beside the vehicle is a spawn observation only.
                let last_position = frame.player.and_then(|row| live(row, false)).map(|(p, _)| p);
                *progress = Progress { tick, last_position, ..Progress::default() };
            }
            frame = DriveFrame::default();
        } else {
            frame.record(kind, if kind == "item" { row } else { details });
        }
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

    const ROAD: [Point; 2] = [[0.; 3], [24., 0., 0.]];

    fn drive(tick: u32, x: i32) -> String {
        let player = row(tick, x, 0).replace(" g2/0", " riding g2/0");
        format!("network test: body {tick} 0 e123000b e4560022 characters\\cyborg\\cyborg\n\
            network test: seated {tick} 0 9a12002a seat 0\n\
            {player}network test: item {tick} 42 {x}.00 0.00 0.10 -1 0 vehicles\\warthog\\mp_warthog\n\
            network test: items {tick} 1\n")
    }

    #[test]
    fn drive_waits_for_motion_and_each_complete_snapshot() {
        let mut p = Progress::default();
        let mut log = drive(30, 0) + &drive(60, 0);
        observe_drive(&mut p, &ROAD, &log);
        assert!(!p.started);
        log += &(drive(90, 8) + &drive(120, 16) + &drive(150, 24));
        observe_drive(&mut p, &ROAD, log.trim_end());
        assert!(p.started && !p.reached_other_side);
        observe_drive(&mut p, &ROAD, &log);
        assert!(p.reached_other_side && !p.returned);
        observe_drive(&mut p, &ROAD, &format!("{log}\n--- Private logs/debug.txt ---\n{log}"));
        assert!(p.reached_other_side && !p.returned);
        observe_drive(&mut p, &ROAD, &(drive(180, 16) + &drive(210, 8) + &drive(240, 0)));
        assert!(p.returned);
    }

    #[test]
    fn drive_never_bridges_a_changed_body_car_seat_or_incomplete_item_list() {
        let frame = drive(90, 16);
        for bad in [
            frame.replace("e123000b", "e124000b"),
            frame.replace("9a12002a", "9a13002a"),
            frame.replace("seat 0", "seat 1"),
            frame.replace(" riding", ""),
            frame.replace("h1.00", "h0.00"),
            frame.replace("d0 f0", "d1 f0"),
            frame.replace("mp_warthog", "other"),
            frame.replace("item 90 42", "item 90 43"),
            frame.replace("item 90 42 16.", "item 90 42 18."),
            frame.replace("items 90 1", "items 90 2"),
            frame.replace("seated 90", "seated 60"),
            frame.replace("body 90", "body 60"),
            frame.replace("network test: item 90", "network test: wreck 90 unit 9a12002a regions 0000 wreck\nnetwork test: item 90"),
            String::new(),
        ] {
            let mut p = Progress::default();
            let log = drive(30, 0) + &drive(60, 8) + &bad + &drive(120, 24);
            observe_drive(&mut p, &ROAD, &log);
            assert!(!p.reached_other_side, "accepted {bad}");
        }
    }

    #[test]
    fn drive_rejects_recycled_or_nonexistent_object_slots() {
        let log = drive(30, 0) + &drive(60, 8) + &drive(90, 16) + &drive(120, 24);
        for id in ["9a12002a", "e123002a", "ffffffff"] {
            let mut p = Progress::default();
            observe_drive(&mut p, &ROAD, &log.replace("e123000b", id));
            assert!(!p.reached_other_side);
        }
    }

    #[test]
    fn drive_requires_both_legs_in_the_same_life_and_lane() {
        let outbound = drive(30, 0) + &drive(60, 8) + &drive(90, 16) + &drive(120, 24);
        let back = drive(150, 16) + &drive(180, 8) + &drive(210, 0);
        for interrupted in [
            back.replace("e123000b", "e123000c"),
            back.replace("9a12002a", "9a13002a"),
            format!("{outbound}network test: game restarted\n{}{back}", drive(120, 24)),
            back.replace(" riding", ""),
            back.replace(" 0.000 0.100", " 5.000 0.100").replace(" 0.00 0.10 ", " 5.00 0.10 "),
            drive(150, 0),
        ] {
            let mut p = Progress::default();
            observe_drive(&mut p, &ROAD, &outbound);
            assert!(p.reached_other_side);
            assert_eq!(serde_json::to_value(&p).unwrap()["parked"], true);
            observe_drive(&mut p, &ROAD, &interrupted);
            assert!(!p.returned);
        }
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
        assert_eq!(json, serde_json::json!({
            "started": true,
            "parked": false,
            "reachedOtherSide": true,
            "returned": true,
            "lastPosition": [0.0, 0.0, 0.1_f32],
        }));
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
