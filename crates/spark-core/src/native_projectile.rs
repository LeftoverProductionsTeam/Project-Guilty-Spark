//! CE projectile responses in Invader HEK MaterialType order. Invader owns all tag I/O.
use super::*;

const EFFECT_SLOTS: [&str; 3] = ["default_effect", "potential_effect", "detonation_effect"];

// An empty dependency has no parenthesized path. Invader may omit the
// right-aligned type column when a long reference fills the row.
fn impact_effects(fields: &str) -> Result<[String; 3]> {
    let mut paths = [String::new(), String::new(), String::new()];
    for (slot, path) in EFFECT_SLOTS.iter().zip(&mut paths) {
        let prefix = format!("{slot} ");
        let mut matches = fields.lines().filter_map(|line| line.strip_prefix(&prefix));
        let Some(value) = matches.next() else {
            return invalid(format!("Missing impact slot {slot}"));
        };
        if matches.next().is_some() {
            return invalid("Duplicate projectile effect slot");
        }
        if value.trim() == "dependency" {
            continue;
        }
        let Some((reference, suffix)) = value
            .trim()
            .strip_prefix('(')
            .and_then(|v| v.rsplit_once(')'))
        else {
            return invalid(format!("Unreadable impact slot {slot}"));
        };
        if !matches!(suffix.trim(), "" | "dependency") {
            return invalid("Unexpected impact dependency format");
        }
        *path = reference.replace('\\', "/");
    }
    Ok(paths)
}

const BLOCK: &str = "projectile_material_response";
const CHOICES: [&str; 5] = [
    "disappear",
    "detonate",
    "reflect",
    "overpenetrate",
    "attach",
];
const MATERIALS: [&str; 33] = [
    "Dirt",
    "Sand",
    "Stone",
    "Snow",
    "Wood",
    "Hollow metal",
    "Thin metal",
    "Thick metal",
    "Rubber",
    "Glass",
    "Force field",
    "Grunt",
    "Hunter armor",
    "Hunter skin",
    "Elite",
    "Jackal",
    "Jackal energy shield",
    "Engineer skin",
    "Engineer force field",
    "Flood combat form",
    "Flood carrier form",
    "Cyborg armor",
    "Cyborg energy shield",
    "Human armor",
    "Human skin",
    "Sentinel",
    "Monitor",
    "Plastic",
    "Water",
    "Leaves",
    "Elite energy shield",
    "Ice",
    "Hunter shield",
];

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ImpactTuning {
    angle: [f64; 2],
    speed: [f64; 2],
    units_only: bool,
    angular_noise: f64,
    velocity_noise: f64,
    initial_friction: f64,
    parallel_friction: f64,
    perpendicular_friction: f64,
    scale_effects_by: String,
}

impl ImpactTuning {
    fn read(fields: &str) -> Result<Self> {
        let (_, bits) = native_children(fields, "potential_flags", "bitmask", 2)?;
        let units_only = match bits[0].1.split_whitespace().collect::<Vec<_>>().as_slice() {
            ["only_against_units", "(1)", "bitfield"] => true,
            ["only_against_units", "(0)", "bitfield"] => false,
            _ => return invalid("Unrecognized projectile target flag"),
        };
        Ok(Self {
            angle: projectile_bounds(fields, "potential_between")?,
            speed: projectile_bounds(fields, "potential_and")?,
            units_only,
            angular_noise: number(fields, "angular_noise")?,
            velocity_noise: number(fields, "velocity_noise")?,
            initial_friction: number(fields, "initial_friction")?,
            parallel_friction: number(fields, "parallel_friction")?,
            perpendicular_friction: number(fields, "perpendicular_friction")?,
            scale_effects_by: selected_native_enum(
                fields,
                "scale_effects_by",
                &["damage", "angle"],
            )?,
        })
    }

