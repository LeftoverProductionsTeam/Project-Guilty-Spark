//! CE effect events, particle emitters and shared particle tags.
//! Field order and units follow Invader's HEK effect and particle definitions.
use super::*;
use std::collections::BTreeMap;

#[derive(Clone, Debug, Serialize)]
pub struct ParticleGroup {
    pub particle: Option<String>,
    pub label: String,
    pub fields: Vec<ParticleField>,
}
#[derive(Clone, Debug, Serialize)]
pub struct ParticleField {
    path: String,
    values: Vec<f64>,
    #[serde(skip)]
    line: usize,
}

pub type Changes = BTreeMap<String, Vec<f64>>;
const EVENT: &[(&str, usize)] = &[
    ("skip_fraction", 1),
    ("delay_bounds", 2),
    ("duration_bounds", 2),
];
const EMITTER: &[(&str, usize)] = &[
    ("count", 2),
    ("distribution_radius", 2),
    ("velocity", 2),
    ("velocity_cone_angle", 1),
    ("angular_velocity", 2),
    ("radius", 2),
    ("tint_lower_bound", 4),
    ("tint_upper_bound", 4),
    ("relative_offset", 3),
];
const PARTICLE: &[(&str, usize)] = &[
    ("lifespan", 2),
    ("fade_in_time", 1),
    ("fade_out_time", 1),
    ("minimum_size", 1),
    ("radius_animation", 2),
    ("animation_rate", 2),
    ("fade_start_size", 1),
    ("fade_end_size", 1),
];

fn group(
    label: String,
    prefix: &str,
    fields: &str,
    base: usize,
    spec: &[(&str, usize)],
) -> Result<ParticleGroup> {
    let mut result = Vec::new();
    for &(name, count) in spec {
        let key = format!("{name} (");
        let mut matches = fields
            .lines()
            .enumerate()
            .filter_map(|(i, s)| Some((i, s.strip_prefix(&key)?.split_once(')')?.0)));
        let Some((index, text)) = matches.next() else {
            return invalid(format!("Missing native particle field {name}"));
        };
        let values = text
            .split(',')
            .map(|n| n.trim().parse::<f64>())
            .collect::<std::result::Result<Vec<_>, _>>()
            .map_err(|_| SparkError::Invalid(format!("Invalid particle field {name}")))?;
        if matches.next().is_some()
            || values.len() != count
            || values.iter().any(|x| !x.is_finite())
        {
            return invalid(format!("Unexpected native particle layout for {name}"));
        }
        result.push(ParticleField {
            path: format!("{prefix}{name}"),
            values,
            line: base + index,
        });
    }
    Ok(ParticleGroup {
        particle: None,
        label,
        fields: result,
    })
}

pub fn native_particles(class: &str, fields: &str) -> Result<Vec<ParticleGroup>> {
    if class == "part" {
        return Ok(vec![group(
            "Shared particle".into(),
            "",
            fields,
            0,
            PARTICLE,
        )?]);
    }
    if class != "effe" {
        return Ok(vec![]);
    }
    let events = array_listing(fields, "events")?;
    if events.count > 32 {
        return invalid("Unknown Halo CE effect event layout");
    }
    let mut result = Vec::new();
    let mut base = events.start + 2;
    for (i, event) in array_items(&events, "events")?.iter().enumerate() {
        let body = direct_struct_fields(event)?;
        let prefix = format!("events[{i}].");
        result.push(group(
            format!("Event {} · Timing", i + 1),
            &prefix,
            &body,
            base,
            EVENT,
        )?);
        let particles = array_listing(&body, "particles")?;
        if particles.count > 32 {
            return invalid("Unknown Halo CE particle layout");
        }
        let mut line = base + particles.start + 2;
        for (j, item) in array_items(&particles, "particles")?.iter().enumerate() {
            let values = direct_struct_fields(item)?;
            let particle = values
                .lines()
                .find_map(|s| {
                    s.strip_prefix("particle_type (")?
                        .rsplit_once(')')
                        .map(|v| v.0)
                })
                .unwrap_or("No particle assigned");
            let mut emitter = group(
                format!("Event {} · Emitter {} · {}", i + 1, j + 1, particle),
                &format!("{prefix}particles[{j}]."),
                &values,
                line,
                EMITTER,
            )?;
            emitter.particle = particle.strip_suffix(".particle").map(str::to_owned);
            result.push(emitter);
            line += item.len();
        }
        base += event.len();
    }
    Ok(result)
}

