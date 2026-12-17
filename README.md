# FlashChat

FlashChat is a two-screen web app for temporary, end-to-end encrypted text rooms. Start a one-to-one room for two tabs or a group for up to ten. Send an invite privately. Admitted members can read the most recent 100 messages. The last detected exit removes the room immediately.

The browser uses TypeScript, native CSS, Web Crypto and WebSockets. One Node process serves the Vite build, upgrades `/ws` and keeps rooms in RAM. There is no database or account system.

- [Security design and pre-launch review](SECURITY.md)
- [Acceptance results and measurements](TEST-REPORT.md)
- [Product requirements](prd.md)

## Run locally

Use Node.js **26.15.0** with npm. The version is pinned in `.node-version`, `package.json` and `render.yaml`. From the repository root, run

```sh
npm ci --include=dev
npm run dev
```

On Windows, stop an existing FlashChat development server with Ctrl+C **before reinstalling**. A live Vite process can lock the native esbuild and Rolldown files that `npm ci` needs to replace. Stopping the server ends any local rooms.

Open [localhost:3000](http://localhost:3000). Development binds to IPv4 loopback and reserves the next port for Vite live reload. A server code change restarts the process and clears all rooms. Stop with Ctrl+C before starting a different listener on the same port.

Use these commands to reproduce the checks and run the compiled build.

```sh
npm run typecheck
npm test
npm run build
npx playwright install chromium firefox
npm run test:browser
npm run test:production
npm run bench
npm start
```

Use `npm.cmd` and `npx.cmd` on Windows if PowerShell blocks the script shims. Playwright downloads test browsers only on the development machine. Browser tests, production smoke tests and benchmarks expect the build to exist. They start their own listeners on ports 4037, 4079 and 4038 respectively. The benchmark intentionally paces room creation to respect the normal rate limit.

`npm start` launches `dist/server/main.js` and binds to `0.0.0.0`. Use localhost for local testing. Without production environment variables the app permits loopback origins for local verification of the compiled assets. Keep this listener off public networks. For example, in PowerShell, use the following for a different local port.

```powershell
$env:PORT = '4100'
npm.cmd start
```

The server reads the process environment. [The example](.env.example) lists the variables. Set them in the shell or hosting environment. Production activates with `NODE_ENV=production` or a Render external URL. It requires a trusted HTTPS proxy, the original Host header and an exact HTTPS origin. Do not run a public plain HTTP origin server. Health checks can access `/healthz` directly.

## Try two browsers

1. Open the same site in independent browser profiles. In the first, enter a name, select **Create room**, then **Group**. Copy the invite link. The code is a secret.
2. Paste it into the other address bar. The fragment should disappear, with focus on the name field. Choose a different name and press Enter. Confirm both windows show 2/10.
3. Exchange text both ways. Enter sends and Shift+Enter starts a new line. A timestamp replacing “Sending…” means the relay accepted the message. It gives no read receipt.
4. Open a third tab with the same invite and check history. Use the people count to inspect names and lock admission. On phones, open the three-dot menu for invite and leave actions.
5. Leave the host tab. The longest-connected remaining member inherits the lock and host controls. Leave all tabs and try the old code. It should fail.
6. Repeat in a one-to-one room. The second arrival locks the room. After a departure, the remaining host must confirm unlocking before a replacement can see prior messages.

A refresh drops the session. A solo refresh may destroy the room. After an interruption, sending pauses while the browser tries to join the existing room again. It never creates a replacement or automatically resends an uncertain message.

## Deploy on Render

Deployment is manual and belongs to the owner. Review [the security checklist](SECURITY.md) first. Keep exactly **one Node process on one Web Service instance**. Independent instances cannot share in-memory rooms. Leave autoscaling and cluster mode disabled. No additional storage, database, worker or static site is required.

### Dashboard

1. In Render, choose **New → Web Service**, authorize the private GitHub repository and choose its `main` branch. Use the repository root, the Node runtime and a region near your users.
2. Set the build command to `npm ci --include=dev && npm run build` and the start command to `npm start`.
3. Set `NODE_ENV` to `production` and `NODE_VERSION` to `26.15.0`. Let Render supply `PORT` and `RENDER_EXTERNAL_URL`. For custom domains, configure them in Render and add `ALLOWED_ORIGINS` with comma-separated HTTPS origins, including any non-default port, without paths or trailing slashes.
4. Set Health Check Path to `/healthz`, Auto-Deploy to **Off** and manual scaling to one instance. Select a plan and review the cost before creating the service.

### Blueprint

Choose **New → Blueprint** in Render, connect this repository, select the desired branch and the root [render.yaml](render.yaml). Review its proposed resources and region before applying. It requests one Free web service, manual deployment and no additional resources. Use a unique service name if necessary. Add any custom origins as above. Review Blueprint sync settings separately before changing infrastructure.

For later releases, use **Manual Deploy → Deploy a specific commit** and select the reviewed SHA. Warn users before restarts and releases. A replacement loses the old process's rooms even if the homepage stays available. During shutdown the service refuses admission, reports 503 while draining, sends a room-ended event where possible, closes sockets and releases room state.

A [Free web service](https://render.com/docs/free) can spin down after 15 minutes without inbound traffic and may take about a minute to wake. Choose an always-on paid plan if predictable startup is important. Avoid artificial traffic. Measure cold starts separately from warm requests.

### Owner’s hosted smoke test

- Request `https://<your-host>/healthz` and expect 200 with `ok`. Confirm HTTPS and a same-host `wss://<your-host>/ws` upgrade with status 101 in two browsers. Verify the proxy passes the correct scheme and Host.
- Follow the two-browser walkthrough above using synthetic text. Test a late arrival and the expired code. Check each custom origin separately.
- Check first-load and reconnect latency in the target region. Verify shutdown and replacement with a disposable test room before inviting users. Avoid saving frames, chat screenshots or invites in reports.

See Render's [Web Service guide](https://render.com/docs/web-services), [Blueprint reference](https://render.com/docs/blueprint-spec), [environment variables](https://render.com/docs/environment-variables) and [deployment guide](https://render.com/docs/deploys).

## Code map

| Path | Responsibility |
| --- | --- |
| `shared/limits.ts` | Capacity, text, retry, heartbeat and abuse-control defaults |
| `shared/protocol.ts` | Versioned event types inferred from runtime guards |
| `client/crypto.ts`, `client/channel.ts` | Key derivation, authenticated messages and ordered socket state |
| `client/main.ts`, `ui.ts`, `transcript.ts` | Entry, room controls, themes and incremental text rendering |
| `server/http.ts`, `static.ts` | Upgrade policy, health, shutdown, headers and static assets |
| `server/rooms.ts`, `limits.ts` | Atomic membership, history, delivery, typing and token buckets |
| `tests/` | Protocol, lifecycle, browser, production and performance checks |

Geist Sans and selected Lucide icons are bundled locally. Their [license notices](client/public/THIRD-PARTY-NOTICES.txt) ship with the build.
