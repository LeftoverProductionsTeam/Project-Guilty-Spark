//! The Workshop and the private CE launcher share one ordered list of native fields.
use super::GameTypeDesign;
use crate::{invalid, Result};
use serde::Deserialize;
use serde_json::Value;
use std::sync::OnceLock;

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Integer,
    Boolean,
    Choice,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Field {
    key: String,
    label: String,
    #[serde(rename = "help")]
    _help: Option<String>,
    kind: Kind,
    min: Option<i64>,
    max: Option<i64>,
    choices: Option<Vec<String>>,
    modes: Option<Vec<String>>,
    #[serde(default)]
    teams_only: bool,
    #[serde(default)]
    custom_only: bool,
}

fn fields() -> &'static [Field] {
    static SCHEMA: OnceLock<Vec<Field>> = OnceLock::new();
    SCHEMA.get_or_init(|| {
        serde_json::from_str(include_str!("../../../../src/ceMatchOptions.json"))
            .expect("Invalid embedded CE match options schema")
    })
}

impl GameTypeDesign {
    /// Emit only keys from the embedded schema, in its declaration order.
    pub fn validated_match_options(&self) -> Result<Vec<(&'static str, &Value)>> {
        let options = &self.match_options;
        // Old designs could mark a custom loadout without naming its weapons.
        // Preserve those drafts. The launcher requires a complete loadout.
        if options.is_empty() {
            return Ok(Vec::new());
        }
        if self.special_rules != "standard" {
            return invalid("Choose standard rules before adding CE match options.");
        }
        let custom = self.starting_equipment == "custom";
        if custom && (!options.contains_key("items.primary_weapon")
            || !options.contains_key("items.secondary_weapon"))
        {
            return invalid("Choose both weapons for the custom loadout.");
        }
        let mut ordered = Vec::new();
        for field in fields() {
            let Some(value) = options.get(&field.key) else { continue };
            if (field.teams_only && !self.team_play)
                || (field.custom_only && !custom)
                || field.modes.as_ref().is_some_and(|modes| !modes.contains(&self.base_variant))
            {
                return invalid(format!("{} does not apply to this game type.", field.label));
            }
            let valid = match field.kind {
                Kind::Boolean => value.is_boolean(),
                Kind::Integer => matches!((value.as_i64(), field.min, field.max),
                    (Some(n), Some(min), Some(max)) if (min..=max).contains(&n)),
                Kind::Choice => value.as_str().is_some_and(|s| {
                    field.choices.as_ref().is_some_and(|choices| choices.iter().any(|v| v == s))
                }),
            };
            if !valid {
                return invalid(format!("Invalid CE match option for {}.", field.label));
            }
            ordered.push((field.key.as_str(), value));
        }
        if ordered.len() != options.len() {
            return invalid("Unknown CE match option.");
        }
        Ok(ordered)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::collections::HashSet;

    #[test]
    fn match_option_schema_has_unique_native_keys_and_no_fixed_field_overrides() {
        let mut keys = HashSet::new();
        for field in fields() {
            let key = field.key.as_str();
            assert!(keys.insert(key), "{key}");
            let (section, name) = key.split_once('.').unwrap();
            for token in [section, name] {
                assert!(!token.is_empty() && token.bytes().all(|b| b.is_ascii_lowercase() || b == b'_'));
            }
            assert!(!matches!(key, "players.respawn_time" | "team_play.friendly_fire"
                | "items.loadout" | "items.starting_equipment" | "ctf.assault"));
            if matches!(key, "items.primary_weapon" | "items.secondary_weapon") {
                assert!(field.custom_only);
            }
            if key == "oddball.ball_type" {
                assert!(!field.modes.as_ref().unwrap().iter().any(|mode| mode == "juggernaut"));
            }
            match field.kind {
                Kind::Integer => assert!(field.min.unwrap() <= field.max.unwrap()),
                Kind::Choice => assert!(!field.choices.as_ref().unwrap().is_empty()),
                Kind::Boolean => {}
            }
        }
    }

    #[test]
    fn match_options_reject_unknown_keys_stale_modes_and_non_native_values() {
        let mut game: GameTypeDesign = serde_json::from_value(json!({
            "id":"one","name":"Example","baseVariant":"oddball","teamPlay":false,
            "scoreLimit":50,"timeLimitMinutes":15,"respawnSeconds":5,"friendlyFire":false,
            "startingEquipment":"mapDefault","specialRules":"standard","nativeStatus":"draft",
            "nativeEvidence":"","notes":""
        })).unwrap();
        for bad in [
            json!({"teams":true}), json!({"players.respawn_time":10}),
            json!({"players.health":24}), json!({"players.health":401}),
            json!({"players.health":99.5}), json!({"players.health":"100"}),
            json!({"players.shields":1}), json!({"players.shields":null}),
            json!({"items.weapon_set":"Normal"}), json!({"items.weapon_set":"normal\"\nteams = true"}),
            json!({"vehicles.blue":"ghost"}), json!({"ctf.reset_on_capture":true}),
            json!({"vehicles.enemy_vehicle_entry":"false"}), json!({"vehicles.enemy_vehicle_entry":1}),
            json!({"vehicles.enemy_vehicle_entry":null}), json!({"custom_mode.enemy_vehicle_entry":true}),
            json!({"items.primary_weapon":"pistol"}), json!({"oddball.balls":[1]}),
        ] {
            game.match_options = serde_json::from_value(bad).unwrap();
            assert!(game.validated_match_options().is_err(), "{:?}", game.match_options);
        }
        game.match_options = serde_json::from_value(json!({
            "players.health":400, "players.shields":false, "oddball.balls":1, "vehicles.enemy_vehicle_entry":false
        })).unwrap();
        assert!(game.validated_match_options().is_ok());
        game.special_rules = "infectionConcept".into();
        assert!(game.validated_match_options().is_err());
    }
}
