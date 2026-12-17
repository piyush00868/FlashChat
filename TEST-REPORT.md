# FlashChat verification

Local run on 17 December 2026. The compiled application was tested on Windows with synthetic traffic. Nothing was deployed to Render.

## Checks

| Command or check | Result |
| --- | --- |
| `npm ci --include=dev` | Pass from a fresh dependency directory. 32 packages installed. Windows initially locked files in an older installation. |
| `npm run typecheck` and `npm run build` | Pass. Vite emitted public assets and TypeScript emitted the server. |
| `npm test` | Pass, 8 tests covering crypto, validation, live WebSocket clients, ring history, limits, heartbeat and teardown. |
| `npm run test:browser` | Pass, 10 tests across Chromium and Firefox with independent profiles, including mixed-engine pairs in both directions. |
| `npm run test:production` | Pass, 1 compiled-server lifecycle test with production settings and simulated trusted proxy headers. |
| `npm run bench` | Pass on the local build. See the measurements below. |
| Development entry point | Pass. Chromium entered a one-to-one room through Vite after moving its reload socket off the conflicting default port. |
| Dependency check | npm audit reported zero known vulnerabilities at test time. This is separate from a security review. |
| Blueprint | The public [Render schema](https://render.com/schema/render.yaml.json) accepted the YAML using JSON Schema 2020-12. Render CLI and live platform validation were not run. |

## Acceptance evidence

The test sources are [cryptography](tests/crypto.test.ts), [relay](tests/relay.test.ts), [browsers](tests/browser.spec.ts), [production](tests/production.smoke.ts) and [benchmark](tests/bench.ts). Tracing, video and screenshots are disabled in the browser suite. Clipboard tests use an isolated in-page substitute or simulate denial.

| ID | Result | Evidence and scope |
| --- | --- | --- |
| A01 | Pass | Browser tests created rooms and joined by code and fragment link, checked focus and explicit submission, and rejected blank, invalid and duplicate input. Relay tests covered Unicode folding. |
| A02 | Pass | Three competing sockets attempted the last seat in each room type. One welcome was delivered at the correct capacity. Each rejection contained only an error. |
| A03 | Pass | The relay accepted 105 encrypted numbered messages. A new client verified sequences and decrypted values 6–105, then 106 exactly once as it joined. The benchmark also verified 30 browser admissions with 100 decrypted rows each. |
| A04 | Pass | A separate room saw no events. A non-host lock failed. Host transfer preserved the lock. A mixed-engine pair required explicit unlock before a replacement saw history. |
| A05 | Pass | Normal leave, abrupt close, solo refresh and a socket withholding pong were exercised. The silent client was removed in about 25 seconds, including the 15-second initial ping interval. The map was empty on detection. Old codes failed. |
| A06 | Pass | Closing a real browser socket disabled sending. Open-room retry restored one copy of the transcript. Locked and expired retries stopped. Silent network loss was tested separately at the relay. |
| A07 | Pass | Browser frames and relay room contents were checked for the synthetic secret and body. The wire schema contains no content key. Wrong room/key, changed sender, name, counter, ID and body failed authentication. Replay failed. Forced browser encryption failure generated no send event. |
| A08 | Pass | The fragment disappeared on load. Sampled app logs contained no invite or synthetic body. Only theme was present in local storage. Session storage, cookies, Cache Storage and available IndexedDB listings were empty. No hosting or OS-level log inspection was performed. |
| A09 | Pass | Unexpected origins, missing proxy TLS, unauthorized actions, wrong proof, bad JSON, binary input, a 16,385-byte payload and an event flood were rejected. Another socket stayed responsive. Markup remained text. No production load limit is inferred. |
| A10 | Pass | OS dark mode and a saved light override, switching with active chat, draft, transcript, scroll position, blocked storage and clipboard fallback all passed. |
| A11 | Not run | The physical mobile keyboard check remains open. Chromium and Firefox passed desktop and simulated 360, 768 and 1440 px layouts, keyboard navigation, reduced-motion mode, wrapping, IME Enter suppression, typing expiry, jump-to-latest and a 360 × 392 reduced viewport with the composer visible. A resized viewport cannot confirm a native keyboard overlay. |
| A12 | Pass | Playwright used `npm start` on 4037. The compiled listener on 4079 served assets, health and WebSockets. Shutdown sent an end event and close code 1001. A new process rejected the old code. The relay test also observed 503 while draining. Windows dispatched Node's SIGTERM event through test IPC. Actual Linux signal delivery and the hosted smoke test remain pending. |
| A13 | Pass | The local build met the measured targets including the ten-person animation-frame test. No hosted or physical device performance is claimed. |

## Warm-service measurements

Final clean build on Windows 10.0.26300, Intel Core i5-11300H at 3.10 GHz, 8 logical processors, Node 26.15.0, headless Chromium 160.0.8195.19, 1280 × 800 CSS pixels. Region was the local machine. Transport was IPv4 loopback HTTP/WS without TLS or network throttling. A Node HTTP round trip including reading the health response was 1.09 ms p50 and 2.43 ms p95 over 30 requests. This is an application-level estimate. WAN RTT was not measured.

| Interaction | Samples | p50 | p95 | Target |
| --- | ---: | ---: | ---: | ---: |
| Navigation to usable form, fresh browser context | 30 | 55.8 ms | 100.1 ms | < 1,000 ms |
| Encoded initial resources, including Geist | 30 | 43,653 B | 43,653 B | < 100,000 B |
| Group selection to usable room | 30 | 14.4 ms | 22.3 ms | < 300 ms |
| Submit to empty room | 30 | 11.6 ms | 16.4 ms | < 500 ms |
| Submit to room with 100 messages | 30 | 23.6 ms | 31.5 ms | < 500 ms |
| Send to optimistic layout | 100 | 1.2 ms | 1.8 ms | < 16 ms |
| Send to decrypted peer layout | 100 | 3.2 ms | 4.4 ms | < 150 ms |
| Ten-person frame interval | 300 | 16.7 ms | 16.7 ms | 60 fps at 60 Hz |

The frame test averaged **60.0 fps** with no interval above 25 ms. One foreground reader scrolled and edited a draft while eight peers sent a 60-message burst in a ten-member room. These are browser animation-frame callbacks, not a physical display trace.

Each navigation used an empty browser cache. Other interactions used loaded pages and a warm server. The script uses a shared time base of `performance.timeOrigin + performance.now()` across local page contexts, observes DOM additions and forces layout. Measurements end at layout readiness. They exclude display scanout and physical input delay. Bytes use Resource Timing encoded body sizes, excluding HTTP headers. The client bundle includes the encryption logic and uses native Web Crypto. There is no deferred encryption download. Key derivation and history decryption are included in the interaction timings.

## Pending owner verification

Run the [hosted smoke test](README.md#owners-hosted-smoke-test) and [security checklist](SECURITY.md#before-inviting-the-public). Measure free-tier cold starts separately from the warm hosted service. On a real phone, focus the composer in both orientations, open and dismiss the keyboard, type multiple lines, send, scroll up and switch themes. Confirm the active line and send button stay visible and test native clipboard permissions. A live Render service, real touch keyboard, screen reader pass and independent security audit were outside this local run.
