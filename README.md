# FlashChat

FlashChat lets small groups exchange encrypted text messages in temporary, password-protected rooms without creating accounts.

## Table of Contents

- [Features](#features)
- [Demo](#demo)
- [Prerequisites](#prerequisites)
- [Installation and Setup](#installation-and-setup)
- [Configuration](#configuration)
- [Usage](#usage)
- [Testing and Benchmarking](#testing-and-benchmarking)
- [Deployment](#deployment)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Project Structure](#project-structure)
- [Design Trade-Offs and Limitations](#design-trade-offs-and-limitations)

## Features

- **Live Directory:** Search public room listings by name and view real-time changes to occupancy, capacity, and lock status.
- **Flexible Room Capacity:** Create rooms for 2–10 participants (including the creator), where each opened browser tab occupies one seat.
- **Easy Joining:** Join rooms via the directory listing or an invite link using a display name and room password.
- **Rich Chat Experience:** View typing indicators, use the integrated emoji picker, and read up to 100 historical room messages upon joining.
- **Access Control:** Lock or reopen rooms as the creator. Two-person rooms lock automatically when full.
- **Room Lifecycle Management:** Confirm actions before leaving. Guest departures free seats; creator departures or disconnects immediately end the room for all participants.

## Demo

Try the live app at [FlashChat](https://flashchat-8724.onrender.com/).

To test both sides of a chat session, open the demo link in two separate browser tabs. Room names are public, so use sample room names and test messages.

## Prerequisites

- Git (with access to this repository)
- [Node.js 26.15.0](.node-version) with npm
- A web browser supporting Web Crypto and WebSockets

No database or external API keys are required.

## Installation and Setup

1. Clone the repository and navigate to the project directory:
   ```sh
   git clone https://github.com/piyush00868/FlashChat.git
   cd FlashChat
   ```

2. Install dependencies:
   ```sh
   npm ci --include=dev
   ```

3. Start the local development server:
   ```sh
   npm run dev
   ```

4. Open [http://localhost:3000](http://localhost:3000) in your browser. Vite uses the next available port for live reload.

Press `Ctrl+C` to stop the server before reinstalling dependencies or reusing the port. If PowerShell on Windows blocks npm scripts, run commands using `npm.cmd` and `npx.cmd`.

## Configuration

Local development works without configuration. The server reads settings from the process environment. The [`.env.example`](.env.example) file provides reference environment variables and is not loaded automatically.

| Variable | Description |
| --- | --- |
| `PORT` | Server listening port. Defaults to `3000`. Set automatically on Render. |
| `NODE_ENV` | Environment mode. Unset or `development` locally; set to `production` for hosting. |
| `RENDER_EXTERNAL_URL` | HTTPS origin supplied by Render. Enables production mode when present. |
| `ALLOWED_ORIGINS` | Comma-separated HTTPS origins without paths or trailing slashes. Required in production if `RENDER_EXTERNAL_URL` is absent. |
| `NODE_VERSION` | Runtime Node.js version. The Render Blueprint pins this to `26.15.0`. |

## Usage

### Step-by-Step Walkthrough

1. **Create a room:** In the first tab, select **Create room**. Enter **Asha** as the display name, name the room **Study group**, set a unique password (8–128 characters), and set **Number of people** to **4**. Create the room and share the password privately.
2. **Send an initial message:** Type and send "Which chapter should we review?" before the guest joins.
3. **Join the room:** In the second tab, search for **study**, select **Join room**, and enter **Sam** as the display name alongside the room password. Sam receives Asha's message, and both tabs show room occupancy as **2/4**.
4. **Interact:** Type a reply and press `Enter` to send. Press `Shift+Enter` to insert a line break. Selecting **Leave** and then **Cancel** keeps you in the room.
5. **End the session:** In Asha's tab, select **Leave** and confirm **End room**. Both tabs return to the homepage and the room listing is removed.

### Hosted Smoke Test

After deploying a release:
1. Verify that [`/healthz`](https://flashchat-8724.onrender.com/healthz) returns HTTP 200 with response body `ok`.
2. Repeat the walkthrough across two browser instances and confirm that the secure WebSocket connection to `/ws` upgrades with HTTP 101.

## Testing and Benchmarking

Run standard type checking, unit tests, end-to-end tests, production smoke tests, and benchmarks from the repository root:

```sh
npm run typecheck
npm test
npm run build
npx playwright install chromium firefox
npm run test:browser
npm run test:production
npm run bench
```

The automated [test suite](tests/) covers encryption logic, room lifecycle behavior, browser UI interactions, and server shutdown routines.

To serve the compiled application locally after building:

```sh
npm start
```

This binds the server to `0.0.0.0`. Execute local tests on a trusted network.

## Deployment

The repository includes a Render [Blueprint](render.yaml) defining a single Node.js web service with automatic deployments disabled.

- **Build command:** `npm ci --include=dev && npm run build`
- **Start command:** `npm start`
- **Health check URL:** `/healthz`

Production deployments require a trusted HTTPS reverse proxy that preserves the original `Host` header and sets `X-Forwarded-Proto` to `https`.

## Tech Stack

| Layer | Tools |
| --- | --- |
| Browser | TypeScript, HTML, CSS, WebSockets, Web Crypto, Lucide icons |
| Server | Node.js, TypeScript, `node:http`, [`ws`](https://github.com/websockets/ws) |
| Build and development | Vite, TypeScript compiler, tsx, npm |
| Tests | Node.js test runner, Playwright with Chromium and Firefox |

## Architecture

A single Node.js process [serves the web app](server/http.ts) and handles WebSocket connections at `/ws`. The [homepage](client/lobby.ts) filters public room listings locally. When a client joins, the [room relay](server/rooms.ts) transmits recent message history before forwarding incoming encrypted messages in order.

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

The [browser](client/crypto.ts) uses PBKDF2 and HKDF to derive join verification proofs and generates separate AES-256-GCM keys for message payloads. The server validates join proofs and relays encrypted payloads. Passwords and encryption keys remain exclusively on client devices. Both client and server validate messages against the [shared protocol](shared/protocol.ts).

## Project Structure

To trace message flow, inspect the send form in [`client/main.ts`](client/main.ts). Transmitted text is encrypted by [`client/channel.ts`](client/channel.ts). The server component [`server/rooms.ts`](server/rooms.ts) assigns a sequence number and relays the payload to room members. Receiving browsers decrypt and render the message using [`client/transcript.ts`](client/transcript.ts).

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

## Design Trade-Offs and Limitations

- **In-Memory Storage:** Eliminates external database requirements but caps room history at 100 encrypted messages. Active room states reside in RAM within a single process and are cleared upon server restart or redeployment.
- **Public Discovery:** Enables guests to locate rooms via public listings showing room names and active seat counts. The server can observe display names, typing indicators, and message timestamps.
- **Creator Room Control:** The room creator controls session availability. Closing, refreshing, or losing connectivity on the creator's tab immediately ends the room session without a confirmation prompt.
- **Message Constraints:** Chat functionality is text-only, enforced by a [limit of 2,000 Unicode code points](shared/limits.ts) per message.
- **Security Considerations:** Shared passwords do not verify participant identity. Intercepted join proofs or encrypted messages are vulnerable to offline password-guessing attacks; strong, unique passphrases must be used.
- **Audit Status & Future Roadmap:** The cryptographic implementation has not undergone an independent security audit. Planned improvements include third-party code review, extended mobile keyboard and screen-reader accessibility testing, and production performance optimization. Refer to the [security checklist](SECURITY.md#before-inviting-the-public) for details.