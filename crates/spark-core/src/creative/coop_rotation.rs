//! Spark project validation for the private Forerunner rotation protocol.
//! Compatibility reference only: Project Forerunner cde21677d3442fad9a182d923f91b14ac34c833e,
//! port/linux/src/server_rotation.c. No server source or local file identities are embedded.
use super::{invalid, valid_id, HashSet, Result};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CoopRotationEntry {
    pub id: String,
    pub level: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub difficulty: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub riding: Option<bool>,
}

/// Only canonical level identifiers, never absolute filenames or rotation syntax.
pub fn valid_coop_level(level: &str) -> bool {
    if level.len() > 127 || level.bytes().any(|b| {
        !(b' '..=b'~').contains(&b) || b"\"',;:*?<>|/".contains(&b)
    }) {
        return false;
    }
    let component = |s: &str| {
        !s.is_empty() && s.trim() == s && !s.ends_with('.') && !s.to_ascii_lowercase().ends_with(".map")
    };
    let plain = |s: &str| {
        !s.starts_with('.') && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_.-".contains(&b))
    };
    let mut parts = level.split('\\');
    let mission = match (parts.next(), parts.next(), parts.next(), parts.next()) {
        (Some("levels"), Some(dir), Some(name), None) if dir == name && plain(name) => name,
        (Some("custom_maps"), Some(name), None, None) if plain(name) => name,
        (Some("mcc_maps"), Some(name), None, None) if level.len() <= 63 => name,
        (Some("mcc_maps"), Some(package), Some(name), None)
            if level.len() <= 63 && component(package) => name,
        _ => return false,
    };
    component(mission) && !["ui", "loc", "bitmaps", "sounds"].iter()
        .any(|reserved| mission.eq_ignore_ascii_case(reserved))
}

impl CoopRotationEntry {
    /// Leave inherited host settings out, including when a later row overrides them.
    pub fn rotation_token(&self) -> Result<String> {
        if !valid_coop_level(&self.level) {
            return invalid("Choose a valid Xbox, Custom Edition or MCC campaign level for co-op");
        }
        let mut token = format!("{}:coop", self.level);
        if let Some(value) = self.difficulty.as_deref() {
            if !matches!(value, "easy" | "normal" | "hard" | "impossible") {
                return invalid("Choose an available co-op difficulty or inherit the host setting");
            }
            token.push_str("+difficulty=");
            token.push_str(value);
        }
        if let Some(riding) = self.riding {
            token.push_str(if riding { "+riding=true" } else { "+riding=false" });
        }
        if token.len() > 255 {
            return invalid("A co-op rotation entry exceeds 255 bytes");
        }
        Ok(token)
    }
}

pub(super) fn validate<'a>(rows: &'a [CoopRotationEntry], ids: &mut HashSet<&'a String>) -> Result<()> {
    if rows.len() > 64 {
        return invalid("A co-op rotation can contain at most 64 missions");
    }
    let mut bytes = rows.len().saturating_sub(1); // one comma between adjacent entries
    for row in rows {
        if !valid_id(&row.id) || !ids.insert(&row.id) {
            return invalid("Each co-op rotation entry needs a unique Creator Studio identity");
        }
        bytes += row.rotation_token()?.len();
        if bytes > 4096 {
            return invalid("The co-op rotation exceeds 4096 bytes. Shorten it or remove a mission.");
        }
    }
    Ok(())
}

#[test]
fn coop_level_admits_only_canonical_campaign_identifiers() {
    for level in [
        r"levels\b30\b30", r"levels\a-1.2\a-1.2", r"custom_maps\mission_1",
        r"mcc_maps\Lost Valley", r"mcc_maps\Pack + One\Part 2",
    ] {
        assert!(valid_coop_level(level), "{level}");
    }
    for level in [
        "", r"levels\b30", r"levels\b30\a10", r"levels\B30\B30", r"levels\ui\ui",
        r"custom_maps\name.map", r"custom_maps\.hidden", r"custom_maps\name.",
        r"custom_maps\A", r"custom_maps\pack\a", r"custom_maps\lost valley",
        r"custom_maps\bitmaps", r"custom_maps\sounds", r"mcc_maps\LOC",
        r"mcc_maps\pack\UI", r"mcc_maps\pack\Mission.MAP", r"mcc_maps\\level",
        r"mcc_maps\..", r"mcc_maps\..\level", r"mcc_maps\package.\level",
        r"mcc_maps\package \level", r"mcc_maps\ level", r"mcc_maps\level ",
        r"mcc_maps\a\b\c", r"mcc_maps\game:coop", r"mcc_maps\é",
    ] {
        assert!(!valid_coop_level(level), "{level}");
    }
    for bad in "\"',;:*?<>|/\r\n\t\0\x7f".chars() {
        assert!(!valid_coop_level(&format!("mcc_maps\\a{bad}b")));
    }
    for (prefix, limit) in [("custom_maps\\", 127), ("mcc_maps\\", 63)] {
        let level = format!("{prefix}{}", "a".repeat(limit - prefix.len()));
        assert!(valid_coop_level(&level));
        assert!(!valid_coop_level(&(level + "b")));
    }
}
