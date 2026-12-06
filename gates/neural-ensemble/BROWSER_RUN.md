# On-device AI browser measurements

6 December 2026, IST. Tested a local production build made from the current Round 2 candidate. The opt-in starts off. The locked Set 4 input and the five engine-layer files named in its report match the reported SHA-256 prefixes. Set 4 was not scored again.

## Laptop Chrome

Chrome 158.0.8127.108, Windows, AMD Ryzen 9 8940HX. Fresh profiles and four synthetic requests for each profile. The compact profile uses a mobile user agent on the same laptop CPU.

| Measurement | Desktop, three models | Compact, two models |
| --- | ---: | ---: |
| Cold enable to ready | 27.83 s | 14.19 s |
| External model assets, observed content length | 241.1 MB | 115.8 MB |
| Cached enable after reload | 3.16 s | 2.59 s |
| Mean worker time across four short requests | 0.651 s | 0.407 s |
| Slowest worker time | 0.791 s | 0.492 s |
| Chrome process tree working set before opt-in | 436.8 MiB | 436.4 MiB |
| Chrome process tree working set at ready | 1,464.3 MiB | 1,302.7 MiB |
| Highest sampled working set during the four reviews | 1,267.3 MiB | 1,190.4 MiB |

The model-asset count excludes same-origin app assets, including the separate 26.86 MB WASM file in the production bundle. Working set is a sampled Windows process-tree measure with possible shared-page double counting. Both profiles registered zero external requests before opt-in, zero re-download of model assets on the cached run, and zero recorded browser errors. Turning AI off returned to the rules review in both profiles.

Type checking, static checks, 175 unit and component tests, and the production build passed. Playwright returned 43 passed and 7 skipped across the desktop and mobile-sized projects. The desktop measurements use headless Chrome and a local HTTP loopback origin that Chrome treats as a secure context. Download times depend on network conditions.

Desktop run log: archived locally in coordination/chrome-ai-bench-local-final.log.

## Runtime source fix (6 December 2026, Claude)

The laptop runs above loaded the ONNX Runtime files (`ort-wasm-simd-threaded.asyncify.mjs` and `.wasm`) from `cdn.jsdelivr.net`, because Transformers.js defaults to that CDN; the 26.86 MB WASM in the bundle was never used. `src/ai/worker.ts` now points `env.backends.onnx.wasm.wasmPaths` at the bundled files, `onnxruntime-web` is a direct dependency at the same pinned version, and `cdn.jsdelivr.net` is removed from the Content Security Policy.

Re-check in headless Chromium in Claude's cloud workspace (shared CPU, production preview build, strict CSP): both runtime files load from the site; the only external hosts are `huggingface.co` and `us.aws.cdn.hf.co`; 235.5 MB of models for desktop and 110.3 MB for the phone profile; ready in 18.2 s and 11.1 s; first review 1.3 s and 1.4 s; zero errors. These timings are from a different machine from the laptop runs above and are not a replacement for them.

## Physical Android

USB debugging sees the device. The direct Chrome debugging endpoint returned an empty response. The local phone test is ready over USB forwarding. It has not received a run.
