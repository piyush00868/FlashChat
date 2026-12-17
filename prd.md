# FlashChat

**Product requirements · Web v1 · 17 December 2026**

FlashChat lets two people or a small group exchange text in a temporary, end-to-end encrypted room. Enter a name and a room code to join. Newcomers see recent messages. When the last connection leaves, the room disappears.

## Prompt for Codex

Place this file in the project root. Paste the following prompt into Codex with that project open.

```text
Build FlashChat end to end using the attached prd.md as the product specification. Read the whole file and applicable repository instructions first. Inspect existing work, preserve unrelated changes, and briefly outline your plan. Then implement the working web client, real-time server, encryption, and tests in this session. Continue beyond the plan and mockups.

Use the suggested defaults where a detail is open. Keep both screens fast, responsive and accessible in light and dark themes. Use real browser sessions and real WebSockets. The room code must work without an account. Keep chat state in memory, enforce limits on the server, and remove the room on the last disconnect with no grace period.

Document the encryption design and its limits. Use reviewed cryptographic components and fail closed. Never send plaintext as a fallback or show a misleading security indicator. If a requirement cannot be met, complete the independent work and explain the exact gap.

Run the build, type checks, unit tests, integration tests and multi-browser acceptance tests. Measure the production build against the performance targets. Fix failures you can reproduce. Provide a README with exact local run commands, a short security note and a test report mapped to the acceptance IDs below. Finish with what works, what you measured, and what remains unverified. Prepare a single-instance Render Web Service with render.yaml, production scripts, a health endpoint and self-deployment instructions. I will deploy it on Render myself. Do not publish, push, create hosted resources or incur charges.
```

## 1. Product contract

| Area | Required behavior |
| --- | --- |
| Entry | User-chosen display name. No signup, login, account, email or phone number. |
| Rooms | Choose **One-to-one** or **Group** at creation. Hard limits of 2 and 10 active participants respectively, including the creator. Each joined tab occupies one seat. |
| Chat | Real-time plain text, timestamps, online count, participant list and typing indicators. |
| History | Show the latest 100 accepted messages to every admitted participant, including late joiners. Keep reads and writes in memory. |
| Lifetime | Remove the room immediately when the server detects zero participants. No expiry countdown, recovery window or database. A server restart clears all rooms. |
| Privacy | End-to-end encrypt message bodies in the browser. Let the host lock or unlock admission. Explain who can read history before sharing. |
| Appearance | Premium, restrained monochrome. A visible light/dark toggle on **both** screens is mandatory. |
| Speed | Make chat usable on a phone with a short path to the first message. Measure load, join and message latency separately. |

**Outside v1.** No media uploads, voice, video, permanent profiles, public room directory, saved conversations, analytics, ads or marketing pages.

The 100-message history window, automatic one-to-one lock, host succession, input limits, heartbeat timing and Render example settings are proposed defaults. Keep tunable values together. Preserve the room capacities, memory-only design and zero grace period.

## 2. The two screens

### Home

Place a compact lightning-bolt mark and the **FlashChat** wordmark above a centered form. Keep the theme button in the upper right. Use the line **“Private rooms. Instant conversations.”**

1. **Your name** accepts a trimmed display name. Default to 1–24 Unicode code points. Reject blank names, control characters and duplicates after normalization and case folding within the room. Preserve the chosen spelling for display.
2. **Room code** accepts a pasted code or FlashChat invite link. Trim surrounding whitespace and preserve case. An invite link opens this screen with the code loaded and focus on the name. Never join before the user submits.
3. **Join room** is the primary action. Enter submits a valid form once. Show actionable inline errors and keep valid inputs on failure.
4. **Create room** needs only the name. Open a small inline choice between **One-to-one · 2 people** and **Group · up to 10**. Create and enter in one action. Generate the code automatically.
5. Explain the lifetime in one line. **“Messages disappear from FlashChat when everyone leaves.”**

### Chat room

