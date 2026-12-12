# Multiplayer hosting boundary

Open **Multiplayer Hub**, then choose the Halo runtime you want to play. **Browse games** shows open Delta List games for ChupathingyCE and compatible OpenCE clients. If the installed runtime declares a network version, the list starts with that version selected. Clear **Match runtime version** to see other advertisements. Choose a game and run **Check installed runtime & map** before opening its invitation.

MCC opens its own multiplayer menus. Arena Evolved uses its own server list. **Host game** opens the setup for the selected runtime. Use the private server controls for supported dedicated servers, or choose a mode in the game’s own multiplayer menu.

Peer manifests compare map/resource/build identities and optional gameplay configuration/player-count declarations. Agreement is local/self-reported evidence. It never proves a network session, EAC state or synchronized AI. Source/server handoffs remain drafts until tested with the exact runtime and native game-type records.

MCC uses its owned local package workflow and the official Steam launch selector. Exact-scenario Excession metadata is required. Ordinary custom multiplayer does not automatically synchronize arbitrary AI. Campaign co-op needs a deliberately authored, tested mission; MCC Halo CE's two-player limit is distinct from other engines' research goals.

No LAN/private-online/two-client acceptance passed in C32. Complete the original arena compiler/game-load gate, then follow [the multiplayer test plan](MULTIPLAYER_TEST_PLAN.md) and [runtime compatibility](RUNTIME_COMPATIBILITY.md). Extended co-op, expanded player limits, split screen and VR remain explicit research/implementation debt.
