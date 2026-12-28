pub mod archive;
pub mod batch_edit;
pub mod appearance;
pub mod assets;
pub mod asset_reduction;
pub mod asset_sources;
mod asset_jms;
mod asset_gltf;
pub mod asset_transfer;
pub mod audio;
pub mod looping_audio;
mod audio_pcm;
pub mod binary;
pub mod edition_gen3;
pub mod edition_maps;
pub mod bitmap_preview;
mod xbox_cache;
pub mod bsp_assembly;
pub mod bsp_workshop;
pub mod bsp_detail;
pub mod bsp_visibility;
mod bsp_compile;
mod bsp_scenery;
mod bsp_netgame_flags;
mod bsp_player_starts;
mod bsp_pickups;
mod bsp_vehicles;
mod bsp_clearance;
mod bsp_triangulate;
pub mod build;
pub mod creative;
pub mod connections;
pub mod community_servers;
pub mod community_host;
pub mod ce_host;
pub mod hrec;
pub mod community_lan;
pub mod tool_transaction;
pub mod tool_ecosystem;
pub mod geometry_exchange;
pub mod native_operations;
pub mod tag_renames;
pub mod smart_edit;
pub mod source_identity;
pub mod source_recovery;
pub mod studio_journal;
pub mod studio_tls;
pub mod studio_session;
pub mod studio_native;
pub mod studio_workshop;
pub mod studio_network;
pub mod baboon;
pub mod native_tag_integrity;
pub mod native_staging;
pub mod native_resources;
pub mod storage;
pub mod conversion;
pub mod conversion_resources;
pub mod engine_machinima;
pub mod external_changes;
pub mod invitations;
pub mod dependencies;
pub mod dual_wield;
pub mod forge_build;
mod forge_reuse;
pub mod model_build;
pub mod vehicle_attachment;
pub mod forge_session;
pub mod gameplay;
pub mod session_frames;
pub mod session_invite;
pub mod firefight;
pub mod quickforge;
pub mod legacy;
pub mod library;
pub mod live_adapter;
pub mod maps;
pub mod animations;
pub mod mcc;
pub mod mcc_content_probe;
pub mod mcc_textures;
pub mod multiplayer;
pub mod native_workspace;
pub mod project;
pub mod portability;
pub mod powerups;
pub mod audio_preview;
pub mod native_audio;
pub mod audio_rules;
pub mod mcc_audio;
pub mod render;
pub mod render_features;
pub mod resource_map;
pub mod tag_exchange;
pub mod tag_duplicates;
pub mod protocol;
pub mod runtime;
pub mod runtime_content;
pub mod runtime_mods;
pub mod runtime_adapters;
pub mod steam;
pub mod snapshots;
pub mod working_tags;
pub mod working_tag_changes;
pub mod workspace_history;
pub mod megaworld;
pub mod megaworld_build;

use std::path::Path;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum SparkError {
    #[error("{0}")]
    Invalid(String),
    #[error("{0}")]
    IncompleteTagExtraction(String),
    #[error("Filesystem error: {0}")]
    Io(#[from] std::io::Error),
    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("Library database error: {0}")]
    Database(#[from] rusqlite::Error),
}
pub type Result<T> = std::result::Result<T, SparkError>;
pub fn invalid<T>(message: impl Into<String>) -> Result<T> {
    Err(SparkError::Invalid(message.into()))
}

/// Existing paths must be free of symlinks/junctions. Check each component, not just the leaf.
pub fn reject_links(path: &Path) -> Result<()> {
    let absolute = std::path::absolute(path)?;
    let mut cursor = std::path::PathBuf::new();
    for part in absolute.components() {
        cursor.push(part);
        if let Ok(meta) = std::fs::symlink_metadata(&cursor) {
            #[cfg(windows)]
            {
                use std::os::windows::fs::MetadataExt;
                if meta.file_attributes() & 0x400 != 0 {
                    return invalid(format!(
                        "Reparse points/junctions are not allowed for writes: {}",
                        cursor.display()
                    ));
                }
            }
            if meta.file_type().is_symlink() {
                return invalid(format!(
                    "Symbolic links are not allowed for writes: {}",
                    cursor.display()
                ));
            }
        }
    }
    Ok(())
}

pub fn safe_relative(value: &str) -> Result<std::path::PathBuf> {
    let normalized = value.replace('\\', "/");
    if normalized.is_empty()
        || normalized.starts_with('/')
        || normalized.contains(':')
        || normalized.len() > 240
        || normalized.contains('\0')
    {
        return invalid("Expected a nonempty relative path without a drive or stream");
    }
    for part in normalized.split('/') {
        let stem = part.split('.').next().unwrap_or("").to_ascii_uppercase();
        if part.is_empty()
            || part == "."
            || part == ".."
            || part.ends_with(['.', ' '])
            || part.contains(['<', '>', '"', '|', '?', '*'])
            || part.chars().any(char::is_control)
            || [
                "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7",
                "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8",
                "LPT9",
            ]
            .contains(&stem.as_str())
        {
            return invalid("Unsafe relative path component");
        }
    }
    Ok(std::path::PathBuf::from(normalized))
}

pub mod ce_source_recovery;
pub mod bsp_audio;
pub mod custom_sounds;

pub mod native_asset_imports;
pub mod native_logic;

/// Stable lowercase byte encoding for persisted identities. Keep this separate
/// from a digest library's output wrapper so upgrades cannot change receipts.
pub fn hex_bytes(bytes: impl AsRef<[u8]>) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let bytes = bytes.as_ref();
    let mut text = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        text.push(DIGITS[(byte >> 4) as usize] as char);
        text.push(DIGITS[(byte & 15) as usize] as char);
    }
    text
}

#[cfg(test)]
mod digest_identity_tests {
    use sha2::{Digest, Sha256};

    #[test]
    fn digest_upgrade_preserves_lowercase_width_and_known_identities() {
        assert_eq!(super::hex_bytes([0, 1, 15, 16, 128, 255]), "00010f1080ff");
        assert_eq!(super::hex_bytes(Sha256::digest([])), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
        assert_eq!(super::hex_bytes(Sha256::digest(b"abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    }
}

pub mod runtime_packages;

pub mod native_lighting;
