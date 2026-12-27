//! Two window-owned CE clients. Only the host selects a file from its private profile.
use super::{core, PrivateRules, Reply};
use std::process::Command;

pub(super) fn configure(
    host: &mut Command,
    guest: &mut Command,
    map: &str,
    rules: &PrivateRules,
) -> Reply<()> {
    if !core::ce_host::map_selector(map)
        || !rules.stem.starts_with("gs_")
        || !(4..=31).contains(&rules.stem.len())
        || !rules.stem.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_-".contains(&b))
    {
        return Err("Choose a valid CE map and saved game type for System Link.".into());
    }
    // The caller has already stripped inherited HALO_* variables and bound each
    // command to its own verified data, cache, save, configuration and log roots.
    host.env("HALO_NETWORK_TEST", format!("host:{map}@ce:file:{}", rules.stem));
    configure_windows(host, guest);
    Ok(())
}

pub(super) fn configure_default(host: &mut Command, guest: &mut Command, map: &str, mode: &str) -> Reply<()> {
    if !core::ce_host::map_selector(map)
        || !matches!(mode, "ctf" | "slayer" | "team_slayer" | "king" | "oddball" | "race")
    {
        return Err("Choose a supported Custom Edition multiplayer map and game mode.".into());
    }
    host.env("HALO_NETWORK_TEST", format!("host:{map}@ce:{mode}"));
    configure_windows(host, guest);
    Ok(())
}

pub(super) fn configure_campaign(host: &mut Command, guest: &mut Command, map: &str) -> Reply<()> {
    if !core::ce_host::map_selector(map) {
        return Err("Choose a valid Custom Edition campaign map.".into());
    }
    host.env("HALO_NETWORK_TEST", format!("host:{map}@ce:coop"));
    configure_windows(host, guest);
    Ok(())
}

fn configure_windows(host: &mut Command, guest: &mut Command) {
    let (a, b) = ("127.0.0.231", "127.0.0.232");
    guest.env("HALO_NETWORK_TEST", "join");
    for (cmd, address, peer) in [(host, a, b), (guest, b, a)] {
        cmd.env_remove("HALO_START_MAP")
            .env_remove("HALO_HIDDEN_WINDOW")
            .env("HALO_NET_ADDRESS", address)
            .env("HALO_NET_BROADCAST", peer)
            .env("HALO_CUSTOM_EDITION", "true")
            .env("HALO_NET_MAP_DOWNLOADS", "never")
            .env("HALO_NET_MAP_DOWNLOADS_FROM_HOST", "off")
            .env("HALO_NET_JOIN_FROM_CLIPBOARD", "never")
            .env("HALO_DISCORD_PRESENCE", "off")
            .env("HALO_CONSOLE_LOG", "all")
            .env("HALO_NETWORK_TEST_START", "9")
            .env("HALO_NETWORK_TEST_LOCAL_PLAYERS", "1")
            .env("HALO_NETWORK_TEST_SCORE", "0")
            .env("HALO_NETWORK_TEST_SHOOT", "0")
            .env("HALO_NETWORK_TEST_KILL", "0")
            .env("HALO_BOTS", "0")
            .env("HALO_TEST_INPUT", "")
            .env("HALO_DISPLAY_MODE", "windowed")
            .env("HALO_FULLSCREEN", "false")
            .env("HALO_WINDOW_SIZE", "640x480")
            .env("HALO_MAX_FPS", "30");
        for key in [
            "HALO_NET_ONLINE", "HALO_NET_PUBLIC_LOBBY", "HALO_NET_HOST_PUBLIC",
            "HALO_NET_COOP_PUBLIC", "HALO_NETWORK_TEST_PUBLIC", "HALO_NET_DIRECT_IP_HOST",
            "HALO_NET_ALLOW_UPNP", "HALO_SERVER_UPNP", "HALO_NET_LIST_GAMES",
            "HALO_NET_REPORT_HOSTED", "HALO_NET_REPORT_GAMES", "HALO_NET_REPORT_EVENTS",
            "HALO_NET_SHARE_PROFILE", "HALO_NET_SHARE_PRESENCE", "HALO_NET_COPY_TO_CLIPBOARD",
            "HALO_NET_MAP_SHARE", "HALO_NET_MAP_SEED", "HALO_NET_MAP_DOWNLOAD",
            "HALO_MAP_TORRENTS", "HALO_WORKSHOP_MAPS", "HALO_UPDATE_AUTO",
        ] {
            cmd.env(key, "false");
        }
    }
}

