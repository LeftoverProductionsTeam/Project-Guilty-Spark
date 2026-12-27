//! Private CE rules from a saved Workshop design. Never accept caller-supplied TOML or paths.
use super::*;

#[derive(Clone, Debug, PartialEq)]
pub(super) struct PrivateRules {
    pub(super) id: String,
    pub(super) name: String,
    pub(super) stem: String,
    pub(super) text: String,
    pub(super) engine: u8,
    pub(super) score: u16,
}

pub(super) fn selected(project: &Project, id: Option<&str>) -> Reply<Option<PrivateRules>> {
    selected_game(project, id)?.map(encode).transpose()
}

pub(super) fn for_runtime(project: &Project, id: Option<&str>, reg: &runtime::RuntimeRegistration) -> Reply<Option<PrivateRules>> {
    let Some(game) = selected_game(project, id)? else { return Ok(None) };
    let rules = encode(game)?;
    require_custom_match(reg, Some(game))?;
    Ok(Some(rules))
}

fn selected_game<'a>(project: &'a Project, id: Option<&str>) -> Reply<Option<&'a core::creative::GameTypeDesign>> {
    let Some(id) = id else { return Ok(None) };
    let studio = project.studio.as_ref().ok_or("Save a game type in Creator Studio first.")?;
    studio.validate().map_err(error)?;
    let server = &studio.server;
    if server.runtime != "haloCustomEdition" {
        return Err("Choose Halo Custom Edition in Multiplayer Session Setup.".into());
    }
    let game = server.game_types.iter().find(|game| game.id == id)
        .ok_or("The selected game type is missing. Choose another or use the map default.")?;
    Ok(Some(game))
}

// Discovery contract: Leftover Production's, Project Forerunner
// 1afa4315988d1f5adbcc0d52ae100d85cc62cf38, port/linux/src/server_mode.c.
pub(super) fn check_catalog(catalog: Option<&serde_json::Value>, game: Option<&core::creative::GameTypeDesign>) -> Reply<()> {
    let mode = catalog.and_then(|data| data.get("custom_mode"));
    if !mode.is_some_and(|m| m["gametype_file"].as_str().is_some_and(|s| !s.trim().is_empty())) {
        return Err("This Forerunner version cannot load saved game types. Choose Map default or connect a version with CE game type file support.".into());
    }
    // Explicit Off still needs the file parser to recognize the override.
    if game.is_some_and(|g| g.match_options.contains_key("vehicles.enemy_vehicle_entry"))
        && !mode.and_then(|m| m.get("enemy_vehicle_entry")).is_some_and(|field| {
            field["property"] == "enemy_vehicle_entry" && field["type"] == "boolean"
                && field["gametype"] == "gametypes/<name>.toml [vehicles] enemy_vehicle_entry"
        })
    {
        return Err("This Forerunner build does not support Enemy vehicle entry in saved games. Choose Use base rule under Match options → Vehicles or connect a compatible build.".into());
    }
    Ok(())
}

