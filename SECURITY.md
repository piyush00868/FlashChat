# FlashChat security notes

This design protects text from a relay that follows the protocol and serves the expected client. It has not received an independent security audit. Use test data until you have reviewed the deployment and implementation.

## Invite and keys

The creating browser generates 16 random bytes with `crypto.getRandomValues`. The invite is their canonical 22-character unpadded base64url encoding. A link places it after `/#`. The first script removes the fragment with `history.replaceState` before loading the application. A pasted link must use the current origin and is parsed without a fetch. Joining requires explicit submission.

[The client](client/crypto.ts) imports the invite bytes as a non-extractable Web Crypto HKDF key. It uses [HKDF-SHA-256](https://www.rfc-editor.org/rfc/rfc5869) with UTF-8 salt `FlashChat/v1` and separate UTF-8 info values.

| Info | Result and visibility |
| --- | --- |
| `lookup` | 256 bits, base64url room map key sent to the server |
| `admission` | 256 bits, base64url bearer proof checked with constant-time comparison on join |
| `messages/<sender ID>` | Non-extractable AES-256-GCM key, derived in a browser for that sender |

The relay receives both admission values. They authorize admission checks and cannot derive a message key. Keep them private. Anyone with the actual invite can derive every sender key. After admission a newcomer receives the encrypted history with sender IDs and can decrypt it locally. The shared secret provides no forward secrecy.

## Messages

Every admission, including a reconnect, gets a new random 128-bit sender ID from Node. Every message gets a separate random 128-bit browser ID. The 96-bit [AES-GCM IV](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams) combines the first eight message ID bytes and a big-endian 32-bit counter. The writer increments before encryption, starts at 1 and refuses to wrap. There is one writer per admission. The counter prevents IV reuse under that sender key, including concurrent sends. Simultaneous senders and reconnects have independent keys except for a negligible random ID collision. This assumes the relay assigns fresh IDs and clients implement the protocol.

Plaintext is UTF-8. Additional authenticated data is the UTF-8 JSON encoding of `[1, lookup, senderID, displayName, messageID, counter]`. The wire body is canonical base64url ciphertext including a 128-bit tag. The relay takes identity from the socket and supplies order and time. Sequence and wall time are relay metadata outside the tag. A malicious relay could suppress or reorder messages or lie about time and membership. A participant with the invite knows everyone's key material. No independent identity or sender verification is claimed.

The server requires increasing counters per membership and tracks the last 512 message IDs per room. Each client checks contiguous sequences and tracks 512 IDs per connection. The initial history snapshot ends at a declared sequence. Rejoining replaces the local transcript with the available window, without resubmitting uncertain sends. These bounded checks do not establish freshness against a malicious relay replaying an entire old session.

Encryption failures have no plaintext fallback. Invalid tags, malformed UTF-8 and invalid text are never displayed as verified messages. The browser validates the 2,000-code-point limit before sending and after opening. The server can only enforce a ciphertext size bound of 8,000 UTF-8 bytes plus the tag. It cannot count characters or validate whitespace inside ciphertext. A modified client may consume a history slot with unreadable data.

## Privacy and operations

- The relay can see names, room membership, timing, sizes, typing, network addresses and the derived admission values. Anyone with an invite can forward it. The room lock controls future admissions and cannot rotate or revoke a shared secret. A compromised device, browser extension or modified client served by the host can read text.
- The app stores only an explicit theme choice in local storage. HTML and health responses use `no-store`. Hashed public assets are immutable. No application chat logs, analytics or persistent chat store are used. Clipboard history, browser sync, extensions, screenshots, hosting logs and device memory are outside this boundary. Use private channels to share invites.
- Last detected exit synchronously drops map membership, the ring and replay references. Silent failures require detection, normally within 25 seconds of the last healthy response. Deletion removes application access. It cannot guarantee forensic erasure or remove copies kept by recipients.
- [HTTP policy](server/http.ts) checks the exact origin, Host, path and proxy scheme. Production requires TLS termination at a trusted edge. Block direct external access to the backend and verify that the proxy overwrites forwarded scheme and appends the rightmost client address. Shared NATs or an extra proxy can group rate limits. Origin checks protect browsers, and native clients can set arbitrary headers.
- [Relay controls](server/rooms.ts) include admission and socket checks, per-address connection, create and join budgets, per-socket event and send budgets, typing expiry, ping deadlines, 16 KiB inbound frames, bounded writes and no WebSocket compression. Defaults cap rooms at 100 and sockets at 500. A slow client can be disconnected. These are protective ceilings, not tested capacity guarantees.

## Before inviting the public

- [ ] Independently review key separation, nonce handling, the shared-invite threat model, replay bounds, dependencies and the delivered client build.
- [ ] Re-run the clean build, npm audit and all tests. Review lockfile and applicable browser and server security updates.
- [ ] Verify edge TLS, original Host, forwarded headers, health response, custom domains, blocked origins, CSP and same-origin WSS on the deployed service. Follow the [OWASP WebSocket checklist](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html).
- [ ] Disable request-body, WebSocket payload, clipboard and client crash capture. Review proxy access logs, retention, backups and core-dump settings.
- [ ] Test realistic load, slow receivers, rate budgets and memory on the chosen plan. Confirm one process, manual releases and the shutdown notice.
- [ ] Verify real phone keyboard behavior, screen readers, clipboard permissions, history after lock changes and final exit on the deployed origin.
