# Physical Phone Performance & Memory Results (`Improvement 3`)

Protocol defined in `coordination/finals/PHONE_TEST.md` and executed using BriefReady's in-app **Device check** (`src/ai/bench.ts`) plus optional USB Chrome memory capture (`scripts/phone-ram.ps1` → `adb shell dumpsys meminfo com.android.chrome`).

> **Current status:** Device Check contract & runtime (`bench.ts`, 11 tests) and `scripts/phone-ram.ps1` are built. Physical Android device runs (`Sat 12 Dec` / `Sun 13 Dec`) will populate this table from raw JSON files committed under `gates/finals/phones/`.

## Test Devices

| Slot | Device Model | RAM | Android | Chrome | Raw JSON Path |
|---|---|---:|---|---|---|
| **Budget Android (`<= 4 GB`)** | *Pending (target <= 4 GB RAM device)* | — | — | — | `gates/finals/phones/budget-*.json` |
| **Mid-range Android (`6–8 GB`)** | *Pending Sat run #1* | — | — | — | `gates/finals/phones/midrange-*.json` |
| **High-end Android (`12+ GB`)** | *Pending Sat run #1* | — | — | — | `gates/finals/phones/highend-*.json` |
| **Laptop Reference** | Windows Chromium (baseline `d8330d8` live gate) | — | — | — | Cold `20.2 s`, warm `2.4 s` (live gate prior to `bench.ts`) |

## Round 2 Settings vs Round 3 Settings Comparison

| Device | Settings | Profile (`warm`/`compact`) | Model Download (MB) | Cold Load (s) | Warm Load (s) | Requests Avg (ms) | Heap / ADB Peak PSS (MB) | Output Hash (16 hex) | Matches Laptop? |
|---|---|---|---:|---:|---:|---:|---:|---|---|
| Budget Android | Round 2 | *pending* | — | — | — | — | — | — | — |
| Budget Android | Round 3 | *pending* | — | — | — | — | — | — | — |
| Mid-range Android | Round 2 | *pending* | — | — | — | — | — | — | — |
| Mid-range Android | Round 3 | *pending* | — | — | — | — | — | — | — |

## What Changed & What Remains Slow
*(To be completed strictly from measured before/after numbers on the physical runs above; if cold load or download size did not improve on a given device, this section states so plainly.)*
