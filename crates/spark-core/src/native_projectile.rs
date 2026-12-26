//! CE projectile responses in Invader HEK MaterialType order. Invader owns all tag I/O.
use super::*;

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
pub struct ImpactResponse {
    pub material: usize,
    pub name: String,
    pub default_response: String,
    pub potential_response: String,
    pub skip_fraction: f32,
}

impl ImpactResponse {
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
                material,
                name: MATERIALS[material].into(),
                default_response: selected_native_enum(&fields, "default_response", &CHOICES)?,
                potential_response: selected_native_enum(&fields, "potential_response", &CHOICES)?,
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
    for name in ["default_response", "potential_response"] {
        let (_, choices) = native_children(&fields, name, "enum", CHOICES.len())?;
        allowed.extend(choices.iter().map(|(i, _)| base + i));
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