| Element | Interaction |
| --- | --- |
| Compact header | Show room type, occupancy such as `3/10`, participants, encryption status, theme toggle and **Leave**. Keep secondary actions in an accessible menu on narrow screens. |
| Invite controls | Keep the code masked by default. Offer **Copy code** and **Copy invite link**. Show brief copy feedback and a manual selection fallback. Warn that anyone admitted with the invite can read recent history. |
| Empty state | Show **“Waiting for someone to join”** and the invite actions. Keep the composer available. |
| Conversation | Align your own messages right and others left. Show sender names, local times and lightweight join/leave notices. Preserve newlines, wrap long strings, and keep notices out of the 100-message history. |
| Composer | Sticky at the bottom above the mobile keyboard. Enter sends, Shift+Enter adds a line break, and Enter during text composition never sends. Include a labeled send button. Reject whitespace-only input. Default maximum is 2,000 Unicode code points. |
| Feedback | Show a pending message immediately, then confirm server acceptance or mark failure. Never imply another person has read it. Show new-message count when scrolled up. Keep reading position until the user jumps to latest. |
| Presence | Show names and typing state only to current members. Throttle typing events and clear on send, leave or 3 seconds of inactivity. Never transmit draft text. |

Use clear errors such as **“That room has ended or the code is invalid”**, **“Room full”**, **“Room locked”** and **“That name is taken”**. Never expose the roster or messages to a rejected join.

## 3. Visual system

| Token | Dark | Light |
| --- | --- | --- |
| Page | `#0A0A0A` | `#FFFFFF` |
| Surface | `#141414` | `#F7F7F7` |
| Decorative border | `#262626` | `#E5E5E5` |
| Primary text | `#FAFAFA` | `#0A0A0A` |
| Primary action | White with black text | Black with white text |

- Use self-hosted Geist Sans with a system fallback, selected Lucide SVG icons, generous spacing, and 10–12 px corners. Avoid gradients, heavy shadows and decorative motion.
- On first visit follow the OS color scheme. The sun/moon button switches immediately, labels the destination theme and saves only the explicit preference locally. Apply it before first paint. If storage is blocked, keep the toggle functional in memory.
- Theme changes must keep socket, messages, draft, focus and scroll intact. Use a 150 ms color transition and respect reduced motion.
- Support keyboard navigation, visible focus, accessible labels, readable contrast and touch targets of at least 44 × 44 CSS px for key actions. Announce new messages politely without reading the entire history on join. Use stronger contrast for essential boundaries than decorative borders.

## 4. Room lifecycle and delivery

Use Vite, vanilla TypeScript, native CSS and browser WebSockets. Use Node.js with TypeScript and `ws` for the server. Share typed, versioned event definitions and validate all incoming data at runtime. Maintain one process-local `Map` of rooms. Use a bounded ring buffer for each room's encrypted history.

| Event | Required server behavior |
| --- | --- |
| Create | Create a fresh room and admit its creator as host atomically. Never let a join create a missing room. |
| Join | Validate admission, lock, capacity and name in one operation. Accept only one member per socket. Return roster and ordered history through a sequence number, then stream later events without gaps or duplicates. |
| Send | Verify membership and limits. Associate the message with the socket's participant ID. Assign a monotonically increasing room sequence and timestamp. Acknowledge by client message ID, retain one encrypted copy, and relay to that room only. Evict the oldest entry on message 101. |
| Lock | Only the host may change admission. Reject new joins while locked. Existing participants continue chatting. Default to unlocked on creation. |
| Leave | Remove membership, clear typing state and stop delivery to the departing socket. If the host leaves, transfer control to the longest-connected remaining participant. Preserve the lock. |
| Last exit | In the same cleanup operation, remove the room from the map, drop history and other references, and cancel timers. Make repeated close events harmless. No scheduled deletion delay. |
| Interrupted connection | Detect silent failures with ping/pong. Suggested starting point is a ping every 15 seconds and removal on a missed 10-second response deadline. A normal close or explicit leave skips this wait. |

**Suggested one-to-one safeguard.** Lock automatically when the second person joins. If either leaves, the remaining person must explicitly unlock before a new arrival can see prior messages. Explain this in the unlock confirmation. Group rooms stay open until locked or full.

**Reconnection.** While disconnected, pause sending and show status. Retry briefly with backoff using only in-memory state, subject to the same admission checks. Stop on an explicit leave, lock rejection, full room or expiry. Never recreate a room, silently resend an uncertain message, or bypass a lock. A page refresh loses the local session. A user can re-enter with their code if the room still exists and permits entry. A solo refresh can end the room.

## 5. Security and data boundaries

**Goal.** The relay must be able to deliver and replay encrypted history to admitted members without possessing the secret needed to read it. Treat invite possession as access to the conversation. Display names are self-asserted.