fn checked<'a>(
    groups: &'a [ParticleGroup],
    changes: &Changes,
) -> Result<Vec<(&'a ParticleField, String)>> {
    let mut result = Vec::new();
    for field in groups.iter().flat_map(|g| &g.fields) {
        let Some(values) = changes.get(&field.path) else {
            continue;
        };
        let key = field.path.rsplit('.').next().unwrap();
        let min = match key {
            "relative_offset" | "angular_velocity" | "velocity" => -(f32::MAX as f64),
            _ => 0.,
        };
        let max = match key {
            // Forerunner effects.c stores each active emitter count in a byte.
            "count" => u8::MAX as f64,
            "skip_fraction" | "tint_lower_bound" | "tint_upper_bound" => 1.,
            "velocity_cone_angle" => 180.,
            "animation_rate" => 90.,
            _ => f32::MAX as f64,
        };
        if values.len() != field.values.len()
            || values.iter().any(|v| {
                !(min..=max).contains(v)
                    || key == "count" && v.fract() != 0.
                    || matches!(
                        key,
                        "radius_animation" | "fade_start_size" | "fade_end_size"
                    ) && *v == 0.
            })
            || values.len() == 2 && key != "radius_animation" && values[0] > values[1]
        {
            return invalid(format!("Check the range and units for {}", field.path));
        }
        let encoded = values
            .iter()
            .map(|v| {
                if matches!(key, "angular_velocity" | "velocity_cone_angle") {
                    v.to_radians()
                } else {
                    *v
                }
            })
            .map(|n| n.to_string())
            .collect::<Vec<_>>()
            .join(",");
        result.push((field, encoded));
    }
    if result.is_empty() || result.len() != changes.len() {
        return invalid("Refresh the effect and choose existing particle fields");
    }
    Ok(result)
}

pub(super) fn arguments(
    tags: &Path,
    tag: &str,
    class: &str,
    before: &str,
    changes: &Changes,
) -> Result<Vec<String>> {
    let groups = native_particles(class, before)?;
    let mut args = vec!["-t".into(), tags.to_string_lossy().into_owned()];
    for (field, value) in checked(&groups, changes)? {
        args.extend(["-S".into(), field.path.clone(), value]);
    }
    args.push(tag.into());
    Ok(args)
}

pub(super) fn reviewed(
    before: &str,
    after: &str,
    changes: &Changes,
) -> Result<Vec<FieldDifference>> {
    let class = if before.lines().any(|l| l.starts_with("events[")) {
        "effe"
    } else {
        "part"
    };
    let original = native_particles(class, before)?;
    let revised = native_particles(class, after)?;
    let targets = checked(&original, changes)?;
    let mut differences = Vec::new();
    let mut allowed = std::collections::BTreeSet::new();
    for (field, _) in targets {
        let Some(actual) = revised
            .iter()
            .flat_map(|g| &g.fields)
            .find(|f| f.path == field.path && f.line == field.line)
        else {
            return invalid("The effect event or emitter changed during preview");
        };
        if actual
            .values
            .iter()
            .zip(&changes[&field.path])
            .any(|(a, b)| (a - b).abs() > 0.00000051 + f32::EPSILON as f64 * b.abs())
        {
            return invalid(format!(
                "Native particle readback differs for {}",
                field.path
            ));
        }
        allowed.insert(field.line);
        if field.values != actual.values {
            differences.push(FieldDifference {
                before: format!("{} {:?}", field.path, field.values),
                after: format!("{} {:?}", field.path, actual.values),
            });
        }
    }
    if before.lines().count() != after.lines().count()
        || before
            .lines()
            .zip(after.lines())
            .enumerate()
            .any(|(i, (a, b))| a != b && !allowed.contains(&i))
    {
        return invalid("Particle edit affected an unrelated field or dependency");
    }
    if differences.is_empty() {
        return invalid("No particle values changed at native precision");
    }
    Ok(differences)
}
