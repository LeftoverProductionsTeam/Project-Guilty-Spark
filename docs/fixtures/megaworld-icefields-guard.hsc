; Ice Fields east approach. Compiled with the map's retained source modules.
(script startup gs_icefields_guard_activation
    (sleep_until (volume_test_objects gs_icefields_guard_entry (players)) 5)
    (ai_place gs_icefields_guard/source_squad)
    (ai_set_team gs_icefields_guard/source_squad human)
)