1. **Invite.** Generate 128 random bits in the browser with a cryptographic RNG. Encode as 22 unpadded base64url characters. Validate the canonical encoding. A link has the form `https://<app-host>/#<code>`. Read and remove the fragment immediately with `history.replaceState`. Never put the secret in request paths, query parameters, WebSocket frames or logs. Do not fetch pasted links.
2. **Keys.** Use a reviewed implementation of authenticated encryption, with keys held only in browser memory. Keep the server-visible room lookup and admission values cryptographically separate from the message key. Document key derivation, independent contexts, nonce uniqueness across simultaneous senders and reconnects, and history decryption by newcomers. Use standard primitives and established constructions. No custom ciphers.
3. **Message integrity.** Authenticate room context, protocol version, sender identifier and unique message ID. Reject tampering and cross-room substitution. Deduplicate replays and bound the memory used for this. On crypto failure, do not display unverified text or transmit plaintext. Show the encryption indicator only when the encrypted session is ready.
4. **Visibility.** The relay may see display names, membership, typing state, times, message sizes and network metadata. Keep message bodies encrypted through the server and history buffer. Never persist names, codes, keys, drafts or chats in storage, logs, caches, analytics or crash reports. Only the theme preference may persist as application state. Cache immutable public assets separately.
5. **Abuse controls.** Require HTTPS/WSS in production. Validate the exact WebSocket origin, event shape and authorization for each action. Render user content as plain text. Use a restrictive Content Security Policy, no third-party scripts, and a no-referrer policy. Rate-limit room creation, joins and sending. Cap open connections, live rooms, buffered bytes and frame size. Reject excess work safely. Start with a 16 KiB limit per inbound client frame and chunk history responses as needed.
6. **Limits of the promise.** Deletion removes application access to the data. It cannot erase copies other people made. A shared invite can be forwarded. A room lock controls admission and does not revoke a secret already shared. A compromised device or modified client code can expose text. Do not promise anonymity, verified identity, forward secrecy, forensic erasure or independently audited security. Include a security review checklist before public use.

## 6. Render handoff

**The owner will deploy.** Deliver a project that runs from the repository root with a committed npm lockfile, a pinned supported Node.js LTS version, `.env.example`, `render.yaml` and a README covering both Dashboard and Blueprint setup. Keep real secrets and private URLs out of the repository.

| Render setting | Value |
| --- | --- |
| Service | One Node.js **Web Service** serving Vite's built assets and WebSocket upgrades at `/ws` from the same HTTP server. |
| Instances | One process on one instance. Disable autoscaling and Node cluster mode. No database, Redis, persistent disk or separate static host. |
| Build command | `npm ci --include=dev && npm run build` builds the client and compiles the server. |
| Start command | `npm start` launches the compiled production server. No Vite dev or preview server in production. |
| Listener | Bind to `0.0.0.0` using `process.env.PORT` with a local development fallback. Let Render terminate TLS. Derive the browser's `wss://` endpoint from the current host. |
| Health check | `GET /healthz` returns `200` when ready and `503` when draining. Expose no room information and create no session. Set `healthCheckPath` in the Blueprint. |
| Origins | Allow the exact origin from `RENDER_EXTERNAL_URL` and explicitly configured custom origins via `ALLOWED_ORIGINS`. Allow local development origins only in development. |
| Deployment control | Suggest `autoDeployTrigger: 'off'` so a push cannot unexpectedly end live chats. Document how to deploy a chosen revision manually. |
| Hosting tier | Use `plan: free` for a no-cost example Blueprint. Explain how to select an always-on instance for consistent initial load time. Leave tier and region selection to the owner. |

**Why one instance matters.** Connections can land on different instances, each with its own memory. A restart or replacement during deploy ends rooms on the old process. On `SIGTERM`, stop admission, notify connected clients where possible, close sockets, release room state and exit cleanly. Tell users when a room ends. A deploy can interrupt chat even while the homepage remains reachable.

**Free tier caveat.** Render Free can spin down after 15 minutes without inbound traffic. The next request can take about a minute to wake it. Report cold starts separately and avoid artificial keep-alive traffic.

**Owner's smoke test after deployment.** Check `/healthz` over HTTPS, open the site in two independent browsers and confirm a secure `/ws` connection. Create a group, join with the invite, exchange messages both ways, verify late-join history, then leave from all browsers. Reusing the old code must fail.

## 7. Speed targets

These are targets for a warm service near the users, measured on a production build. Record device, network round-trip time, region, sample size and cache state. Use a consistent test clock across browser sessions. Aim for at least 30 samples per timed interaction and report a smaller sample if necessary. Report p50 and p95 for repeated interactions. Label any unmeasured target explicitly.