#[derive(Default)]
pub(super) struct PairReceipt {
    selected_mode: Option<String>,
    score: u16,
    host: Peer,
    guest: Peer,
}

#[derive(Default)]
struct Peer {
    tick: u32,
    local: Option<u8>,
    advanced: bool,
}

// network_test.c emits "player N: (x y z) hbody/shield ...", or dead,
// remote and no-unit markers which cannot establish a live CE player.
fn live_player(row: &str) -> Option<u8> {
    let (index, state) = row.split_once(": (")?;
    let (position, health) = state.split_once(") h")?;
    let mut xyz = position.split_whitespace();
    for _ in 0..3 {
        if !xyz.next()?.parse::<f32>().ok()?.is_finite() {
            return None;
        }
    }
    let body = health.split_once('/')?.0.parse::<f32>().ok()?;
    if xyz.next().is_some() || !body.is_finite() || body <= 0.0 {
        return None;
    }
    index.parse().ok()
}

impl Peer {
    fn observe(&mut self, tail: &str, goal: &str) -> Option<u8> {
        let mut present = false;
        for row in tail.lines().filter_map(|line| line.split_once("network test: tick ").map(|(_, row)| row)) {
            let Some((players, stats)) = row.split_once(" | ") else { continue };
            let mut parts = players.split(" player ");
            let Some(tick) = parts.next().and_then(|t| t.parse::<u32>().ok()) else { continue };
            // Tails overlap and stdout can also appear in the private log.
            if tick < self.tick || tick == 0 {
                continue;
            }
            let Some((_, camera)) = stats.split_once(" | local ") else { continue };
            let Some((slot, _)) = camera.split_once(" camera ") else { continue };
            let pair = (parts.next().and_then(live_player), parts.next().and_then(live_player));
            let valid = matches!(pair, (Some(0), Some(1)) | (Some(1), Some(0)))
                && parts.next().is_none() && stats.contains(goal);
            let local = match slot {
                "0" if valid => Some(0),
                "1" if valid => Some(1),
                _ => None,
            };
            present = true;
            self.advanced = local.is_some() && self.local == local && (tick > self.tick || self.advanced);
            self.tick = tick;
            self.local = local;
        }
        self.local.filter(|_| present && self.advanced)
    }
}

impl PairReceipt {
    pub(super) fn observe(&mut self, host: &str, guest: &str, rules: &PrivateRules) -> bool {
        self.observe_limit(host, guest, rules.score)
    }

    pub(super) fn campaign(&mut self, host: &str, guest: &str) -> bool {
        self.observe_limit(host, guest, 0)
    }

    pub(super) fn selected_stock(&mut self, log: &str, mode: &str) -> bool {
        if let Some((_, selected)) = log.lines().rev().find_map(|line|line.split_once("network test: game 1, ")) {
            self.selected_mode = Some(selected.trim_end().to_owned());
        }
        self.selected_mode.as_deref() == Some(mode)
    }

    // Stock goals depend on the installed game. Require the requested host
    // selection, then check both players against the same live score limit.
    pub(super) fn map_default(&mut self, host: &str, guest: &str, mode: &str) -> bool {
        if !self.selected_stock(host,mode) { return false; }
        let Some(limit) = host.lines().rev().find_map(|line| {
            let (_, tick) = line.split_once("network test: tick ")?;
            tick.split_once(" | playing to ")?.1.split_once(" |")?.0.parse::<u16>().ok()
        }) else { return false };
        self.observe_limit(host, guest, limit)
    }

