//! Three-way Workshop source merging. A brush's topology/material faces stay
//! atomic; independent brushes, transforms and portals can be edited together.
use crate::{
    bsp_workshop::{fitted_section, Brush, Portal, Workshop},
    invalid, Result,
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BrushTransform {
    pub brush_id: String,
    pub position: [f64; 3],
    pub rotation: [f64; 3],
    pub scale: [f64; 3],
}
impl BrushTransform {
    pub fn validate(&self, document: &crate::quickforge::QuickForgeDocument) -> Result<()> {
        let mut doc = document.clone();
        let brush = doc
            .workshop
            .as_mut()
            .and_then(|w| w.brushes.iter_mut().find(|b| b.id == self.brush_id))
            .ok_or_else(|| {
                crate::SparkError::Invalid(
                    "The preview brush is not in the acknowledged Workshop source".into(),
                )
            })?;
        brush.position = self.position;
        brush.rotation = self.rotation;
        brush.scale = self.scale;
        crate::bsp_workshop::validate_source(&doc)
    }
}

fn field<T: Clone + PartialEq>(base: &T, next: &T, current: &T, target: &str) -> Result<T> {
    if next == base {
        return Ok(current.clone());
    }
    if current != base && current != next {
        return invalid(format!(
            "Concurrent Workshop conflict: {target}. Your draft was retained."
        ));
    }
    Ok(next.clone())
}
fn vector(base: &[f64; 3], next: &[f64; 3], current: &[f64; 3], target: &str) -> Result<[f64; 3]> {
    let mut result = *current;
    for axis in 0..3 {
        result[axis] = field(
            &base[axis],
            &next[axis],
            &current[axis],
            &format!("{target}/{axis}"),
        )?;
    }
    Ok(result)
}
fn shape_equal(a: &Brush, b: &Brush) -> bool {
    a.role == b.role && a.vertices == b.vertices && a.faces == b.faces
}
fn brush(base: &Brush, next: &Brush, current: &Brush) -> Result<Brush> {
    let target = format!("workshop/brushes/{}", base.id);
    let mut out = current.clone();
    if !shape_equal(base, next) {
        if !shape_equal(current, base) && !shape_equal(current, next) {
            return invalid(format!("Concurrent Workshop topology/material conflict: {target}. Keep both drafts and review the whole brush."));
        }
        out.role = next.role.clone();
        out.vertices = next.vertices.clone();
        out.faces = next.faces.clone();
    }
    out.world_uv = field(
        &base.world_uv,
        &next.world_uv,
        &current.world_uv,
        &format!("{target}/worldUv"),
    )?;
    out.name = field(
        &base.name,
        &next.name,
        &current.name,
        &format!("{target}/name"),
    )?;
    out.position = vector(
        &base.position,
        &next.position,
        &current.position,
        &format!("{target}/position"),
    )?;
    out.rotation = vector(
        &base.rotation,
        &next.rotation,
        &current.rotation,
        &format!("{target}/rotation"),
    )?;
    out.scale = vector(
        &base.scale,
        &next.scale,
        &current.scale,
        &format!("{target}/scale"),
    )?;
    Ok(out)
}
fn rows<T: Clone + PartialEq>(
    base: &[T],
    next: &[T],
    current: &[T],
    id: impl Fn(&T) -> &str,
    merge: impl Fn(&T, &T, &T) -> Result<T>,
    target: &str,
) -> Result<Vec<T>> {
    let mut out = current.to_vec();
    // Match the editor's authored order, including the numbers shown for
    // portals. The set deduplicates keys without sorting the new entries.
    let mut seen = BTreeSet::new();
    for key in base.iter().chain(next).map(&id) {
        if !seen.insert(key) {
            continue;
        }
        let b = base.iter().find(|v| id(v) == key);
        let n = next.iter().find(|v| id(v) == key);
        if b == n {
            continue;
        }
        let index = out.iter().position(|v| id(v) == key);
        match (b,n,index) {
            (None, Some(v), None) => {
                let slot = next.iter()
                    .skip_while(|row| id(row) != key)
                    .skip(1)
                    .find_map(|row| out.iter().position(|value| id(value) == id(row)))
                    .unwrap_or(out.len());
                out.insert(slot, v.clone());
            }
            (None,Some(v),Some(i)) if out[i]==*v => {},
            (Some(b),Some(n),Some(i)) => out[i]=merge(b,n,&out[i])?,
            (Some(b),None,Some(i)) if out[i]==*b => {out.remove(i);},
            (Some(_),None,None) => {},
            _ => return invalid(format!("Concurrent Workshop edit/delete conflict: {target}/{key}. Your draft was retained.")),
        }
    }
    Ok(out)
}
// Attached coordinates are derived from the brush and fit. Detached
// coordinates remain authored, with the same conflict rules as before.
fn portal_edits(workshop: &Workshop) -> Vec<Portal> {
    workshop.portals.iter().cloned().map(|mut p| {
        if p.fit.is_some() {
            p.points.clear();
        }
        p
    }).collect()
}

fn same_section(a: &[[f64; 3]], b: &[[f64; 3]]) -> bool {
    a.len() == b.len() && (0..b.len()).any(|i| a.iter().enumerate().all(|(j, p)| {
        let q = b[(i + j) % b.len()];
        (0..3).map(|k| (p[k] - q[k]).powi(2)).sum::<f64>() < 1e-10
    }))
}

fn project_portals(mut out: Workshop, next: &Workshop, current: &Workshop) -> Result<Workshop> {
    const CONFLICT: &str = "The portal wall changed. Review the passage and fit the portal again.";
    for portal in &mut out.portals {
        let Some(fit) = &portal.fit else { continue };
        let Some(brush) = out.brushes.iter().find(|b| b.id == fit.brush_id) else {
            return invalid(CONFLICT);
        };
        let Some(anchor) = brush.faces.iter().find(|f| f.id == fit.face_id) else {
            return invalid(CONFLICT);
        };
        let points = fitted_section(brush, fit)?;
        let mut supported = false;
        for source in [next, current] {
            let Some(saved) = source.portals.iter().find(|p| p.id == portal.id && p.fit == portal.fit) else {
                continue;
            };
            let Some(owner) = source.brushes.iter().find(|b| b.id == fit.brush_id) else {
                continue;
            };
            if !owner.faces.iter().any(|f| f.id == fit.face_id && f.vertices == anchor.vertices) {
                continue;
            }
            supported = true;
            if same_section(&saved.points, &points) {
                // Also check the other author's outline. The order of
                // proposals must not decide whether a reversal is accepted.
                if portal.points.is_empty() {
                    portal.points = saved.points.clone();
                }
                continue;
            }
            if !same_section(&saved.points, &fitted_section(owner, fit)?) {
                return invalid(CONFLICT);
            }
        }
        if !supported {
            return invalid(CONFLICT);
        }
        if portal.points.is_empty() {
            portal.points = points;
        }
    }
    Ok(out)
}

pub fn merge(
    base: &Option<Workshop>,
    next: &Option<Workshop>,
    current: &Option<Workshop>,
) -> Result<Option<Workshop>> {
    if next == base {
        return Ok(current.clone());
    }
    match (base, next, current) {
        (Some(b), Some(n), Some(c)) => project_portals(Workshop {
            schema_version: field(
                &b.schema_version,
                &n.schema_version,
                &c.schema_version,
                "workshop/schema",
            )?,
            brushes: rows(
                &b.brushes,
                &n.brushes,
                &c.brushes,
                |v| &v.id,
                brush,
                "workshop/brushes",
            )?,
            portals: rows(
                &portal_edits(b),
                &portal_edits(n),
                &portal_edits(c),
                |v| &v.id,
                |b, n, c| field(b, n, c, &format!("workshop/portals/{}", b.id)),
                "workshop/portals",
            )?,
        }, n, c).map(Some),
        _ => field(base, next, current, "workshop/schema"),
    }
}
pub fn structural_targets(base: &Option<Workshop>, next: &Option<Workshop>) -> Vec<String> {
    let (Some(b), Some(n)) = (base, next) else {
        return if base == next {
            vec![]
        } else {
            vec!["workshop/schema".into()]
        };
    };
    let mut targets = Vec::new();
    let ids: BTreeSet<_> = b.brushes.iter().chain(&n.brushes).map(|v| &v.id).collect();
    for id in ids {
        if match (
            b.brushes.iter().find(|v| &v.id == id),
            n.brushes.iter().find(|v| &v.id == id),
        ) {
            (Some(b), Some(n)) => !shape_equal(b, n),
            _ => true,
        } {
            targets.push(format!("workshop/brushes/{id}/structure"));
        }
    }
    // Match the merge contract. A fitted ring is derived from the passage,
    // so translating that passage must not acquire the slider author's lease.
    // Fixed rings, changes of attachment/material and deletion remain exclusive.
    let before = portal_edits(b);
    let after = portal_edits(n);
    let ids: BTreeSet<_> = before.iter().chain(&after).map(|v| &v.id).collect();
    for id in ids {
        if before.iter().find(|v| &v.id == id) != after.iter().find(|v| &v.id == id) {
            targets.push(format!("workshop/portals/{id}/structure"));
        }
    }
    targets
}
