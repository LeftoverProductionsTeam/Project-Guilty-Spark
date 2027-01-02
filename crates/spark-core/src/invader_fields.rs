// Spark adapter for SnowyMouse/Invader edit.cpp -L and -S. Invader owns
// the schemas, dependencies, binary decoding and HEK serialization.
use super::{invalid, FieldDifference, Result};
use serde::Serialize;
use std::{collections::BTreeMap, path::Path};

#[derive(Serialize, Debug)]
pub struct SourceField {
    path: String,
    kind: String,
    value: String,
    choices: Vec<String>,
    #[serde(skip)]
    lines: Vec<usize>,
}
pub type Changes = BTreeMap<String, String>;

pub fn available(class: &str) -> bool {
    // Never bypass the scenario ownership, terminal wiring or resource writers.
    !matches!(
        class,
        "scnr"
            | "sbsp"
            | "ctrl"
            | "mach"
            | "bitm"
            | "mod2"
            | "mode"
            | "antr"
            | "snd!"
            | "font"
            | "ustr"
            | "str#"
            | "hmt "
    )
}
fn symbol(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
}
fn valid_number(kind: &str, s: &str) -> bool {
    let kind = kind.trim_end_matches(" (bounds)");
    match kind {
        "int8" => s.parse::<i8>().is_ok(),
        "int16" | "point2d (integer)" | "rectangle2d (float)" => s.parse::<i16>().is_ok(),
        "int32" => s.parse::<i32>().is_ok(),
        "uint8" | "color (A8R8G8B8)" => s.parse::<u8>().is_ok(),
        "uint16" => s.parse::<u16>().is_ok(),
        "uint32" => s.parse::<u32>().is_ok(),
        "bitfield" => matches!(s, "0" | "1"),
        "float32"
        | "angle (float32)"
        | "color (ARGB float32)"
        | "color (RGB float32)"
        | "point2d (float32)"
        | "point3d (float32)"
        | "plane2d (float32)"
        | "plane3d (float32)"
        | "quaternion (float32)"
        | "matrix (float32)"
        | "vector2d (float)"
        | "vector3d (float)"
        | "euler2d (float)"
        | "euler3d (float)" => s.parse::<f32>().is_ok_and(f32::is_finite),
        _ => false,
    }
}

