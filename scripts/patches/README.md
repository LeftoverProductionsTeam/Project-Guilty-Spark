# Invader compiler adaptations

Both patches adapt [SnowyMouse/invader at `696830ff80af227e84e7237c2ef26eb2301ed110`](https://github.com/SnowyMouse/invader/tree/696830ff80af227e84e7237c2ef26eb2301ed110) by Snowy (@SnowyMouse) and the Invader contributors. Aerocatia authored the [pinned commit](https://github.com/SnowyMouse/invader/commit/696830ff80af227e84e7237c2ef26eb2301ed110). The adaptations retain **GPL-3.0-only**. The [separate Linux tool build](../build-invader-expanded-sky.sh) preserves Invader’s [license notices](https://github.com/SnowyMouse/invader/blob/696830ff80af227e84e7237c2ef26eb2301ed110/LICENSE.md) and `gplv3.txt`.

Spark changes two upstream files, the [scenario schema](https://github.com/SnowyMouse/invader/blob/696830ff80af227e84e7237c2ef26eb2301ed110/src/tag/hek/definition/scenario.json) and [scenario compiler](https://github.com/SnowyMouse/invader/blob/696830ff80af227e84e7237c2ef26eb2301ed110/src/tag/parser/compile/scenario/pre_compile.cpp).

- [Expanded skies](invader-mcc-expanded-sky.patch) permits up to 16 skies for MCC Halo 1 and enforces the limit of eight on other targets after merging child scenarios.
- [Vehicle placement](invader-mcc-vehicle-bsp.patch) adds the MCC vehicle BSP bitmask and clears those padding bytes on other targets. The `--vehicle-bsp` build applies both patches.

## Build dependencies

The build uses the [Rat In a Tube script compiler](https://github.com/SnowyMouse/riat/tree/c1380cbfc708d89a3713af57b48d3f4368c34f8a) from SnowyMouse/riat at `c1380cbfc708d89a3713af57b48d3f4368c34f8a` with a [pinned Cargo lockfile](invader-expanded-sky-riat.Cargo.lock). The [Corrosion contributors](https://github.com/corrosion-rs/corrosion/tree/5239c1b64742bb03e13f10822ca8ef5e52f75f71) provide Rust integration for CMake at `5239c1b64742bb03e13f10822ca8ef5e52f75f71`. These projects retain their own licenses and notices.