    fn observe_limit(&mut self, host: &str, guest: &str, score: u16) -> bool {
        if self.score != score {
            self.score = score;
            self.host = Peer::default();
            self.guest = Peer::default();
        }
        let goal = format!(" | playing to {score} |");
        let host = self.host.observe(host, &goal);
        let guest = self.guest.observe(guest, &goal);
        matches!((host, guest), (Some(0), Some(1)) | (Some(1), Some(0)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rules() -> PrivateRules {
        PrivateRules {
            id: "one".into(),
            name: "Private50".into(),
            stem: "gs_private50".into(),
            text: String::new(),
            engine: 3,
            score: 50,
        }
    }

    fn value<'a>(cmd: &'a Command, key: &str) -> Option<&'a str> {
        cmd.get_envs().find(|(k, _)| *k == key)?.1?.to_str()
    }

    #[test]
    fn only_host_selects_rules_and_both_windows_use_private_manual_input() {
        let mut host = Command::new("forerunner.exe");
        let mut guest = Command::new("forerunner.exe");
        host.env("HALO_SAVE_ROOT", "host");
        guest.env("HALO_SAVE_ROOT", "guest").env("HALO_TEST_INPUT", "bot:7");
        configure(&mut host, &mut guest, "bloodgulch", &rules()).unwrap();
        assert_eq!(value(&host, "HALO_NETWORK_TEST"), Some("host:bloodgulch@ce:file:gs_private50"));
        assert_eq!(value(&guest, "HALO_NETWORK_TEST"), Some("join"));
        for (cmd, other, saves) in [(&host, &guest, "host"), (&guest, &host, "guest")] {
            assert_eq!(value(cmd, "HALO_SAVE_ROOT"), Some(saves));
            let address = value(cmd, "HALO_NET_ADDRESS").unwrap();
            assert!(address.parse::<std::net::Ipv4Addr>().unwrap().is_loopback());
            assert_eq!(Some(address), value(other, "HALO_NET_BROADCAST"));
            assert_ne!(Some(address), value(other, "HALO_NET_ADDRESS"));
            assert_eq!(value(cmd, "HALO_TEST_INPUT"), Some(""));
            assert_eq!(value(cmd, "HALO_WINDOW_SIZE"), Some("640x480"));
            assert_eq!(value(cmd, "HALO_MAX_FPS"), Some("30"));
            assert_eq!(value(cmd, "HALO_NET_MAP_DOWNLOADS"), Some("never"));
            for key in ["HALO_NET_HOST_PUBLIC", "HALO_NET_ONLINE", "HALO_NET_ALLOW_UPNP",
                "HALO_NET_MAP_DOWNLOAD", "HALO_NET_MAP_SHARE", "HALO_NETWORK_TEST_PUBLIC"] {
                assert_eq!(value(cmd, key), Some("false"));
            }
        }
    }

    #[test]
    fn invalid_selectors_leave_commands_untouched() {
        let mut host = Command::new("forerunner.exe");
        let mut guest = Command::new("forerunner.exe");
        assert!(configure(&mut host, &mut guest, "map@ce:slayer", &rules()).is_err());
        let bad = PrivateRules { stem: "gs_name,slayer".into(), ..rules() };
        assert!(configure(&mut host, &mut guest, "map", &bad).is_err());
        assert_eq!(host.get_envs().count() + guest.get_envs().count(), 0);
    }

    fn tick(n: u32, slot: u8) -> String {
        format!("network test: tick {n} player 0: (1 2 3) h1.00/0.00 s0 player 1: (4 5 6) h0.40/1.00 s0 | items 2 | playing to 50 | sent 2 | local {slot} camera (0 1 2) respawn 0")
    }

    #[test]
    fn map_default_binds_host_selection_and_matching_live_goals() {
        let mut host = Command::new("forerunner.exe");
        let mut guest = Command::new("forerunner.exe");
        for mode in ["file:test", "coop", "ctf,slayer", ""] {
            assert!(configure_default(&mut host, &mut guest, "arena", mode).is_err());
        }
        assert!(configure_default(&mut host, &mut guest, "arena:race", "ctf").is_err());
        assert_eq!(host.get_envs().count() + guest.get_envs().count(), 0);
        for mode in ["ctf", "team_slayer", "king", "race", "oddball", "slayer"] {
            configure_default(&mut host, &mut guest, "arena", mode).unwrap();
            assert_eq!(value(&host, "HALO_NETWORK_TEST"), Some(format!("host:arena@ce:{mode}").as_str()));
            assert_eq!(value(&guest, "HALO_NETWORK_TEST"), Some("join"));
        }
        let rows = |slot| format!("{}\n{}", tick(30, slot), tick(60, slot)).replace("playing to 50", "playing to 3");
        let mut proof = PairReceipt::default();
        assert!(!proof.map_default(&rows(0), &rows(1), "ctf"));
        assert!(!proof.map_default("network test: game 1, ctf", "", "ctf"));
        assert!(!proof.map_default(&rows(0), &tick(60, 1), "ctf"));
        assert!(!proof.map_default(&rows(0), &rows(0), "ctf"));
        assert!(proof.map_default(&rows(0), &format!("{}\n{}",tick(90,1),tick(120,1)).replace("playing to 50","playing to 3"), "ctf"));
        assert!(!proof.map_default(&rows(0), &rows(1), "race"));
    }

    #[test]
    fn campaign_uses_native_coop_without_a_rules_file_and_needs_both_players() {
        let mut host = Command::new("forerunner.exe");
        let mut guest = Command::new("forerunner.exe");
        assert!(configure_campaign(&mut host, &mut guest, "a:slayer").is_err());
        configure_campaign(&mut host, &mut guest, "spawner_review").unwrap();
        assert_eq!(value(&host, "HALO_NETWORK_TEST"), Some("host:spawner_review@ce:coop"));
        assert_eq!(value(&guest, "HALO_NETWORK_TEST"), Some("join"));
        let rows = |slot| format!("{}\n{}", tick(30, slot), tick(60, slot));
        let coop = |slot| rows(slot).replace("playing to 50", "playing to 0");
        assert!(PairReceipt::default().campaign(&coop(0), &coop(1)));
        assert!(!PairReceipt::default().campaign(&coop(0), &rows(1)));
        assert!(!PairReceipt::default().campaign(&coop(0), &coop(0)));
    }

    #[test]
    fn requires_progress_on_both_peers_with_distinct_local_players() {
        let mut proof = PairReceipt::default();
        let host = tick(30, 1);
        let guest = tick(30, 0);
        assert!(!proof.observe(&host, &guest, &rules()));
        assert!(!proof.observe(&format!("{host}\n{host}"), &tick(60, 0), &rules()));
        assert!(proof.observe(&tick(60, 1), &tick(60, 0), &rules()));
        assert!(!proof.observe(&tick(60, 1), "", &rules()));
        assert!(!proof.observe(&tick(90, 1), &tick(90, 0), &PrivateRules { score: 5, ..rules() }));
    }

    #[test]
    fn rejects_wrong_goal_missing_players_and_split_or_invalid_evidence() {
        let host = format!("{}\n{}", tick(30, 0), tick(60, 0));
        let guest = format!("{}\n{}", tick(30, 1), tick(60, 1));
        assert!(PairReceipt::default().observe(&host, &guest, &rules()));
        for invalid in [
            host.clone(),
            guest.replace("to 50", "to 500"),
            guest.replace("player 1:", "player 2:"),
            guest.replace("h0.40", "h0.00"),
            guest.replace("(4 5 6)", "dead"),
            guest.replace("(4 5 6)", "(4 NaN 6)"),
            guest.replace(" | local", "\n | local"),
        ] {
            assert!(!PairReceipt::default().observe(&host, &invalid, &rules()));
        }
    }
}
