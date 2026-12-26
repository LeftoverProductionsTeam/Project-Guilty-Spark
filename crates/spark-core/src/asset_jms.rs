//! Static CE JMS 8200 source → Workshop OBJ. No bitmap paths are opened.
use crate::{invalid, Result, SparkError};
use std::fmt::Write;

const LIMIT: usize = 64 * 1024 * 1024;

// Numeric fields may be packed into vectors or split across lines. Names and
// bitmap references use the whole line, including embedded spaces.
struct Reader<'a> {
    lines: std::str::Lines<'a>,
    pending: std::str::SplitAsciiWhitespace<'a>,
    line: usize,
}

impl<'a> Reader<'a> {
    fn error(&self, message: &str) -> SparkError {
        SparkError::Invalid(format!("CE JMS line {}: {message}", self.line))
    }

    fn record(&mut self, field: &str) -> Result<&'a str> {
        if self.pending.next().is_some() {
            return Err(self.error(&format!("unexpected data before {field}")));
        }
        for line in self.lines.by_ref() {
            self.line += 1;
            let text = line.trim_matches([' ', '\t']);
            if !text.is_empty() && !text.starts_with(';') {
                return Ok(text);
            }
        }
        Err(self.error(&format!("missing {field} at end of file")))
    }

    fn name(&mut self, field: &str, limit: usize) -> Result<&'a str> {
        let value = self.record(field)?;
        if value.len() > limit || value.chars().any(char::is_control) {
            return Err(self.error(&format!("invalid {field} (maximum {limit} bytes)")));
        }
        Ok(value)
    }

    fn number<T: std::str::FromStr>(&mut self, field: &str) -> Result<T> {
        if self.pending.clone().next().is_none() {
            self.pending = self.record(field)?.split_ascii_whitespace();
        }
        self.pending
            .next()
            .filter(|s| s.len() <= 64)
            .and_then(|s| s.parse().ok())
            .ok_or_else(|| self.error(&format!("invalid {field}")))
    }

    fn integer(&mut self, field: &str, min: i64, max: i64) -> Result<i64> {
        let n = self.number(field)?;
        if !(min..=max).contains(&n) {
            return Err(self.error(&format!("{field} must be in {min}..={max}, got {n}")));
        }
        Ok(n)
    }

    fn floats<const N: usize>(&mut self, field: &str) -> Result<[f32; N]> {
        let mut values = [0.; N];
        for value in &mut values {
            let n: f64 = self.number(field)?;
            if !n.is_finite() || n.abs() > 1e7 || (n != 0. && n as f32 == 0.) {
                return Err(self.error(&format!("non-finite or out-of-range {field}")));
            }
            *value = n as f32;
        }
        Ok(values)
    }
}

/// Invert model_build's source conventions. V inversion and winding reversal
/// belong to the subsequent native cache compilation, never this conversion.
pub fn static_jms_to_obj(bytes: &[u8]) -> Result<String> {
    decode_static(bytes, 100.)
}

// H1A Tool's FBX converter writes centimetres. Native artist-authored JMS
// already uses 100 source units per Halo unit and needs no metric correction.
pub fn converted_fbx_to_obj(bytes: &[u8]) -> Result<String> {
    decode_static(bytes, 304.8)
}

