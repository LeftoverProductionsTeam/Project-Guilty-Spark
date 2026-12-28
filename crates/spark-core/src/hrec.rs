//! Forerunner HREC record 16 uses the OpenCE map-sharing identity for
//! non-MCC caches. See CONTRIBUTORS.md for the wire format and library pins.
use blake2::{Blake2b, digest::{Digest as BlakeDigest, consts::U32}};
use sha2::{Digest, Sha256};
use std::{fs, io::{self, Read}, path::Path};

type PieceHash = Blake2b<U32>;

/// Check the project pin and compute the recording identity from the same bytes.
/// Only invoked when opening a take. No map-sized allocation or sidecar cache.
pub fn recording_hash(path: &Path, expected_sha: &str) -> io::Result<String> {
    if !fs::symlink_metadata(path)?.is_file() {
        return Err(io::Error::other("Open a preserved map file to check this recording."));
    }
    let file = fs::File::open(path)?;
    let size = u32::try_from(file.metadata()?.len())
        .map_err(|_| io::Error::other("This map exceeds the recording format's file size."))?;
    hash_reader(file, size, expected_sha)
}

fn hash_reader(mut input: impl Read, size: u32, expected_sha: &str) -> io::Result<String> {
    let mut sha = Sha256::new();
    let mut whole = PieceHash::new();
    whole.update(b"OpenCE map 1");
    whole.update(size.to_le_bytes());
    let mut buffer = vec![0; 0x40000];
    let mut remaining = size as usize;
    while remaining > 0 {
        let count = buffer.len().min(remaining);
        let piece = &mut buffer[..count];
        input.read_exact(piece)?;
        sha.update(&*piece);
        whole.update(PieceHash::digest(&*piece));
        remaining -= count;
    }
    if input.read(&mut [0])? != 0 || crate::hex_bytes(sha.finalize()) != expected_sha {
        return Err(io::Error::other("The preserved map changed. Reopen the original map before importing a recording."));
    }
    Ok(crate::hex_bytes(whole.finalize()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn full_piece_and_short_tail_use_individual_digests() {
        let bytes = vec![0; 262145];
        let sha = "b27a032984ea8a6bec700c3d6f63f8fcfbf8ff8ef87e972891feda4eea4aad0c";
        assert_eq!(hash_reader(&bytes[..], 262145, sha).unwrap(),
            "bd2a6f67dee7f8b19b5d21168d08a373c6b6dc257a0e83438ac709c5e019139f");
    }

    #[test]
    fn changed_truncated_or_extended_source_cannot_match() {
        let sha = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        assert_eq!(hash_reader(&b"abc"[..], 3, sha).unwrap(),
            "c3f9fbc531ef0e4d8c6410b590207c51004c6511f0c0bc7ae093459f59612ab7");
        for bytes in [&b"abc!"[..], b"ab", b"abd"] {
            assert!(hash_reader(bytes, 3, sha).is_err());
        }
    }
}
