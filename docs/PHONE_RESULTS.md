# Phone results (Improvement 3)

The Round 2 promise: measure speed, download size and memory of the on-device AI on budget and mid-range Android phones. This page holds the measurements as they were taken. Nothing here is estimated: an empty cell means the run has not been done.

**Status:** the Device check is built (`src/ai/bench.ts`, 12 tests in `src/ai/__tests__/bench-contract.test.ts`) and deployed. Physical-phone runs are pending. Informally, a tester reported the Round 3 build running on a 4 GB Infinix phone on 11 Dec; there is no Device check result for it, so it is not counted.

## How a phone is measured

1. Use the Round 3 build at https://briefready-finals.pages.dev/ on Wi-Fi (the first run downloads the models).
2. Tap the AI status line, then **Run device check**.
3. Choose the **Round 3** settings profile, tick **Start cold (clears the model cache)** and press Start. When it finishes, save the result (**Copy results (JSON)**, or **Download JSON** where available).
4. Run it again with **Start cold** unticked, for the warm numbers, and save that result too.
5. Repeat steps 3 and 4 with the **Round 2** settings profile.
6. Check the result line: it must name the deployed commit (`briefready-production@<commit>`) with no `-dirty`.
7. Write down the phone model, Android version, Chrome version and RAM.

Each result is saved as `gates/finals/phones/<phone-model>-<round2|round3>-<cold|warm>.json` (or sent to Claude to name and commit). `scripts/phone-ram.ps1` can also read Chrome's memory over USB (`adb shell dumpsys meminfo com.android.chrome`).

What each result contains: settings profile, model profile (`warm` or `compact`), threads, whether the page was cross-origin isolated, download size, cold and warm load per model, per-request inference times, JS heap when the browser exposes it, device memory bucket and Chrome version, an output hash, and the build commit. The same output hash as a laptop on the same profile means the phone produced the same answers.

Both settings load the same models, so the download is the same. They differ in threads: Round 2 settings run the models on one thread, as the Round 2 site on GitHub Pages had to (it cannot send the cross-origin isolation headers that several threads need); Round 3 settings use up to four threads, because since 12 Dec the Round 3 site sends those headers. Each result records its `threads` and `device.crossOriginIsolated`. If Round 3 is not faster on a phone, the table says so.

## Devices

| Slot | Phone | RAM | Android | Chrome | Files |
|---|---|---:|---|---|---|
| Budget (4 GB or less) | pending | | | | |
| Mid-range (6 to 8 GB) | pending | | | | |
| Laptop reference | pending | | | | |

## Results

| Phone | Settings | Model profile | Threads | Download (MB) | Cold load (s) | Warm load (s) | Request median (ms) | Memory (MB) | Output hash | Same as laptop |
|---|---|---|---:|---:|---:|---:|---:|---:|---|---|
| Budget | Round 2 | | | | | | | | | |
| Budget | Round 3 | | | | | | | | | |
| Mid-range | Round 2 | | | | | | | | | |
| Mid-range | Round 3 | | | | | | | | | |

## What changed and what is still slow

Written from the measured rows above once they exist.