    fn changes(&self, old: &Self) -> Result<Vec<(&'static str, String)>> {
        let mut changes = vec![];
        for (name, new, previous) in [
            ("potential_between", self.angle, old.angle),
            ("potential_and", self.speed, old.speed),
        ] {
            if new == previous {
                continue;
            }
            let [lo, hi] = new;
            if !lo.is_finite()
                || !(hi as f32).is_finite()
                || lo < 0.
                || hi < lo
                || (name == "potential_between" && hi > 90.)
            {
                return invalid(
                    "Enter an ordered nonnegative range. Impact angles run from 0 to 90 degrees.",
                );
            }
            // Invader lists angles in degrees but -S consumes radians. Invader owns the speed-to-tick conversion.
            let [a, b] = if name == "potential_between" {
                new.map(f64::to_radians)
            } else {
                new
            };
            changes.push((name, format!("{a},{b}")));
        }
        for (key, new, previous, max) in [
            ("angular_noise", self.angular_noise, old.angular_noise, 180.),
            (
                "velocity_noise",
                self.velocity_noise,
                old.velocity_noise,
                f32::MAX as f64,
            ),
            (
                "initial_friction",
                self.initial_friction,
                old.initial_friction,
                1.,
            ),
            (
                "parallel_friction",
                self.parallel_friction,
                old.parallel_friction,
                1.,
            ),
            (
                "perpendicular_friction",
                self.perpendicular_friction,
                old.perpendicular_friction,
                1.,
            ),
        ] {
            if new == previous {
                continue;
            }
            if !(0.0..=max).contains(&new) {
                return invalid(format!("Invalid projectile {key} value"));
            }
            changes.push((
                key,
                if key == "angular_noise" {
                    new.to_radians()
                } else {
                    new
                }
                .to_string(),
            ));
        }
        if self.units_only != old.units_only {
            changes.push((
                "potential_flags.only_against_units",
                u8::from(self.units_only).to_string(),
            ));
        }
        if self.scale_effects_by != old.scale_effects_by {
            if !matches!(self.scale_effects_by.as_str(), "damage" | "angle") {
                return invalid("Choose damage or angle for effect scaling");
            }
            changes.push(("scale_effects_by", self.scale_effects_by.clone()));
        }
        Ok(changes)
    }