| Metric | Target | Measurement |
| --- | --- | --- |
| Initial load | Under 1 s | Navigation to usable home form with an empty browser cache |
| Initial transfer | Under 100 KB compressed | Assets required to use the home form, including initial JS, CSS, HTML and fonts |
| Local response | Under 16 ms | Send action to optimistic message render, independent of network |
| Message delivery | Under 150 ms | Sender action to decrypted text rendered by another client |
| Room creation | Under 300 ms | Confirm room type to usable room with invite ready |
| Join | Under 500 ms | Submit to usable room with recent messages visible. Test both empty and 100-message rooms. |
| Typing and scrolling | 60 fps on a 60 Hz display | Check a full group while receiving a burst of messages |

Keep initial assets small, load only required icons, and avoid rebuilding the transcript on each message. Report any deferred encryption bundle and its effect on join time. Preserve encryption and accessibility if a performance target needs more work.

## 8. Acceptance checklist

For each ID, return **Pass**, **Fail** or **Not run** with evidence. Use synthetic chats. Keep secrets and message contents out of test artifacts. Run browser scenarios with isolated contexts and exercise server limits separately with concurrent clients.

| ID | Test | Pass condition |
| --- | --- | --- |
| A01 | Create and join by code and link | Both paths work without accounts. Invalid codes never create rooms. Blank and duplicate names fail. |
| A02 | Race for the final seat | Only one competing join succeeds. Counts never exceed 2 or 10. Rejected clients receive no history. |
| A03 | Send 105 numbered messages and admit a newcomer | The newcomer receives messages 6–105 in order. A live message during synchronization appears once after them. |
| A04 | Test room isolation and lock | Separate rooms cannot see each other's events. Non-host lock changes fail. Host transfer, group unlock and one-to-one replacement follow section 4. |
| A05 | Leave normally, disconnect abruptly and refresh solo | Room state disappears on the last detected exit. No grace timer survives. An expired code never restores history. |
| A06 | Drop the connection while another member stays | Sending pauses. Rejoining an open room restores available history without duplicate messages. Locked and expired rooms reject the retry. |
| A07 | Inspect a synthetic message in transit and in server memory | Only encrypted bodies reach the relay. No raw invite or content keys appear. Wrong-key, altered and replayed messages are rejected or deduplicated. |
| A08 | Inspect browser storage, logs and URL | Only the theme is saved as app state. No sensitive values remain in app logs, URLs after invite parsing or persistent chat storage. |
| A09 | Exercise defensive controls | Unexpected origins, unauthorized events, malformed frames, oversized payloads and floods are handled safely. Markup displays literally. Other rooms stay responsive. |
| A10 | Toggle both themes on home and in chat | System default and saved override work. Switching with an unsent draft preserves the connection, draft, scroll and conversation. Storage denial does not break the UI. |
| A11 | Use phone and desktop layouts | Test 360, 768 and 1440 px widths, keyboard-only navigation, reduced motion, wrapping, typing expiry and a visible composer with the mobile keyboard open. |
| A12 | Run the production commands with a custom port | One listener serves assets, health and WebSockets. A restart invalidates old codes. Shutdown closes sockets cleanly. Document the separate Render smoke test as pending until deployment. |
| A13 | Benchmark the built application | Include bundle size, latency results, a 10-person chat test, missed targets and remaining measurement gaps. |

## 9. Definition of done

Deliver working source, lockfile, build and test scripts, Render configuration, setup guide, security notes and the acceptance report. The README must give exact commands for a clean install, development, type checking, testing, production build and startup. Include a two-browser walkthrough and instructions for the owner to deploy and verify on Render. Clearly distinguish local verification from hosted verification.

### Implementation references

- Render — [Web Services](https://render.com/docs/web-services), [WebSockets](https://render.com/docs/websocket), [Blueprint fields](https://render.com/docs/blueprint-spec), [environment variables](https://render.com/docs/environment-variables), [health checks](https://render.com/docs/health-checks), [deploy lifecycle](https://render.com/docs/deploys) and [Free service limits](https://render.com/docs/free).
- OWASP — [WebSocket security](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html), [cryptographic storage](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html) and [safe rendering of untrusted text](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html).
- MDN and IETF — [Web Crypto security considerations](https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API), [URL fragments](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment) and [RFC 5869 on key derivation](https://www.rfc-editor.org/rfc/rfc5869).