// Match src/multiplayerSetup.ts and Forerunner server/src/server_config.c.
// GameTypeDesign already denies unknown fields during project deserialization.
fn encode(game: &core::creative::GameTypeDesign) -> Reply<PrivateRules> {
    let name = &game.name;
    if !(1..=11).contains(&name.len())
        || name.trim() != name
        || !name.bytes().any(|b| b.is_ascii_alphanumeric())
        || !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b" _-".contains(&b))
    {
        return Err("Use 1–11 English letters, digits, spaces, underscores or hyphens, with at least one letter or digit and no outer spaces.".into());
    }
    if game.special_rules != "standard" {
        return Err("Choose stock-mode rules for a private CE match.".into());
    }
    if !(1..=1000).contains(&game.score_limit)
        || game.time_limit_minutes > 180
        || game.respawn_seconds > 120
    {
        return Err("Set a score goal of 1–1000, time limit of 0–180 minutes and respawn delay of 0–120 seconds.".into());
    }
    if game.friendly_fire && !game.team_play {
        return Err("Enable Teams or turn off Friendly fire for a free-for-all match.".into());
    }
    // Engine numbers come from Forerunner source/game/game_engine.h.
    let (base, engine) = match (game.base_variant.as_str(), game.team_play) {
        ("ctf" | "assault", false) => return Err("Enable Teams for CTF or Assault.".into()),
        ("ctf" | "assault", true) => ("ctf", 1),
        ("slayer", teams) => (if teams { "team_slayer" } else { "slayer" }, 2),
        ("oddball" | "juggernaut", teams) => (if teams { "team_oddball" } else { "oddball" }, 3),
        ("king", teams) => (if teams { "team_king" } else { "king" }, 4),
        ("race", teams) => (if teams { "team_race" } else { "race" }, 5),
        _ => return Err("Choose a supported CE base mode in the Workshop.".into()),
    };
    let options = game.validated_match_options().map_err(error)?;
    let items = match game.starting_equipment.as_str() {
        "mapDefault" => "starting_equipment = \"map\"\nloadout = \"weapon_set\"\n".to_owned(),
        "custom" if options.is_empty() => return Err("Choose both custom starting weapons before Play.".into()),
        "custom" => "loadout = \"custom\"\n".to_owned(),
        "rockets" | "snipers" => {
            let weapon = if game.starting_equipment == "rockets" {
                "rocket_launcher"
            } else {
                "sniper_rifle"
            };
            format!("loadout = \"custom\"\nprimary_weapon = \"{weapon}\"\nsecondary_weapon = \"none\"\n")
        }
        _ => return Err("Choose a supported starting equipment preset or a custom loadout.".into()),
    };
    let mut text = format!(
        "base = \"{base}\"\nname = \"{name}\"\nscore_limit = {}\ntime_limit = {}\nteams = {}\n",
        game.score_limit, game.time_limit_minutes, game.team_play,
    );
    let friendly = if game.friendly_fire { "on" } else { "off" };
    let mut sections = vec![
        ("players", format!("respawn_time = {}\n", game.respawn_seconds)),
        ("team_play", format!("friendly_fire = \"{friendly}\"\n")),
        ("items", items),
    ];
    // Only schema keys and validated scalar values can reach the native parser.
    for (key, value) in options {
        let (section, field) = key.split_once('.').ok_or("Invalid CE match option key")?;
        let setting = format!("{field} = {value}\n");
        if let Some((_, body)) = sections.iter_mut().find(|(name, _)| *name == section) {
            body.push_str(&setting);
        } else {
            sections.push((section, setting));
        }
    }
    let submode = match game.base_variant.as_str() {
        "assault" => Some(("ctf", "assault = true\n")),
        "juggernaut" => Some(("oddball", "ball_type = \"juggernaut\"\n")),
        _ => None,
    };
    if let Some((section, setting)) = submode {
        if let Some((_, body)) = sections.iter_mut().find(|(name, _)| *name == section) {
            body.insert_str(0, setting);
        } else {
            sections.push((section, setting.to_owned()));
        }
    }
    for (section, body) in sections {
        text.push_str(&format!("\n[{section}]\n{body}"));
    }
    // At most 25 bytes, within the 31-byte filename limit. No device names or built-in aliases.
    let stem = format!(
        "gs_{}",
        name.to_ascii_lowercase()
            .replace('_', "_u")
            .replace(' ', "_s")
    );
    Ok(PrivateRules {
        id: game.id.clone(),
        name: name.clone(),
        stem,
        text,
        engine,
        score: game.score_limit,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> Project {
        let mut project = Project::new("Private rules");
        project.studio = Some(serde_json::from_value(serde_json::json!({
            "schemaVersion":1,"missions":[],"shots":[],"playtests":[],
            "server":{"runtime":"haloCustomEdition","name":"Private","publicListing":false,
                "maxPlayers":8,"rotation":[],"gameTypes":[{
                    "id":"one","name":"Private50","baseVariant":"oddball","teamPlay":false,
                    "scoreLimit":50,"timeLimitMinutes":15,"respawnSeconds":5,"friendlyFire":false,
                    "startingEquipment":"mapDefault","specialRules":"standard","nativeStatus":"draft",
                    "nativeEvidence":"private evidence","notes":"private notes"
                }]}
        })).unwrap());
        project
    }

    #[test]
    fn confirms_only_the_selected_game_file_and_actual_score_limit() {
        let rules = selected(&fixture(), Some("one")).unwrap().unwrap();
        let mut proof = MatchReceipt::default();
        let live = "network test: tick 90 player 0: (1 2 3) h1.00/1.00 | playing to 50 | sent 2";
        assert!(!proof.observe(&rules, "network test: game 1, file:gs_private500"));
        assert!(!proof.observe(&rules, "[game] game types: loaded gs_private50.toml as Private50 (engine 3, score 50)\r\n"));
        assert!(!proof.observe(&rules, live));
        assert!(!proof.observe(&rules, "network test: game 1, file:gs_private50"));
        assert!(!proof.observe(&rules, &live.replace("to 50", "to 500")));
        assert!(proof.observe(&rules, live));
    }

    #[test]
    fn mirrors_workshop_oddball_file_without_private_metadata() {
        let rules = selected(&fixture(), Some("one")).unwrap().unwrap();
        assert_eq!(
            (rules.engine, rules.score, rules.stem.as_str()),
            (3, 50, "gs_private50")
        );
        assert_eq!(
            rules.text,
            r#"base = "oddball"
name = "Private50"
score_limit = 50
time_limit = 15
teams = false

[players]
respawn_time = 5

[team_play]
friendly_fire = "off"

[items]
starting_equipment = "map"
loadout = "weapon_set"
"#
        );
    }

    #[test]
    fn match_options_preserve_empty_custom_drafts_but_require_both_weapons_to_play() {
        let mut project = fixture();
        let studio = project.studio.as_mut().unwrap();
        studio.server.game_types[0].starting_equipment = "custom".into();
        assert!(studio.validate().is_ok());
        let serialized = serde_json::to_value(&studio.server.game_types[0]).unwrap();
        assert!(serialized.get("matchOptions").is_none());
        assert!(selected(&project, Some("one")).is_err());
        let game = &mut project.studio.as_mut().unwrap().server.game_types[0];
        game.match_options.insert("items.primary_weapon".into(), "pistol".into());
        assert!(encode(game).is_err());
        game.match_options.insert("items.secondary_weapon".into(), "none".into());
        let rules = selected(&project, Some("one")).unwrap().unwrap();
        assert!(rules.text.ends_with(
            "[items]\nloadout = \"custom\"\nprimary_weapon = \"pistol\"\nsecondary_weapon = \"none\"\n"
        ));
        let studio = project.studio.as_mut().unwrap();
        studio.server.game_types[0].starting_equipment = "rockets".into();
        assert!(studio.validate().is_err());
    }

    #[test]
    fn enemy_vehicle_entry_needs_file_support_for_both_explicit_values_only() {
        use serde_json::json;
        let mut game = fixture().studio.unwrap().server.game_types.remove(0);
        let legacy = json!({"custom_mode":{"gametype_file":"gametypes/<name>.toml"}});
        let mut supported = legacy.clone();
        supported["custom_mode"]["enemy_vehicle_entry"] = json!({
            "property":"enemy_vehicle_entry", "type":"boolean",
            "gametype":"gametypes/<name>.toml [vehicles] enemy_vehicle_entry"
        });
        assert!(check_catalog(None, None).is_err());
        assert!(check_catalog(Some(&legacy), None).is_ok());
        assert!(check_catalog(Some(&legacy), Some(&game)).is_ok());
        assert!(!encode(&game).unwrap().text.contains("enemy_vehicle_entry"));
        for enabled in [true, false] {
            game.match_options.insert("vehicles.enemy_vehicle_entry".into(), json!(enabled));
            assert!(encode(&game).unwrap().text.ends_with(&format!("[vehicles]\nenemy_vehicle_entry = {enabled}\n")));
            assert!(check_catalog(Some(&supported), Some(&game)).is_ok());
            assert!(check_catalog(Some(&legacy), Some(&game)).is_err());
            for key in ["property", "type", "gametype"] {
                let mut wrong = supported.clone();
                wrong["custom_mode"]["enemy_vehicle_entry"][key] = json!("unsupported");
                assert!(check_catalog(Some(&wrong), Some(&game)).is_err());
            }
        }
    }

    #[test]
    fn match_options_merge_once_in_workshop_order_and_preserve_false_and_zero() {
        let mut game = fixture().studio.unwrap().server.game_types.remove(0);
        game.base_variant = "juggernaut".into();
        game.team_play = true;
        game.match_options = serde_json::from_value(serde_json::json!({
            "oddball.random_start":false, "vehicles.blue":"ghost", "indicators.players_on_radar":"friends",
            "team_play.auto_balance":false, "players.health":150, "players.lives":0
        })).unwrap();
        let stored = serde_json::to_value(&game).unwrap();
        assert_eq!(stored["matchOptions"]["players.health"], 150);
        let restored = serde_json::from_value(stored).unwrap();
        assert_eq!(encode(&restored).unwrap().text, r#"base = "team_oddball"
name = "Private50"
score_limit = 50
time_limit = 15
teams = true

[players]
respawn_time = 5
lives = 0
health = 150

[team_play]
friendly_fire = "off"
auto_balance = false

[items]
starting_equipment = "map"
loadout = "weapon_set"

[indicators]
players_on_radar = "friends"

[vehicles]
blue = "ghost"

[oddball]
ball_type = "juggernaut"
random_start = false
"#);
        game.base_variant = "assault".into();
        assert!(encode(&game).is_err());
        game.match_options.clear();
        game.match_options.insert("ctf.single_flag_time".into(), 60.into());
        let rules = encode(&game).unwrap();
        assert_eq!(rules.text.matches("[ctf]").count(), 1);
        assert!(rules.text.ends_with("[ctf]\nassault = true\nsingle_flag_time = 60\n"));
    }

    #[test]
    fn never_substitutes_default_rules_for_bad_selections() {
        assert_eq!(selected(&Project::new("Default"), None).unwrap(), None);
        let mut project = fixture();
        for id in ["", "two", "../one"] {
            assert!(selected(&project, Some(id)).is_err());
        }
        project.studio.as_mut().unwrap().server.runtime = "mcc".into();
        assert!(selected(&project, Some("one")).is_err());
        let server = &mut project.studio.as_mut().unwrap().server;
        server.runtime = "haloCustomEdition".into();
        server.game_types.push(server.game_types[0].clone());
        assert!(selected(&project, Some("one")).is_err());
    }

    #[test]
    fn validates_the_design_before_rendering_toml() {
        let mut game = fixture().studio.unwrap().server.game_types.remove(0);
        for name in ["", "Twelve chars", " leading", "x\"y", "x\ny", "../x", "_-"] {
            game.name = name.into();
            assert!(encode(&game).is_err());
        }
        game.name = "A B_C-D".into();
        assert_eq!(encode(&game).unwrap().stem, "gs_a_sb_uc-d");
        for (score, time, respawn) in [(0, 15, 5), (1001, 15, 5), (50, 181, 5), (50, 15, 121)] {
            assert!(encode(&core::creative::GameTypeDesign {
                score_limit: score,
                time_limit_minutes: time,
                respawn_seconds: respawn,
                ..game.clone()
            })
            .is_err());
        }
        for (key, value) in [
            ("specialRules", "infectionConcept"),
            ("baseVariant", "unknown"),
            ("startingEquipment", "custom"),
        ] {
            let mut data = serde_json::to_value(&game).unwrap();
            data[key] = value.into();
            assert!(encode(&serde_json::from_value(data).unwrap()).is_err());
        }
        let mut data = serde_json::to_value(game).unwrap();
        data["extra"] = true.into();
        assert!(serde_json::from_value::<core::creative::GameTypeDesign>(data).is_err());
    }

    #[test]
    fn team_loadouts_and_submodes_keep_their_engine_identity() {
        let mut game = fixture().studio.unwrap().server.game_types.remove(0);
        game.friendly_fire = true;
        assert!(encode(&game).is_err());
        game.friendly_fire = false;
        game.base_variant = "assault".into();
        assert!(encode(&game).is_err());
        game.team_play = true;
        game.friendly_fire = true;
        game.starting_equipment = "rockets".into();
        for (mode, base, engine) in [
            ("assault", "ctf", 1),
            ("slayer", "team_slayer", 2),
            ("juggernaut", "team_oddball", 3),
            ("king", "team_king", 4),
            ("race", "team_race", 5),
        ] {
            game.base_variant = mode.into();
            let rules = encode(&game).unwrap();
            assert_eq!(rules.engine, engine);
            assert!(rules.text.starts_with(&format!("base = \"{base}\"\n")));
            assert!(rules.text.contains("friendly_fire = \"on\""));
            assert!(rules.text.contains("primary_weapon = \"rocket_launcher\""));
            assert_eq!(
                rules.text.contains("[ctf]\nassault = true"),
                mode == "assault"
            );
            assert_eq!(
                rules.text.contains("[oddball]\nball_type = \"juggernaut\""),
                mode == "juggernaut"
            );
        }
    }
}