    fn matches(&self, other: &Self) -> bool {
        let numbers = |t: &Self| {
            [
                t.angle[0],
                t.angle[1],
                t.speed[0],
                t.speed[1],
                t.angular_noise,
                t.velocity_noise,
                t.initial_friction,
                t.parallel_friction,
                t.perpendicular_friction,
            ]
        };
        self.units_only == other.units_only
            && self.scale_effects_by == other.scale_effects_by
            && numbers(self)
                .into_iter()
                .zip(numbers(other))
                .all(|(a, b)| (a - b).abs() <= 0.00000051 + f32::EPSILON as f64 * b.abs())
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ImpactResponse {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effects: Option<[String; 3]>,
    pub material: usize,
    pub name: String,
    pub default_response: String,
    pub potential_response: String,
    pub skip_fraction: f32,
    #[serde(default)]
    pub tuning: Option<ImpactTuning>,
}

impl ImpactResponse {
    fn changes_to_effects(&self, old: &Self) -> Result<Vec<(&'static str, String)>> {
        let mut changes = Vec::new();
        if let Some(requested) = &self.effects {
            let previous = old.effects.as_ref().ok_or_else(|| {
                SparkError::Invalid("Refresh the projectile before selecting effects".into())
            })?;
            for ((key, value), before) in EFFECT_SLOTS.into_iter().zip(requested).zip(previous) {
                if value == before {
                    continue;
                }
                if !value.is_empty() {
                    safe_relative(value)?;
                    if value.starts_with('-')
                        || value.contains('\\')
                        || !value.ends_with(".effect")
                        || value.ends_with("/.effect")
                        || value == ".effect"
                    {
                        return invalid("Choose an effect from the current map or None");
                    }
                }
                changes.push((key, value.clone()));
            }
        }
        Ok(changes)
    }

    pub fn new_effect_paths(&self, before: &str) -> Result<std::collections::BTreeSet<String>> {
        let rows = native_projectile_impacts(before)?;
        let Some(old) = rows.get(self.material) else {
            return invalid("Missing material response");
        };
        Ok(self
            .changes_to_effects(old)?
            .into_iter()
            .map(|(_, path)| path)
            .filter(|s| !s.is_empty())
            .collect())
    }

    pub(super) fn validate(&self) -> Result<()> {
        if MATERIALS.get(self.material).copied() != Some(self.name.as_str())
            || !CHOICES.contains(&self.default_response.as_str())
            || !CHOICES.contains(&self.potential_response.as_str())
            || !(0.0..=1.0).contains(&self.skip_fraction)
        {
            return invalid("Choose a native material, two supported responses and a skip chance from 0 to 100%");
        }
        Ok(())
    }

    pub(super) fn arguments(&self, tags: &Path, tag: &str, before: &str) -> Result<Vec<String>> {
        let rows = native_projectile_impacts(before)?;
        let Some(old) = rows.get(self.material) else {
            return invalid("This projectile has no response for the selected material");
        };
        let mut args = vec!["-t".into(), tags.to_string_lossy().into_owned()];
        for (key, from, to) in [
            (
                "default_response",
                old.default_response.clone(),
                self.default_response.clone(),
            ),
            (
                "potential_response",
                old.potential_response.clone(),
                self.potential_response.clone(),
            ),
            (
                "potential_skip_fraction",
                old.skip_fraction.to_string(),
                self.skip_fraction.to_string(),
            ),
        ] {
            if from != to {
                args.extend(["-S".into(), format!("{BLOCK}[{}].{key}", self.material), to]);
            }
        }
        if let Some(tuning) = &self.tuning {
            let Some(original) = &old.tuning else {
                return invalid("Refresh the projectile before editing impact conditions");
            };
            for (key, value) in tuning.changes(original)? {
                args.extend([
                    "-S".into(),
                    format!("{BLOCK}[{}].{key}", self.material),
                    value,
                ]);
            }
        }
        for (key, value) in self.changes_to_effects(old)? {
            args.extend([
                "-S".into(),
                format!("{BLOCK}[{}].{key}", self.material),
                value,
            ]);
        }
        if args.len() == 2 {
            return invalid("Change a response before previewing");
        }
        args.push(tag.into());
        Ok(args)
    }
}

pub fn native_projectile_impacts(fields: &str) -> Result<Vec<ImpactResponse>> {
    let listing = array_listing(fields, BLOCK)?;
    if listing.count > MATERIALS.len() {
        return invalid("Unrecognized projectile material inventory");
    }
    array_items(&listing, BLOCK)?
        .iter()
        .enumerate()
        .map(|(material, item)| {
            let fields = direct_struct_fields(item)?;
            let row = ImpactResponse {
                effects: Some(impact_effects(&fields)?),
                material,
                name: MATERIALS[material].into(),
                default_response: selected_native_enum(&fields, "default_response", &CHOICES)?,
                potential_response: selected_native_enum(&fields, "potential_response", &CHOICES)?,
                tuning: Some(ImpactTuning::read(&fields)?),
                skip_fraction: number(&fields, "potential_skip_fraction")? as f32,
            };
            row.validate()?;
            Ok(row)
        })
        .collect()
}

pub(super) fn reviewed(
    before: &str,
    after: &str,
    edit: &ImpactResponse,
) -> Result<Vec<FieldDifference>> {
    edit.validate()?;
    let listing = array_listing(before, BLOCK)?;
    let items = array_items(&listing, BLOCK)?;
    let index = edit.material;
    let actual = native_projectile_impacts(after)?;
    let Some(row) = actual.get(index) else {
        return invalid("Missing projectile response after editing");
    };
    if listing.count != actual.len()
        || edit
            .tuning
            .as_ref()
            .is_some_and(|t| !row.tuning.as_ref().is_some_and(|r| r.matches(t)))
        || edit.effects.is_some() && edit.effects != row.effects
        || row.default_response != edit.default_response
        || row.potential_response != edit.potential_response
        || (row.skip_fraction - edit.skip_fraction).abs() > 0.00000051
        || before.lines().count() != after.lines().count()
    {
        return invalid("Projectile response readback differs from the requested change");
    }
    let base = listing.start + 2 + items[..index].iter().map(|item| item.len()).sum::<usize>();
    let fields = direct_struct_fields(items[index])?;
    let mut allowed = Vec::new();
    let old = native_projectile_impacts(before)?;
    for (key, _) in edit.changes_to_effects(&old[index])? {
        let prefix = format!("{key} ");
        let line = fields
            .lines()
            .position(|s| s.starts_with(&prefix))
            .ok_or_else(|| SparkError::Invalid("Impact reference changed during preview".into()))?;
        allowed.push(base + line);
    }
    for name in ["default_response", "potential_response"] {
        let (_, choices) = native_children(&fields, name, "enum", CHOICES.len())?;
        allowed.extend(choices.iter().map(|(i, _)| base + i));
    }
    if let Some(tuning) = &edit.tuning {
        for (key, _) in tuning.changes(&ImpactTuning::read(&fields)?)? {
            match key {
                "potential_flags.only_against_units" => {
                    let (_, bits) = native_children(&fields, "potential_flags", "bitmask", 2)?;
                    allowed.push(base + bits[0].0);
                }
                "scale_effects_by" => {
                    let (_, choices) = native_children(&fields, key, "enum", 2)?;
                    allowed.extend(choices.iter().map(|(i, _)| base + i));
                }
                _ => {
                    let prefix = format!("{key} (");
                    let Some(i) = fields.lines().position(|s| s.starts_with(&prefix)) else {
                        return invalid("Missing impact field");
                    };
                    allowed.push(base + i);
                }
            }
        }
    }
    let mut changes = Vec::new();
    for (i, (old, new)) in before.lines().zip(after.lines()).enumerate() {
        if old == new {
            continue;
        }
        let skip = i >= base
            && fields
                .lines()
                .nth(i - base)
                .is_some_and(|s| s.starts_with("potential_skip_fraction ("))
            && new.trim_end().ends_with("float32")
            && old.split_once('(').map(|x| x.0) == new.split_once('(').map(|x| x.0);
        if !skip && !allowed.contains(&i) {
            return invalid("Projectile edit affected another field or material");
        }
        changes.push(FieldDifference {
            before: old.into(),
            after: new.into(),
        });
    }
    if changes.is_empty() {
        return invalid("No projectile response changed");
    }
    Ok(changes)
}

fn projectile_bounds(fields: &str, key: &str) -> Result<[f64; 2]> {
    let prefix = format!("{key} (");
    let mut values = fields.lines().filter_map(|s| s.strip_prefix(&prefix));
    let Some((lo, hi)) = values
        .next()
        .and_then(|s| s.split_once(')'))
        .and_then(|(v, _)| v.split_once(','))
    else {
        return invalid(format!("Cannot read projectile {key} bounds"));
    };
    let parse = |s: &str| s.parse::<f64>().ok().filter(|v| v.is_finite());
    match (parse(lo), parse(hi), values.next()) {
        (Some(a), Some(b), None) => Ok([a, b]),
        _ => invalid("Invalid or ambiguous projectile bounds"),
    }
}
const FUSE: &str = "detonation_timer_starts";
const STARTS: [&str; 3] = ["immediately", "after_first_bounce", "when_at_rest"];
const MOTION: [&str; 8] = [
    "arming_time",
    "initial_velocity",
    "final_velocity",
    "minimum_velocity",
    "maximum_range",
    "air_gravity_scale",
    "water_gravity_scale",
    "guided_angular_velocity",
];

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct ProjectileFlight {
    start: String,
    timer: [f64; 2],
    values: std::collections::BTreeMap<String, f64>,
}
impl ProjectileFlight {
    pub fn read(fields: &str) -> Result<Self> {
        let mut values = std::collections::BTreeMap::new();
        for key in MOTION {
            values.insert(key.into(), number(fields, key)?);
        }
        Ok(Self {
            start: selected_native_enum(fields, FUSE, &STARTS)?,
            timer: projectile_bounds(fields, "timer")?,
            values,
        })
    }
    pub(super) fn validate(&self) -> Result<()> {
        if !STARTS.contains(&self.start.as_str())
            || self.values.len() != MOTION.len()
            || MOTION.iter().any(|key| !self.values.contains_key(*key))
            || self
                .values
                .values()
                .chain(self.timer.iter())
                .any(|n| !(*n as f32).is_finite())
        {
            return invalid("Refresh the projectile and check its flight settings");
        }
        Ok(())
    }
    fn edits(&self, old: &Self) -> Result<Vec<(&'static str, String)>> {
        self.validate()?;
        let mut edits = vec![];
        if self.start != old.start {
            edits.push((FUSE, self.start.clone()));
        }
        if self.timer != old.timer {
            let [lo, hi] = self.timer;
            if lo < 0. || hi < lo || (hi > 0. && lo < 1. / 30.) {
                return invalid("Set both fuse times to zero to disable the timer, or use an ordered range of at least one game tick.");
            }
            edits.push(("timer", format!("{lo},{hi}")));
        }
        for key in MOTION {
            let value = self.values[key];
            if value == old.values[key] {
                continue;
            }
            if value < 0. && !matches!(key, "air_gravity_scale" | "water_gravity_scale") {
                return invalid("Time, range and speed must be nonnegative");
            }
            let native = if key == "guided_angular_velocity" {
                value.to_radians()
            } else {
                value
            };
            edits.push((key, native.to_string()));
        }
        if edits.is_empty() {
            return invalid("Change a flight or fuse setting first");
        }
        Ok(edits)
    }
    pub(super) fn arguments(&self, tags: &Path, tag: &str, before: &str) -> Result<Vec<String>> {
        let mut args = vec!["-t".into(), tags.to_string_lossy().into_owned()];
        for (key, value) in self.edits(&Self::read(before)?)? {
            args.extend(["-S".into(), key.into(), value]);
        }
        args.push(tag.into());
        Ok(args)
    }
    pub(super) fn reviewed(&self, before: &str, after: &str) -> Result<Vec<FieldDifference>> {
        let actual = Self::read(after)?;
        let mut allowed = std::collections::BTreeSet::new();
        for (key, _) in self.edits(&Self::read(before)?)? {
            if key == FUSE {
                let (_, children) = native_children(before, FUSE, "enum", 3)?;
                allowed.extend(children.into_iter().map(|(i, _)| i));
            } else {
                let prefix = format!("{key} (");
                let mut lines = before
                    .lines()
                    .enumerate()
                    .filter(|(_, s)| s.starts_with(&prefix));
                let Some((line, _)) = lines.next() else {
                    return invalid("Missing projectile field");
                };
                if lines.next().is_some() {
                    return invalid("Ambiguous projectile field");
                }
                allowed.insert(line);
            }
        }
        let matches = |a: f64, b: f64| (a - b).abs() <= 0.00000051 + f32::EPSILON as f64 * b.abs();
        if actual.start != self.start
            || actual
                .timer
                .iter()
                .zip(self.timer)
                .any(|(a, b)| !matches(*a, b))
            || MOTION
                .iter()
                .any(|k| !matches(actual.values[*k], self.values[*k]))
            || before.lines().count() != after.lines().count()
        {
            return invalid("The saved flight or fuse settings differ from the preview");
        }
        let mut diff = vec![];
        for (i, (a, b)) in before.lines().zip(after.lines()).enumerate() {
            if a == b {
                continue;
            }
            if !allowed.contains(&i) {
                return invalid("A field outside the requested flight settings changed");
            }
            diff.push(FieldDifference {
                before: a.into(),
                after: b.into(),
            });
        }
        if diff.is_empty() {
            return invalid("No changes at native precision");
        }
        Ok(diff)
    }
}
