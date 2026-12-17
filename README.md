# FlashChat

FlashChat lets small groups exchange encrypted text messages in temporary, password-protected rooms without creating accounts.

## Demo

[Try FlashChat](https://flashchat-8724.onrender.com/)

Open the demo in two tabs to try both sides of a conversation. **Room names are public.** Use a sample name and test messages.

## Key features

- Search live room listings by name and see occupancy, capacity and lock status as they change.
- Create a room for 2–10 people, including the creator. Each joined tab takes one seat.
- Join from the directory or an invite link. Both require a display name and the room password.
- See who's typing, use the emoji picker and read up to 100 earlier messages when you join.
- Lock or reopen a room as its creator. Two-person rooms lock automatically when full.
- Confirm before leaving. A guest frees a seat. When the creator leaves or disconnects, the room ends for everyone.

## Tech stack

| Layer | Tools |
| --- | --- |
| Browser | TypeScript, HTML, CSS, WebSockets, Web Crypto, Lucide icons |
| Server | Node.js, TypeScript, `node:http`, [`ws`](https://github.com/websockets/ws) |
| Build and development | Vite, TypeScript compiler, tsx, npm |
| Tests | Node.js test runner, Playwright with Chromium and Firefox |

## Architecture

One Node.js process [serves the web app](server/http.ts) and handles WebSocket connections at `/ws`. The [homepage](client/lobby.ts) filters public listings locally. When someone joins, the [room relay](server/rooms.ts) sends recent history before forwarding new messages in order.

```mermaid
flowchart TD
    subgraph service["One Node.js process"]
        memory["Rooms and encrypted history in RAM"]
        memory <--> relay["WebSocket relay /ws"]
    end
    relay <-->|Encrypted messages| host["Creator's browser"]
    relay -->|Public listings| lobby["Homepage"]
    relay <-->|Encrypted messages| guest["Guest's browser"]
```

The [browser](client/crypto.ts) uses PBKDF2 and HKDF to derive a proof for joining and separate AES-256-GCM keys for messages. The server checks the proof and relays encrypted text. The password and message keys stay in the browser. Both sides validate events against the [shared protocol](shared/protocol.ts).

### Project structure

To trace a message, start with the send form in [`client/main.ts`](client/main.ts). [`client/channel.ts`](client/channel.ts) encrypts and sends the text. [`server/rooms.ts`](server/rooms.ts) assigns a sequence number and forwards the encrypted message to everyone in the room. Each browser decrypts it and displays it through [`client/transcript.ts`](client/transcript.ts).

```text
FlashChat/
├── client/                 Browser app
│   ├── index.html          Page layout and dialogs
│   ├── main.ts             Browser entry point and chat controls
│   ├── lobby.ts            Room search, creation and joining
│   ├── channel.ts          WebSocket connection and message delivery
│   ├── crypto.ts           Key derivation, encryption and decryption
│   ├── transcript.ts       Chat history and message status
│   ├── emoji.ts            Emoji picker
│   ├── ui.ts               Themes, dialogs and notifications
│   ├── style.css           Responsive layout and colors
│   └── public/             Site icon and third-party notices
├── server/                 Node.js service
│   ├── dev.ts              Development server with Vite
│   ├── main.ts             Production entry point and shutdown
│   ├── http.ts             Health checks and WebSocket upgrades
│   ├── rooms.ts            Membership, room locks and message history
│   ├── limits.ts           Connection quotas and rate limiting
│   └── static.ts           Static files, compression and caching
├── shared/                 Code used by the browser and server
│   ├── protocol.ts         WebSocket event types and validation
│   └── limits.ts           Input rules, room capacity and timeouts
├── tests/                  Automated tests and benchmarks
│   ├── browser.spec.ts     End-to-end browser tests
│   ├── crypto.test.ts      Encryption and decryption tests
│   ├── relay.test.ts       WebSocket and room lifecycle tests
│   ├── production.smoke.ts Startup and shutdown of the compiled server
│   └── bench.ts            Local performance benchmark
├── .env.example            Environment variable examples
├── package.json            Dependencies and npm scripts
├── playwright.config.ts    Browser test configuration
├── tsconfig.json           TypeScript settings for the project
├── tsconfig.server.json    Server build settings
├── vite.config.ts          Frontend build settings
├── render.yaml             Render service configuration
└── SECURITY.md             Encryption limits and deployment checklist
```

## Setup

### Run locally

You need Git with access to this repository, [Node.js 26.15.0](.node-version) with npm, and a browser that supports Web Crypto and WebSockets. No database or API keys are required.

```sh
git clone https://github.com/piyush00868/FlashChat.git
cd FlashChat
npm ci --include=dev
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Vite uses the next port for live reload. Stop the server with Ctrl+C before reinstalling dependencies or reusing the port. If PowerShell blocks npm scripts, use `npm.cmd` and `npx.cmd`.

### Environment variables

Local development works without configuration. The server reads the process environment. [`.env.example`](.env.example) is a reference and is not loaded automatically.

| Variable | When to set it |
| --- | --- |
| `PORT` | Defaults to `3000`. Render supplies the listening port. |
| `NODE_ENV` | Leave unset or use `development` locally. Set to `production` when hosting. |
| `RENDER_EXTERNAL_URL` | Render supplies the service's HTTPS origin. Its presence also enables production mode. |
| `ALLOWED_ORIGINS` | Add custom domains as comma-separated HTTPS origins without paths or trailing slashes. Required in production if `RENDER_EXTERNAL_URL` is absent. |
| `NODE_VERSION` | The Render Blueprint pins the runtime to `26.15.0`. |

### Build and test

Run these commands from the repository root. The browser tests, production smoke test and benchmark use the compiled build.

```sh
npm run typecheck
npm test
npm run build
npx playwright install chromium firefox
npm run test:browser
npm run test:production
npm run bench
```

The [test suite](tests/) covers encryption, room behavior, browser interactions and server shutdown. Run `npm start` after building to serve the compiled app. It binds to `0.0.0.0`. Keep local tests on a trusted network.

### Render configuration

The [Blueprint](render.yaml) defines one Node web service with automatic deploys off. Use the repository root, build with `npm ci --include=dev && npm run build`, start with `npm start` and set the health check path to `/healthz`. Production requires a trusted HTTPS proxy that preserves `Host` and sets `X-Forwarded-Proto` to `https`.

## Usage example

1. In the first tab, select **Create room**. Enter **Asha**, name the room **Study group**, choose a unique password of 8–128 characters and set **Number of people** to **4**. Create the room and share the password privately.
2. Send “Which chapter should we review?” before the guest joins.
3. In the second tab, search for **study**, select **Join room** and enter **Sam** and the password. Sam should see Asha's message and both tabs should show **2/4**.
4. Type a reply and press **Enter** to send it. Use **Shift+Enter** for a new line. Select **Leave** and then **Cancel** to stay in the room.
5. In Asha's tab, select **Leave** and confirm **End room**. Both tabs return to the homepage and the listing disappears.

### Owner’s hosted smoke test

After a release, check that [`/healthz`](https://flashchat-8724.onrender.com/healthz) returns HTTP 200 with `ok`. Repeat the example in two browsers and verify that the secure WebSocket connection to `/ws` upgrades with HTTP 101.

## Design decisions and trade-offs

- **In-memory rooms** avoid a database and limit each room's history to 100 encrypted messages. All rooms must share one process, and a restart or deployment clears them.
- **Public discovery** lets guests find a room without an invite. Anyone can see the room name and seat count. The server also sees display names, typing activity and message timing.
- **The creator controls when the room ends.** This makes it easy to close a session for everyone. Refreshing the creator's tab or losing its connection can also end the room without a confirmation.

## Limitations and next steps

Chat is text-only, with a [limit of 2,000 Unicode code points](shared/limits.ts) per message. A shared password cannot verify someone's identity. A captured proof or encrypted message allows offline password guessing, so use a strong, unique passphrase.

The encryption design has not had an independent audit. Next steps include an independent review, testing with real mobile keyboards and screen readers, and checking performance on the deployed service. See the [security checklist](SECURITY.md#before-inviting-the-public).
