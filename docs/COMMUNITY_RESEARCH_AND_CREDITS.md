# To everyone who kept Halo modding alive

C37 credits [Zoephie/Baboon](https://github.com/Zoephie/Baboon), [camden-smallwood/blam-tags](https://github.com/camden-smallwood/blam-tags), [shared definitions](https://github.com/camden-smallwood/definitions), Invader and the Reclaimers Library. Original external-tool coordination is separate from upstream code and schema ownership. [Pins/licensing investigation](CONTINUATION_37_ENGINEERING.md).

The MCC source check reads the locally installed Baboon definition set. Group-to-extension mappings follow Camden Smallwood's [definitions index](https://github.com/camden-smallwood/definitions/tree/7706dfb22ff2d436561c264f0e2d469987877f0d). Header format research uses his [classic](https://github.com/camden-smallwood/blam-tags/blob/124280ab83f8f69fa73e79dd7363fe14a27c7929/blam-tags/src/classic.rs) and [chunked](https://github.com/camden-smallwood/blam-tags/blob/124280ab83f8f69fa73e79dd7363fe14a27c7929/blam-tags/src/file.rs) readers. Spark's checks are independent. No upstream code or definition files are bundled.

Loose source inspection calls the separately supplied Windows Blam Tag Shell [build at Paddy Tee's commit](https://github.com/camden-smallwood/blam-tags/commit/dc74b7d4c39a427f5616104dada4b81a55af8edb) using Camden Smallwood's [deps and inspect commands](https://github.com/camden-smallwood/blam-tags/commit/5f5cbaddc1bdbeda59467497bb27b34124f7dfbb) and [definition sets](https://github.com/camden-smallwood/definitions/commit/dcdc6f1a05116b45a3b2888a222c2657dc4d1798). Reviewed Windows archive SHA-256 `4f68f1d087c81eccc020abf74c919744366a8fba0015659540e80b721cf268cb`. The rolling release can change. Spark verifies the executable and game index before reading sources. Block changes use Camden Smallwood's [block command and index remapping](https://github.com/camden-smallwood/blam-tags/commit/ce6d9ef4359be74c9314ee906d10bd406feddba4) on a temporary copy. Source review uses Camden Smallwood's [check](https://github.com/camden-smallwood/blam-tags/commit/d9082ce92ae0af1606114df618d4f4b22d07630a) and [data-diff](https://github.com/camden-smallwood/blam-tags/commit/7e22bb9e41b07cecd19917353278c6349230b213) commands in the same external tool. Bitmap artwork uses Camden Smallwood's [extract-bitmap command](https://github.com/camden-smallwood/blam-tags/blob/5f5cbaddc1bdbeda59467497bb27b34124f7dfbb/blam-tag-shell/src/commands/extract_bitmap.rs). Graph browsing and JMA export use Camden Smallwood's [list-animations](https://github.com/camden-smallwood/blam-tags/blob/5f5cbaddc1bdbeda59467497bb27b34124f7dfbb/blam-tag-shell/src/commands/list_animations.rs) and [extract-animation](https://github.com/camden-smallwood/blam-tags/blob/cd2dedf2bb460576a7eb2497e03218dc9667884d/blam-tag-shell/src/commands/extract_animation.rs) in that pinned tool. Model and level geometry use Camden Smallwood's [extract-geometry command](https://github.com/camden-smallwood/blam-tags/blob/cd2dedf2bb460576a7eb2497e03218dc9667884d/blam-tag-shell/src/commands/extract_geometry.rs) from the same external tool. JMS import uses Camden Smallwood's [render](https://github.com/camden-smallwood/blam-tags/blob/7475ffd39f67a778f4d0b8167396763d6a900de2/blam-tag-shell/src/commands/jms_to_render.rs), [collision](https://github.com/camden-smallwood/blam-tags/blob/7475ffd39f67a778f4d0b8167396763d6a900de2/blam-tag-shell/src/commands/jms_to_collision.rs), [physics](https://github.com/camden-smallwood/blam-tags/blob/5f5cbaddc1bdbeda59467497bb27b34124f7dfbb/blam-tag-shell/src/commands/jms_to_physics.rs) and [collision tree test](https://github.com/camden-smallwood/blam-tags/blob/ce6d9ef4359be74c9314ee906d10bd406feddba4/blam-tag-shell/src/commands/collision_bsp_test.rs) commands. Linked tag replacements use Camden Smallwood's [set command](https://github.com/camden-smallwood/blam-tags/blob/5f5cbaddc1bdbeda59467497bb27b34124f7dfbb/blam-tag-shell/src/commands/set.rs) with dependency readback. Source creation calls Camden Smallwood's [new tag command](https://github.com/camden-smallwood/blam-tags/blob/cd2dedf2bb460576a7eb2497e03218dc9667884d/blam-tag-shell/src/commands/new.rs) and [geometry importer](https://github.com/camden-smallwood/blam-tags/blob/ac9d533be38e2b628165836ed826375e2fcfb9e8/blam-tag-shell/src/commands/import.rs), including the [ASS structure BSP builder](https://github.com/camden-smallwood/blam-tags/blob/1c01adeed13f9c8cad2bce372576b15eb3216276/blam-tags/src/sbsp_import.rs). Embedded source recovery uses Camden Smallwood's [extract-import-info](https://github.com/camden-smallwood/blam-tags/blob/ce6d9ef4359be74c9314ee906d10bd406feddba4/blam-tag-shell/src/commands/extract_import_info.rs) in that external tool. Schema settings use Camden Smallwood's [options](https://github.com/camden-smallwood/blam-tags/blob/5f5cbaddc1bdbeda59467497bb27b34124f7dfbb/blam-tag-shell/src/commands/options.rs) and [flag](https://github.com/camden-smallwood/blam-tags/blob/5f5cbaddc1bdbeda59467497bb27b34124f7dfbb/blam-tag-shell/src/commands/flag.rs) alongside set. Spark owns the edit queue, source checks and publication of the new file.

> Thank you to the people who reversed tag structures, preserved map files, wrote a forum guide, patched a forgotten tool, built a multiplayer arena, tested against obscure editions, organized archives, or answered a beginner's question. Guilty Spark grows from those shared discoveries.

**Invader offline copy.** [Invader](https://github.com/SnowyMouse/invader) credits Snowy Mouse as lead developer and owner, Aerocatia (Vaporeon) for development and testing, and ST34MF0X for icon design. The tested version corresponds to [Aerocatia’s 0.55.0 version commit](https://github.com/SnowyMouse/invader/commit/33518109f2d7d1694a41b4ea7e957d244eb1866f). Spark’s local copy and verification code is original. The personal copy keeps Invader’s LICENSE.md, GPLv3.txt and the component notices from licenses/. Spark does not bundle these programs in its installer.

## Attribution principles

- This is **not** an exhaustive registry of every contributor. Some historical forums and source links have disappeared, and handles can be ambiguous; do not invent individuals or assign ownership from filenames alone.
- Include a link to the strongest surviving primary source when available, plus a contribution description. The user's editable nominations are **unverified** and local-only until someone checks them.
- Keep the difference clear between community history, executable rights, source-code licenses and rights to distribute Halo copyrighted assets.
- No binaries, decompiled proprietary game code, copyrighted textures or audio are bundled with this project.

## Documented examples and sources

| Credit | Documented contribution | Source |
|---|---|---|
| Halo Editing Kit / Bungie / Microsoft | Tool, Guerilla, Sapien, official Halo editing-kit ecosystem | https://learn.microsoft.com/en-us/halo-master-chief-collection/general/overview-tools |
| Invader / SnowyMouse & Vaporeon | Open-source Halo 1 toolkit, asset processing, tag and cache builders | https://c20.reclaimers.net/h1/community-tools/invader/ |
| MEK / MosesOfEgypt & gbMichelle | Refinery, Mozzarilla and alternative tag-extraction/editing methods | https://c20.reclaimers.net/h1/community-tools/mek/ |
| The Reclaimers Library (c20) | Current schema references and tutorial documentation | https://c20.reclaimers.net/ |
| Gravemind2401 / Reclaimer | Published MCC texture container and chunk layout research consulted for the independent reader | https://github.com/Gravemind2401/Reclaimer |
| Zatarita / SeT | Public Saber ipak/imeta format research | https://github.com/Zatarita/SeT |
| Halo Maps, HaloMods and early forums | Map sharing, tutorials, old utilities and community experiments | https://www.halomaps.org/ |
| MacGamingMods, Halo Demo modders and Fonzie/Fonzeh | Preservation and experimentation with Halo's Mac and Demo editions | https://macgamingmods.com/ |
| Everyone who taught and helped another modder | Independent tutorials, community support, debugging, oral knowledge and credits in the maps themselves | https://c20.reclaimers.net/h1/guides/ |

## An editor built for teaching

The safest tutorial is one that explains **what the tool really writes**, and **how to reverse it**. For every feature prefer:

1. A real, demonstrable task, with the exact source format/engine version stated.
2. A friendly tooltip describing the action, its dependency and its side effects.
3. A clean source snapshot/backup and a rollback path before any tool writes.
4. One visible verification result, not a fake green success badge.
5. Credits and references to the people who published the techniques.

Different Halo runtimes use different data layouts and toolchains. The integrated console runs only approved commands and prints their output; a separate Windows editor cannot magically become a native embedded editor, and a live editor preview is not a running Halo game.

See the Community Thanks page in-app to suggest and export additional sourced nominations.