fn decode_static(bytes: &[u8], units: f32) -> Result<String> {
    if bytes.len() > LIMIT {
        return invalid("CE JMS source exceeds 64 MiB");
    }
    let text = std::str::from_utf8(bytes)
        .map_err(|_| SparkError::Invalid("CE JMS must be UTF-8 or ASCII text".into()))?;
    if text.contains('\0') {
        return invalid("CE JMS contains a NUL character");
    }
    let mut r = Reader {
        lines: text.trim_start_matches('\u{feff}').lines(),
        pending: "".split_ascii_whitespace(),
        line: 0,
    };
    r.integer("Halo CE JMS version", 8200, 8200)?;
    r.integer("node checksum", i32::MIN as i64, u32::MAX as i64)?;
    r.integer("static root node count (rigs unsupported)", 1, 1)?;
    r.name("root node name", 31)?;
    r.integer("root child", -1, -1)?;
    r.integer("root sibling", -1, -1)?;
    let [x, y, z, w] = r.floats("root rotation")?;
    let origin = r.floats::<3>("root translation")?;
    if [x, y, z] != [0.; 3] || w.abs() != 1. || origin != [0.; 3] {
        return Err(r.error("bake the root transform before static import"));
    }

    let count = r.integer("material count", 1, 256)?;
    let mut materials: Vec<&str> = Vec::new();
    let mut obj = String::new();
    for _ in 0..count {
        let raw = r.name("shader slot", 128)?;
        // Spark appends an explicit default permutation to numbered shaders
        // for Invader. The suffix is not part of the shader basename.
        let name = raw
            .strip_suffix(" 0")
            .filter(|s| s.ends_with(|c: char| c.is_ascii_digit()))
            .unwrap_or(raw);
        if name.contains(['#', '/', '\\', ':'])
            || matches!(name, "." | "..")
            || name.chars().any(|c| c.is_whitespace() && c != ' ')
        {
            return Err(r.error("unsafe shader slot name; use a plain OBJ material name"));
        }
        if materials
            .iter()
            .any(|other| other.eq_ignore_ascii_case(name))
        {
            return Err(r.error("duplicate shader slot names cannot be distinguished in OBJ"));
        }
        materials.push(name);
        // parse_obj records slots in declaration order, independently of face order.
        writeln!(obj, "usemtl {name}").unwrap();
        r.name("bitmap reference", 4096)?;
    }
    r.integer("marker count (static OBJ cannot store markers)", 0, 0)?;
    r.integer("static region count", 1, 1)?;
    r.name("region name", 31)?;
    let vertices = r.integer("vertex count", 3, 1_000_000)?;
    for _ in 0..vertices {
        r.integer("primary node index", 0, 0)?;
        let [x, y, z] = r.floats::<3>("vertex position")?.map(|p| p / units);
        let [i, j, k] = r.floats("vertex normal")?;
        if i * i + j * j + k * k < 1e-12 {
            return Err(r.error("vertex normal has zero length"));
        }
        r.integer("secondary node index", -1, -1)?;
        if r.floats::<1>("secondary weight")?[0] != 0. {
            return Err(r.error("static OBJ cannot preserve secondary node weights"));
        }
        let [u, v, w] = r.floats("texture coordinate")?;
        if w != 0. {
            return Err(r.error("static OBJ requires two-dimensional UVs (W must be zero)"));
        }
        writeln!(obj, "v {x} {y} {z}\nvt {u} {v}\nvn {i} {j} {k}").unwrap();
        if obj.len() > LIMIT {
            return invalid("Converted JMS exceeds the 64 MiB OBJ limit");
        }
    }

    let triangles = r.integer("triangle count", 1, 2_000_000)?;
    let mut previous = None;
    let mut parts = 0;
    for _ in 0..triangles {
        r.integer("triangle region", 0, 0)?;
        let slot = r.integer("triangle shader slot", 0, count - 1)? as usize;
        if previous != Some(slot) {
            parts += 1;
            if parts > 8192 {
                return Err(r.error("OBJ exceeds 8192 consecutive material groups"));
            }
            writeln!(obj, "usemtl {}", materials[slot]).unwrap();
            previous = Some(slot);
        }
        let mut corner = || {
            r.integer("triangle vertex index", 0, vertices - 1)
                .map(|i| i + 1)
        };
        let [a, b, c] = [corner()?, corner()?, corner()?];
        if a == b || b == c || c == a {
            return Err(r.error("triangle repeats a vertex index"));
        }
        writeln!(obj, "f {a}/{a}/{a} {b}/{b}/{b} {c}/{c}/{c}").unwrap();
        if obj.len() > LIMIT {
            return invalid("Converted JMS exceeds the 64 MiB OBJ limit");
        }
    }
    if r.pending.next().is_some()
        || r.lines.any(|line| {
            let line = line.trim();
            !line.is_empty() && !line.starts_with(';')
        })
    {
        return invalid("Unexpected data after CE JMS triangles");
    }
    Ok(obj)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SOURCE: &str = "\
8200
-1
1
frame
-1
-1
0\t0\t0\t1
0\t0\t0
2
red steel
<none>
metal2 0
C:\\textures\\never read.tif
0
1
__unnamed
4
0
-50\t0\t0
0\t0\t1
-1
0
-2
3.5
0
0
100 0 0
0 0 1
-1
0
1 0 0
0
100 100 0
0 0 1
-1
0
1 1 0
0
-50 100 0
0 0 1
-1
0
0 1 0
2
0
1
0\t1\t2
0
0
0\t2\t3
";

    #[test]
    fn static_source_roundtrips_units_winding_uvs_normals_and_shader_slots() {
        let crlf = format!("\u{feff}{}", SOURCE.replace('\n', "\r\n"));
        let obj = static_jms_to_obj(crlf.as_bytes()).unwrap();
        assert!(!obj.contains("never read"));
        let imported = crate::assets::parse_obj(&obj).unwrap();
        assert!(imported.complete_uvs);
        assert_eq!(imported.materials, ["red steel", "metal2"]);
        let mesh = imported.mesh;
        assert_eq!(
            mesh.positions,
            [-0.5, 0., 0., 1., 0., 0., 1., 1., 0., -0.5, 1., 0.]
        );
        assert_eq!(mesh.indices, [0, 1, 2, 0, 2, 3]);
        assert_eq!(mesh.uvs, [-2., 3.5, 1., 0., 1., 1., 0., 1.]);
        assert_eq!(mesh.normals, [0., 0., 1.].repeat(4));
        assert_eq!(mesh.parts.len(), 2);
        assert_eq!(mesh.parts[0].name, "metal2");
        assert_eq!(mesh.parts[1].name, "red steel");
        assert_eq!(mesh.parts[1].index_start, 3);
    }

    fn rejects(from: &str, to: &str, expected: &str) {
        let source = SOURCE.replacen(from, to, 1);
        assert_ne!(source, SOURCE);
        let err = static_jms_to_obj(source.as_bytes())
            .unwrap_err()
            .to_string();
        assert!(err.contains(expected), "expected {expected}, got {err}");
    }

    #[test]
    fn rejects_lossy_static_conversion() {
        rejects("8200", "8210", "version");
        rejects("1\nframe", "2\nframe", "rigs");
        rejects("0\t0\t0\t1", "0\t1\t0\t0", "root transform");
        rejects("tif\n0", "tif\n1", "marker count");
        rejects("1\n__unnamed", "2\n__unnamed", "region count");
        rejects("4\n0\n-50", "4\n1\n-50", "primary node");
        rejects("-1\n0\n-2", "1\n0\n-2", "secondary node");
        rejects("-1\n0\n-2", "-1\n0.25\n-2", "weights");
        rejects("3.5\n0", "3.5\n1", "UVs");
    }

    #[test]
    fn rejects_unsafe_or_malformed_input() {
        rejects("red steel", "red #steel", "unsafe");
        rejects("red steel", "metal2", "duplicate");
        rejects("4\n0\n-50", "1000001\n0\n-50", "vertex count");
        rejects("-50\t", "1e30\t", "position");
        rejects("-2\n3.5", "-2\nNaN", "texture coordinate");
        rejects("0\t1\t2", "0\t1\t4", "vertex index");
        rejects("0\t1\t2", "0\t1\t1", "repeats");
        rejects("1\n0\t1\t2", "2\n0\t1\t2", "shader slot");
        rejects("0\t2\t3", "0\t2", "missing");
        rejects("0\t2\t3", "0\t2\t3\n1", "after CE JMS");
        assert!(static_jms_to_obj(&[0xff]).is_err());
        assert!(static_jms_to_obj(b"8200\0").is_err());
    }
}
