//! CE effect events, particle emitters and shared particle tags.
//! Field order and units follow Invader's HEK effect and particle definitions.
use super::*;
use std::collections::BTreeMap;

#[derive(Clone, Debug, Serialize)]
pub struct ParticleGroup {
    pub particle: Option<String>,
    pub system: Option<String>,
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

const LAUNCH: &[(&str, usize)] = &[("velocity_bounds", 2), ("velocity_cone_angle", 1)];
const SYSTEM_TYPE: &[(&str, usize)] = &[("initial_particle_count", 1), ("radius", 1)];
const SYSTEM_STATE: &[(&str, usize)] = &[
    ("duration_bounds", 2),
    ("transition_time_bounds", 2),
    ("scale_multiplier", 1),
    ("animation_rate_multiplier", 1),
    ("rotation_rate_multiplier", 1),
    ("color_multiplier", 4),
    ("radius_multiplier", 1),
    ("minimum_particle_count", 1),
    ("particle_creation_rate", 1),
];
const SPRITE_STATE: &[(&str, usize)] = &[
    ("duration_bounds", 2),
    ("transition_time_bounds", 2),
    ("scale", 2),
    ("animation_rate", 2),
    ("rotation_rate", 2),
    ("color_1", 4),
    ("color_2", 4),
    ("radius_multiplier", 1),
];

fn system_groups(fields: &str) -> Result<Vec<ParticleGroup>> {
    let types = array_listing(fields, "particle_types")?;
    if types.count > 4 {
        return invalid("Halo CE supports up to four particle system types");
    }
    let mut base = types.start + 2;
    let mut groups = Vec::new();
    for (i, item) in array_items(&types, "particle_types")?.iter().enumerate() {
        let body = direct_struct_fields(item)?;
        let title = format!("{} · {}", i + 1, native_name(&body)?);
        let prefix = format!("particle_types[{i}].");
        groups.push(group(
            format!("{title} · Initial burst"),
            &prefix,
            &body,
            base,
            SYSTEM_TYPE,
        )?);
        for (key, label, spec) in [
            ("states", "Emission", SYSTEM_STATE),
            ("particle_states", "Appearance", SPRITE_STATE),
        ] {
            let states = array_listing(&body, key)?;
            if states.count > 8 {
                return invalid("Halo CE supports up to eight states per particle track");
            }
            let mut line = base + states.start + 2;
            for (j, row) in array_items(&states, key)?.iter().enumerate() {
                let state = direct_struct_fields(row)?;
                let name = native_name(&state)?;
                groups.push(group(
                    format!("{title} · {label} {} · {name}", j + 1),
                    &format!("{prefix}{key}[{j}]."),
                    &state,
                    line,
                    spec,
                )?);
                line += row.len();
            }
        }
        base += item.len();
    }
    Ok(groups)
}

const WIND: &[(&str, usize)] = &[
    ("velocity", 2),
    ("variation_area", 2),
    ("local_variation_weight", 1),
    ("local_variation_rate", 1),
    ("damping", 1),
];
const FOG: &[(&str, usize)] = &[
    ("maximum_density", 1),
    ("opaque_distance", 1),
    ("opaque_depth", 1),
    ("distance_to_water_plane", 1),
    ("color", 3),
];
const SCREEN: &[(&str, usize)] = &[
    ("distance_gradient", 2),
    ("density_gradient", 2),
    ("start_distance_from_fog_plane", 1),
    ("screen_layers_color", 4),
    ("rotation_multiplier", 1),
    ("strafing_multiplier", 1),
    ("zoom_multiplier", 1),
    ("map_scale", 1),
    ("animation_period", 1),
    ("wind_velocity", 2),
    ("wind_period", 2),
    ("wind_acceleration_weight", 1),
    ("wind_perpendicular_weight", 1),
];
const WEATHER: &[(&str, usize)] = &[
    ("particle_count", 2),
    ("particle_radius", 2),
    ("animation_rate", 2),
    ("rotation_rate", 2),
    ("acceleration_magnitude", 2),
    ("acceleration_turning_rate", 1),
    ("acceleration_change_rate", 1),
    ("color_lower_bound", 4),
    ("color_upper_bound", 4),
    ("fade_in_start_distance", 1),
    ("fade_in_end_distance", 1),
    ("fade_out_start_distance", 1),
    ("fade_out_end_distance", 1),
    ("fade_in_start_height", 1),
    ("fade_in_end_height", 1),
    ("fade_out_start_height", 1),
    ("fade_out_end_height", 1),
];

fn weather_groups(fields: &str) -> Result<Vec<ParticleGroup>> {
    let types = array_listing(fields, "particle_types")?;
    if types.count > 8 {
        return invalid("Halo CE weather supports up to eight particle types");
    }
    let mut base = types.start + 2;
    let mut groups = Vec::new();
    for (i, row) in array_items(&types, "particle_types")?.iter().enumerate() {
        let body = direct_struct_fields(row)?;
        let name = native_name(&body)?;
        groups.push(group(
            format!("{} · {name}", i + 1),
            &format!("particle_types[{i}]."),
            &body,
            base,
            WEATHER,
        )?);
        base += row.len();
    }
    Ok(groups)
}

// Validate the combined fade envelope, including bounds left unchanged in the source.
fn check_fades(group: &ParticleGroup, changes: &Changes) -> Result<()> {
    for axis in ["distance", "height"] {
        let mut touched = false;
        let mut limits = Vec::new();
        for field in &group.fields {
            if field.path.ends_with(axis) && field.path.contains("].fade_") {
                let values = changes.get(&field.path);
                touched |= values.is_some();
                limits.push(
                    values
                        .unwrap_or(&field.values)
                        .first()
                        .copied()
                        .unwrap_or(f64::NAN),
                );
            }
        }
        if touched
            && (limits.len() != 4
                || !limits.iter().all(|v| v.is_finite())
                || limits[0] >= limits[1]
                || limits[1] > limits[2]
                || limits[2] >= limits[3]
                || (axis == "distance" && limits[3] <= 0.))
        {
            return invalid(format!("Check the {axis} fade. Finish fading in before fading out and give each fade a positive span."));
        }
    }
    Ok(())
}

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
        system: None,
        label,
        fields: result,
    })
}