#[derive(Serialize, Debug)]
pub struct SourceBlock {
    path: String,
    count: usize,
    #[serde(skip)]
    line: usize,
}
#[derive(serde::Deserialize, Serialize, Clone, Debug, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct AppendBlock {
    path: String,
    copy_from: Option<usize>,
}
fn normalized(raw: &str) -> (usize, &str) {
    let body = raw.trim_start_matches([' ', '│', '├', '└', '─']);
    (raw[..raw.len() - body.len()].chars().count(), body)
}
impl AppendBlock {
    fn locate(&self, text: &str) -> Result<SourceBlock> {
        let (_, blocks) = schema("", text);
        let mut matches = blocks.into_iter().filter(|b| b.path == self.path);
        let Some(block) = matches.next() else {
            return invalid("Refresh the native tag to find this block");
        };
        if matches.next().is_some() || self.copy_from.is_some_and(|i| i >= block.count) {
            return invalid("Choose an existing row in a unique native block");
        }
        Ok(block)
    }
    pub(super) fn arguments(&self, tags: &Path, tag: &str, before: &str) -> Result<Vec<String>> {
        let block = self.locate(before)?;
        let mut args = vec!["-t".into(), tags.to_string_lossy().into_owned()];
        if let Some(i) = self.copy_from {
            args.extend(["-c".into(), format!("{}[{i}]", block.path), "end".into()]);
        } else {
            args.extend(["-I".into(), block.path, "1".into(), "end".into()]);
        }
        args.push(tag.into());
        Ok(args)
    }
    pub(super) fn review(&self, before: &str, after: &str) -> Result<Vec<FieldDifference>> {
        let old = self.locate(before)?;
        let new = self.locate(after)?;
        if old.line != new.line || old.count.checked_add(1) != Some(new.count) {
            return invalid("Invader did not append exactly one row to the selected block");
        }
        let a = before.lines().map(normalized).collect::<Vec<_>>();
        let b = after.lines().map(normalized).collect::<Vec<_>>();
        let depth = a[old.line].0;
        let name = self.path.rsplit('.').next().unwrap();
        let start = old.line + 1;
        let end = |lines: &[(usize, &str)]| {
            start
                + lines[start..]
                    .iter()
                    .take_while(|(d, _)| *d > depth)
                    .count()
        };
        let ae = end(&a);
        let be = end(&b);
        let is_row = |s: &str, i: usize| {
            s.split_whitespace()
                .eq([format!("{name}[{i}]").as_str(), "struct"])
        };
        if b[new.line].0 != depth
            || be <= ae
            || a[..old.line] != b[..old.line]
            || a[start..ae] != b[start..ae]
            || a[ae..] != b[be..]
            || b[ae].0 != depth + 4
            || !is_row(b[ae].1, old.count)
            || b[ae + 1..be].iter().any(|(d, _)| *d <= depth + 4)
        {
            return invalid(
                "Other native fields changed during the append. The original is unchanged.",
            );
        }
        let entries = a[start..ae]
            .iter()
            .enumerate()
            .filter(|(_, line)| line.0 == depth + 4)
            .collect::<Vec<_>>();
        if entries.len() != old.count
            || entries
                .iter()
                .enumerate()
                .any(|(i, (_, line))| !is_row(line.1, i))
        {
            return invalid("Invader did not list all the existing block rows");
        }
        if let Some(i) = self.copy_from {
            let first = start + entries[i].0 + 1;
            let last = entries.get(i + 1).map_or(ae, |e| start + e.0);
            if a[first..last] != b[ae + 1..be] {
                return invalid("The new row does not match the selected native fields");
            }
        }
        Ok(vec![FieldDifference {
            before: format!("{}: {} rows", self.path, old.count),
            after: format!(
                "{}: {} rows ({})",
                self.path,
                new.count,
                self.copy_from.map_or_else(
                    || "new defaults".into(),
                    |i| format!("copy of row {}", i + 1)
                )
            ),
        }])
    }
}
pub fn inventory(class: &str, text: &str) -> Vec<SourceField> {
    schema(class, text).0
}
pub fn schema(class: &str, text: &str) -> (Vec<SourceField>, Vec<SourceBlock>) {
    let mut blocks = vec![];
    if !available(class) {
        return (vec![], blocks);
    }
    let mut rows: Vec<SourceField> = vec![];
    let mut parents: Vec<(String, &str)> = vec![];
    for (line, raw) in text.lines().enumerate() {
        let (indent, body) = normalized(raw);
        if indent % 4 != 0 {
            parents.clear();
            continue;
        }
        let depth = indent / 4;
        parents.truncate(depth);
        if depth != parents.len() {
            continue;
        }
        let (parent, scope) = parents
            .last()
            .map(|(s, k)| (s.as_str(), *k))
            .unwrap_or(("", "struct"));
        let Some((name, tail)) = body.split_once(' ') else {
            continue;
        };
        let tail = tail.trim();
        if scope == "enum" {
            let Some(row) = rows.last_mut() else { continue };
            if !symbol(name)
                || tail != "enum value"
                    && tail.strip_prefix("(*)").map(str::trim) != Some("enum value")
            {
                continue;
            }
            if tail.starts_with("(*)") {
                row.value.push_str(name);
            }
            row.choices.push(name.to_owned());
            row.lines.push(line);
            continue;
        }
        if let Some((base, index)) = name.trim_end_matches(']').split_once('[') {
            if !symbol(base) || !name.ends_with(']') || index.parse::<usize>().is_err() {
                continue;
            }
            if tail == "array" && scope == "struct" {
                blocks.push(SourceBlock {
                    path: format!("{parent}{base}"),
                    count: index.parse().unwrap(),
                    line,
                });
                parents.push((format!("{parent}{base}"), "array"))
            } else if tail == "struct"
                && scope == "array"
                && parent.rsplit('.').next() == Some(base)
            {
                parents.push((format!("{parent}[{index}]."), "struct"))
            }
            continue;
        }
        if !symbol(name) || !matches!(scope, "struct" | "bitmask") {
            continue;
        }
        let path = format!("{parent}{name}");
        if tail == "bitmask" {
            parents.push((format!("{path}."), "bitmask"));
            continue;
        }
        if tail == "enum" {
            parents.push((path.clone(), "enum"));
            rows.push(SourceField {
                path,
                kind: tail.into(),
                value: String::new(),
                choices: vec![],
                lines: vec![line],
            });
            continue;
        }
        // Invader omits the type column when the value reaches terminal width.
        // A native tag string holds at most 31 bytes. Never infer short references.
        let dep = if tail == "dependency" {
            Some("")
        } else {
            tail.strip_prefix('(')
                .and_then(|v| v.rsplit_once(')'))
                .and_then(|(v, k)| {
                    (k.trim() == "dependency"
                        || (k.trim().is_empty()
                            && v.len() > 31
                            && crate::tag_exchange::reference_class(v).is_some()))
                    .then_some(v)
                })
        };
        if let Some(value) = dep {
            rows.push(SourceField {
                path,
                kind: "dependency".into(),
                value: value.replace('\\', "/"),
                choices: vec![],
                lines: vec![line],
            });
            continue;
        }
        let Some((v, k)) = tail.strip_prefix('(').and_then(|v| v.split_once(')')) else {
            continue;
        };
        let kind = k.trim();
        if (scope == "bitmask") != (kind == "bitfield")
            || !v.split(',').all(|n| valid_number(kind, n.trim()))
        {
            continue;
        }
        rows.push(SourceField {
            path,
            kind: kind.into(),
            value: v.into(),
            choices: vec![],
            lines: vec![line],
        });
    }
    let mut counts = BTreeMap::new();
    for row in &rows {
        *counts.entry(row.path.clone()).or_insert(0) += 1;
    }
    rows.retain(|r| counts[&r.path] == 1 && (r.kind != "enum" || r.choices.contains(&r.value)));
    (rows, blocks)
}
pub fn reference_paths(
    class: &str,
    tag: &str,
    before: &str,
    changes: &Changes,
) -> Result<std::collections::BTreeSet<String>> {
    let mut roots = std::collections::BTreeSet::new();
    for field in inventory(class, before)
        .into_iter()
        .filter(|f| f.kind == "dependency")
    {
        if let Some(value) = changes.get(&field.path) {
            if !checked(&field, value) || value.eq_ignore_ascii_case(&tag.replace('\\', "/")) {
                return invalid(format!(
                    "Choose a different working tag of the same type for {}",
                    field.path
                ));
            }
            roots.insert(value.clone());
        }
    }
    Ok(roots)
}
fn checked(field: &SourceField, v: &str) -> bool {
    if field.kind == "dependency" {
        let class = crate::tag_exchange::reference_class(v);
        return !v.starts_with('-')
            && !v.contains('\\')
            && crate::safe_relative(v).is_ok()
            && class.is_some()
            && !field.value.eq_ignore_ascii_case(v)
            && (field.value.is_empty()
                || class == crate::tag_exchange::reference_class(&field.value));
    }
    if field.kind == "enum" {
        return field.choices.iter().any(|c| c == v);
    }
    field.value.split(',').count() == v.split(',').count()
        && v.split(',').all(|part| {
            let n = part.trim();
            n.bytes()
                .all(|b| b.is_ascii_digit() || matches!(b, b'.' | b'-'))
                && valid_number(&field.kind, n)
        })
}
pub(super) fn arguments(
    tags: &Path,
    class: &str,
    tag: &str,
    before: &str,
    changes: &Changes,
) -> Result<Vec<String>> {
    let mut args = vec!["-t".into(), tags.to_string_lossy().into_owned()];
    for field in inventory(class, before) {
        if let Some(v) = changes.get(&field.path) {
            if !checked(&field, v) {
                return invalid(format!(
                    "Check the type, range and component count for {}",
                    field.path
                ));
            }
            // Invader lists angles in degrees, while -S takes radians.
            let angle = field.kind.starts_with("angle ") || field.kind.starts_with("euler");
            let value = if field.kind == "dependency" {
                v.clone()
            } else if angle {
                v.split(',')
                    .map(|x| {
                        x.trim()
                            .parse::<f64>()
                            .expect("validated angle")
                            .to_radians()
                            .to_string()
                    })
                    .collect::<Vec<_>>()
                    .join(",")
            } else {
                v.split(',').map(str::trim).collect::<Vec<_>>().join(",")
            };
            args.extend(["-S".into(), field.path, value]);
        }
    }
    if changes.is_empty() || args.len() != 2 + 3 * changes.len() {
        return invalid(
            "The requested fields are missing or ambiguous. Inspect the native source again.",
        );
    }
    args.push(tag.into());
    Ok(args)
}
pub(super) fn review(before: &str, after: &str, changes: &Changes) -> Result<Vec<FieldDifference>> {
    let a = inventory("", before);
    let b = inventory("", after);
    let mut allowed = std::collections::BTreeSet::new();
    let mut diff = vec![];
    if a.len() != b.len() || before.lines().count() != after.lines().count() {
        return invalid("Invader changed the tag structure");
    }
    for (old, new) in a.iter().zip(&b) {
        if old.path != new.path
            || old.kind != new.kind
            || old.choices != new.choices
            || old.lines != new.lines
        {
            return invalid("Native field structure changed");
        }
        if let Some(v) = changes.get(&old.path) {
            let equal = if old.kind == "enum" || old.kind == "dependency" {
                v == &new.value
            } else {
                v.split(',').count() == new.value.split(',').count()
                    && v.split(',').zip(new.value.split(',')).all(|(x, y)| {
                        let (Ok(x), Ok(y)) = (x.trim().parse::<f64>(), y.trim().parse::<f64>())
                        else {
                            return false;
                        };
                        x == y
                            || old.kind.contains("float")
                                && (x - y).abs() <= 0.00000051 + x.abs() * f32::EPSILON as f64
                    })
            };
            if !checked(old, v) || !equal || old.value == new.value {
                return invalid(format!(
                    "Invader did not preserve the requested change to {}",
                    old.path
                ));
            }
            allowed.extend(old.lines.iter().copied());
            diff.push(FieldDifference {
                before: format!("{} = {}", old.path, old.value),
                after: format!("{} = {}", new.path, new.value),
            });
        }
    }
    if diff.is_empty()
        || diff.len() != changes.len()
        || before
            .lines()
            .zip(after.lines())
            .enumerate()
            .any(|(i, (a, b))| a != b && !allowed.contains(&i))
    {
        return invalid(
            "Other native fields changed during serialization. The original is unchanged.",
        );
    }
    Ok(diff)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn dependency_inventory() {
        let listing="model (objects\\old.gbxmodel) dependency\nmagazines[1] array\n    magazines[0] struct\n        reloading_effect (weapons\\example\\effects\\original, long effect.effect)\n";
        let key = "magazines[0].reloading_effect";
        let target = "effects/new, target.effect";
        let changes = Changes::from([(key.into(), target.into())]);
        assert!(reference_paths("weap", "held.weapon", listing, &changes)
            .unwrap()
            .contains(target));
        let after = listing.replace(
            "weapons\\example\\effects\\original, long effect.effect)",
            "effects\\new, target.effect) dependency",
        );
        assert_eq!(review(listing, &after, &changes).unwrap().len(), 1);
        assert!(
            arguments(Path::new("tags"), "weap", "held.weapon", listing, &changes)
                .unwrap()
                .contains(&target.to_owned())
        );
        for bad in [
            "../bad.effect",
            "-S.effect",
            "d:/bad.effect",
            "a.bitmap",
            "effects/aux.effect",
            "",
        ] {
            assert!(reference_paths(
                "weap",
                "held.weapon",
                listing,
                &Changes::from([(key.into(), bad.into())])
            )
            .is_err());
        }
    }
    #[test]
    fn invader_nested_inventory() {
        let text="magazines[1] array\n └──magazines[0] struct\n     ├──rounds_total_initial (30) int16\n     └──flags bitmask\n         └──automatic (0) bitfield\nmode enum\n ├──first (*)    enum value\n └──second enum value\n";
        let changes = BTreeMap::from([
            ("magazines[0].flags.automatic".into(), "1".into()),
            ("mode".into(), "second".into()),
        ]);
        let args = arguments(Path::new("tags"), "weap", "a.weapon", text, &changes).unwrap();
        assert_eq!(args[3], "magazines[0].flags.automatic");
        let after = text
            .replace("(0)", "(1)")
            .replace("first (*)", "first")
            .replace("second ", "second (*) ");
        assert_eq!(review(text, &after, &changes).unwrap().len(), 2);
        assert!(review(text, &after.replace("(30)", "(31)"), &changes).is_err());
        for v in ["9+1", "9999999", "NaN", "1,2", "-S"] {
            assert!(arguments(
                Path::new("tags"),
                "weap",
                "a.weapon",
                text,
                &BTreeMap::from([("magazines[0].rounds_total_initial".into(), v.into())])
            )
            .is_err());
        }
    }
    #[test]
    #[ignore = "Requires local Invader editor"]
    fn invader_native_roundtrip() {
        let tool = std::env::var_os("SPARK_INVADER_EDIT").unwrap();
        let dir = tempfile::tempdir_in(std::env::var_os("SPARK_GENERATED_ROOT").unwrap()).unwrap();
        let tags = dir.path();
        let run = |args: &[String]| {
            let out = std::process::Command::new(&tool)
                .args(args)
                .output()
                .unwrap();
            assert!(
                out.status.success(),
                "{}",
                String::from_utf8_lossy(&out.stderr)
            );
            String::from_utf8(out.stdout).unwrap()
        };
        let tag = "native.weapon";
        let list = vec![
            "-t".into(),
            tags.to_string_lossy().into_owned(),
            "-L".into(),
            tag.into(),
        ];
        let mut create = list.clone();
        create.splice(
            2..3,
            ["-N", "-I", "magazines", "1", "end"].map(String::from),
        );
        run(&create);
        let before = run(&list);
        let mut changes = BTreeMap::from([
            ("magazines[0].rounds_total_initial".into(), "15".into()),
            ("magazines[0].rounds_reserved_maximum".into(), "30".into()),
        ]);
        let fields = inventory("weap", &before);
        let reference = "magazines[0].reloading_effect";
        assert!(fields
            .iter()
            .any(|f| f.path == reference && f.kind == "dependency"));
        changes.insert(
            reference.into(),
            "effects/shared/long reference, tested by native serializer.effect".into(),
        );
        changes.insert(
            "magazines[0].flags.wastes_rounds_when_reloaded".into(),
            "1".into(),
        );
        let row = fields
            .iter()
            .find(|f| f.choices.len() > 1)
            .expect("native enum");
        changes.insert(
            row.path.clone(),
            row.choices
                .iter()
                .find(|v| **v != row.value)
                .unwrap()
                .clone(),
        );
        eprintln!(
            "Invader returned {} editable fields including {}",
            fields.len(),
            row.path
        );
        let args = arguments(tags, "weap", tag, &before, &changes).unwrap();
        run(&args);
        let mut current = run(&list);
        assert_eq!(
            review(&before, &current, &changes).unwrap().len(),
            changes.len()
        );
        for (path, copy_from) in [
            ("magazines[0].magazine_objects", None),
            ("magazines", Some(0)),
            ("triggers", None),
        ] {
            let edit = AppendBlock {
                path: path.into(),
                copy_from,
            };
            run(&edit.arguments(tags, tag, &current).unwrap());
            let next = run(&list);
            edit.review(&current, &next).unwrap();
            assert!(edit
                .review(
                    &current,
                    &next.replace("rounds_total_initial (15)", "rounds_total_initial (16)")
                )
                .is_err());
            current = next;
        }
    }
}
