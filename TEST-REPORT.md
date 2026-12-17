# FlashChat verification

Protocol v2 local run on 17 December 2026. The compiled application was tested on Windows with synthetic traffic. Nothing was deployed to Render.

## Checks

| Command or check | Result |
| --- | --- |
| `npm ci --include=dev` | Previously verified from a fresh dependency directory. The v2 change uses the same dependency lockfile. |
| `npm run typecheck` and `npm run build` | Pass. Vite emitted public assets and TypeScript emitted the server. |
| `npm test` | Pass, 12 tests covering crypto, validation, live WebSocket clients, ring history, limits, heartbeat and teardown. |
| `npm run test:browser` | Pass, 12 tests across Chromium and Firefox with independent profiles, including mixed-engine pairs in both directions. |
| `npm run test:production` | Pass, 1 compiled-server lifecycle test with production settings and simulated trusted proxy headers. |
| `npm run bench` | Pass on the local build. See the measurements below. |
| Development entry point | Verified on the earlier Vite build. This revision was tested with compiled assets, including a Chromium check of the local preview, live directory and create dialog. |
| Dependency check | The earlier npm audit on the same dependency set reported zero known vulnerabilities. This is separate from a security review. |
| Blueprint | The public [Render schema](https://render.com/schema/render.yaml.json) accepted the YAML using JSON Schema 2020-12. Render CLI and live platform validation were not run. |

## Acceptance evidence

The test sources are [cryptography](tests/crypto.test.ts), [relay](tests/relay.test.ts), [browsers](tests/browser.spec.ts), [production](tests/production.smoke.ts) and [benchmark](tests/bench.ts). Tracing, video and screenshots are disabled in the browser suite. Clipboard tests use an isolated in-page substitute or simulate denial.

| ID | Result | Evidence and scope |
| --- | --- | --- |
| A01 | Pass | Browser tests exercised live search, the four-field create form, fragment links, explicit password entry and incorrect passwords. Relay tests covered duplicate titles and Unicode display-name folding. |
| A02 | Pass | Three competing sockets attempted the last seat in rooms of 2, 4 and 10 seats. One welcome was delivered at the correct capacity. Each rejection contained only an error. |
| A03 | Pass | The relay accepted 105 encrypted numbered messages. A new client verified sequences and decrypted values 6–105, then 106 exactly once as it joined. The benchmark also verified 30 browser admissions with 100 decrypted rows each. |
| A04 | Pass | A separate room saw no events. A non-host lock failed. Guest departure preserved the lock. The creator can unlock the room. Creator exit removed the listing, released history and disconnected all guests. The previous succession rule is superseded. |
| A05 | Pass | Confirmed creator exit, abrupt close, refresh with and without a guest and a socket withholding pong were exercised. The silent client was removed in about 25 seconds, including the 15-second initial ping interval. The map was empty on detection. Expired links failed. Canceling Leave preserved membership and draft text. |
| A06 | Pass | Closing a real browser socket disabled sending. Open-room retry restored one copy of the transcript. A locked retry stopped. A creator refresh ended the room for guests. Silent network loss was tested separately at the relay. |
| A07 | Pass | Browser frames and relay room contents were checked for the synthetic password and body. The lobby contract allows only public identifiers, salt, title, capacity, occupancy and lock. The wire schema contains no content key. Wrong room/key, changed sender, name, counter, ID and body failed authentication. Replay failed. Forced browser encryption failure generated no send event. |
| A08 | Pass | The fragment disappeared on load. Sampled app logs contained no password or synthetic body. Only theme was present in local storage. Session storage, cookies, Cache Storage and available IndexedDB listings were empty. No hosting or OS-level log inspection was performed. |
| A09 | Pass | Unexpected origins, missing proxy TLS, unauthorized actions, wrong proof, bad JSON, binary input, a 16,385-byte payload, invalid seat counts, repeated incorrect passwords and an event flood were rejected. Another socket stayed responsive. Markup remained text. No production load limit is inferred. |
| A10 | Pass | OS dark mode and a saved light override, switching with active chat, draft, transcript, scroll position, blocked storage and clipboard fallback all passed. |
| A11 | Not run | The physical mobile keyboard check remains open. Chromium and Firefox passed desktop and simulated 360, 768 and 1440 px layouts, keyboard navigation, reduced-motion mode, wrapping, IME Enter suppression, typing expiry, emoji insertion at the caret, jump-to-latest and a 360 × 392 reduced viewport with the composer visible. A resized viewport cannot confirm a native keyboard overlay. |
| A12 | Pass | Playwright used `npm start` on 4037. The compiled listener on 4079 served assets, health and WebSockets. Shutdown sent an end event and close code 1001. A new process rejected the expired room ID. The relay test also observed 503 while draining. Windows dispatched Node's SIGTERM event through test IPC. Actual Linux signal delivery and the hosted smoke test remain pending. |
| A13 | Pass | The revised benchmark covers homepage readiness, directory sync, password-based admissions, delivery and frame timing. No hosted or physical device performance is claimed. |

## Warm-service measurements

Final production build on Windows 10.0.26300, Intel Core i5-11300H at 3.10 GHz, 8 logical processors, Node 26.15.0, headless Chromium 160.0.8195.19, 1280 × 800 CSS pixels. Region was the local machine. Transport was IPv4 loopback HTTP/WS without TLS or network throttling. A Node HTTP round trip including reading the health response was 0.93 ms p50 and 1.58 ms p95 over 30 requests. This is an application-level estimate. WAN RTT was not measured.

| Interaction | Samples | p50 | p95 | Target |
| --- | ---: | ---: | ---: | ---: |
| Navigation to search and create controls, fresh context | 30 | 57.8 ms | 74.2 ms | < 1,000 ms |
| Navigation to live directory | 30 | 67.8 ms | 85.8 ms | < 1,000 ms |
| Encoded initial resources, including Geist | 30 | 47,530 B | 47,530 B | < 100,000 B |
| Create submission to usable room | 30 | 116.3 ms | 170.8 ms | < 300 ms |
| Submit to empty room | 30 | 106.7 ms | 118.8 ms | < 500 ms |
| Submit to room with 100 messages | 30 | 127.7 ms | 145.0 ms | < 500 ms |
| Send to optimistic layout | 100 | 1.2 ms | 1.9 ms | < 16 ms |
| Send to decrypted peer layout | 100 | 3.2 ms | 4.2 ms | < 150 ms |
| Ten-person frame interval | 300 | 16.7 ms | 16.7 ms | 60 fps at 60 Hz |

The measured local targets were met. Password derivation added work to creation and joining. The frame test averaged **60.0 fps** with no interval above 25 ms. One foreground reader scrolled and edited a draft while eight peers sent a 60-message burst in a ten-member room. These are browser animation-frame callbacks, not a physical display trace.

Each navigation used an empty browser cache. Other interactions used loaded pages and a warm server. The script uses a shared time base of `performance.timeOrigin + performance.now()` across local page contexts, observes DOM additions and forces layout. Measurements end at layout readiness. They exclude display scanout and physical input delay. Bytes use Resource Timing encoded body sizes, excluding HTTP headers. The client bundle includes the encryption logic and uses native Web Crypto. There is no deferred encryption download. Password stretching, key derivation and history decryption are included in the interaction timings.

## Pending owner verification

Run the [hosted smoke test](README.md#owners-hosted-smoke-test) and [security checklist](SECURITY.md#before-inviting-the-public). Measure free-tier cold starts separately from the warm hosted service. On a real phone, focus the composer in both orientations, open and dismiss the keyboard, type multiple lines, send, scroll up and switch themes. Confirm the active line and send button stay visible and test native clipboard permissions. A live Render service, real touch keyboard, screen reader pass and independent security audit were outside this local run.