pub fn native_particles(class: &str, fields: &str) -> Result<Vec<ParticleGroup>> {
    if class == "pctl" {
        return system_groups(fields);
    }
    if class == "wind" {
        return Ok(vec![group("Wind".into(), "", fields, 0, WIND)?]);
    }
    if class == "fog " {
        let mut groups = vec![group("Fog volume".into(), "", fields, 0, FOG)?];
        if number(fields, "layer_count")? > 0. && fields.lines().any(|s| s.starts_with("map (")) {
            groups.push(group("Screen layers".into(), "", fields, 0, SCREEN)?);
        }
        return Ok(groups);
    }
    if class == "rain" {
        return weather_groups(fields);
    }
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
        let parts = array_listing(&body, "parts")?;
        if parts.count > 32 {
            return invalid("Unknown Halo CE effect part layout");
        }
        let mut line = base + parts.start + 2;
        for (j, item) in array_items(&parts, "parts")?.iter().enumerate() {
            let values = direct_struct_fields(item)?;
            let target = values
                .lines()
                .find_map(|s| s.strip_prefix("type (")?.rsplit_once(')').map(|v| v.0))
                .unwrap_or("");
            // Match Forerunner effect_generate_part. Audio, light and damage
            // branches do not consume launch parameters.
            let mut spec = LAUNCH.to_vec();
            match target.rsplit_once('.').map(|x| x.1) {
                Some("particle_system") => (),
                Some("decal") => spec.push(("radius_modifier_bounds", 2)),
                Some(
                    "object"
                    | "scenery"
                    | "garbage"
                    | "equipment"
                    | "weapon"
                    | "vehicle"
                    | "biped"
                    | "projectile"
                    | "device_machine"
                    | "device_control"
                    | "device_light_fixture"
                    | "sound_scenery"
                    | "placeholder",
                ) => spec.push(("angular_velocity_bounds", 2)),
                _ => {
                    line += item.len();
                    continue;
                }
            }
            let mut part = group(
                format!("Event {} · Part {} · {}", i + 1, j + 1, target),
                &format!("{prefix}parts[{j}]."),
                &values,
                line,
                &spec,
            )?;
            part.system = target.strip_suffix(".particle_system").map(str::to_owned);
            result.push(part);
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
    for g in groups {
        check_fades(g, changes)?;
    }
    for field in groups.iter().flat_map(|g| &g.fields) {
        let Some(values) = changes.get(&field.path) else {
            continue;
        };
        let key = field.path.rsplit('.').next().unwrap();
        let nested_type = field.path.starts_with("particle_types[");
        let min = match key {
            "animation_rate" if nested_type => -(f32::MAX as f64),
            "rotation_rate"
            | "distance_to_water_plane"
            | "wind_velocity"
            | "start_distance_from_fog_plane" => -(f32::MAX as f64),
            name if name.ends_with("_height") => -(f32::MAX as f64),
            "velocity_bounds"
            | "angular_velocity_bounds"
            | "rotation_rate_multiplier"
            | "animation_rate_multiplier"
            | "relative_offset"
            | "angular_velocity"
            | "velocity" => -(f32::MAX as f64),
            _ => 0.,
        };
        let max = match key {
            // Forerunner effects.c stores each active emitter count in a byte.
            "count" => u8::MAX as f64,
            // Forerunner uses signed short target and live counts in particle_systems.c.
            "initial_particle_count" | "minimum_particle_count" | "particle_creation_rate" => {
                i16::MAX as f64
            }
            "color_multiplier" | "color_1" | "color_2" => 1.,
            "skip_fraction" | "tint_lower_bound" | "tint_upper_bound" => 1.,
            "velocity_cone_angle" => 180.,
            "animation_rate" if !nested_type => 90.,
            "color"
            | "maximum_density"
            | "density_gradient"
            | "rotation_multiplier"
            | "strafing_multiplier"
            | "zoom_multiplier"
            | "wind_acceleration_weight"
            | "wind_perpendicular_weight"
            | "color_lower_bound"
            | "color_upper_bound"
            | "acceleration_turning_rate"
            | "local_variation_weight"
            | "damping" => 1.,
            "variation_area" => 360.,
            "screen_layers_color" => 255.,
            _ => f32::MAX as f64,
        };
        if values.len() != field.values.len()
            || values.iter().any(|v| {
                !(min..=max).contains(v)
                    || matches!(
                        key,
                        "count" | "initial_particle_count" | "screen_layers_color"
                    ) && v.fract() != 0.
                    || matches!(
                        key,
                        "radius_animation" | "fade_start_size" | "fade_end_size"
                    ) && *v == 0.
            })
            || values.len() == 2
                && !matches!(
                    key,
                    "radius_animation" | "variation_area" | "density_gradient"
                )
                && values[0] > values[1]
        {
            return invalid(format!("Check the range and units for {}", field.path));
        }
        let encoded = values
            .iter()
            .map(|v| {
                if matches!(
                    key,
                    "angular_velocity_bounds"
                        | "angular_velocity"
                        | "velocity_cone_angle"
                        | "variation_area"
                        | "rotation_rate"
                ) {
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
    let has = |key: &str| before.lines().any(|l| l.starts_with(key));
    let class = if has("variation_area (") {
        "wind"
    } else if has("maximum_density (") {
        "fog "
    } else if has("system_update_physics (") {
        "pctl"
    } else if has("particle_types[") {
        "rain"
    } else if has("events[") {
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
