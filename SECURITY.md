# FlashChat security notes

This design protects text from a relay that follows the protocol and serves the expected client. It has not received an independent security audit. Use test data until you have reviewed the deployment and implementation.

## Discovery, passwords and keys

A homepage socket can subscribe to public listings only. Listings contain the room name, occupancy, capacity, lock state, a public random room ID and a public salt. They exclude participant names, typing, passwords, admission proofs and messages. The relay assigns a fresh 128-bit random ID for each creation. Direct links use a fragment containing only this ID. The first script removes the fragment with `history.replaceState`. A visitor still has to submit a name and password.

The creator's browser generates a random 16-byte salt. [The client](client/crypto.ts) uses Web Crypto PBKDF2-HMAC-SHA-256 with [600,000 iterations](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) to derive 256 bits from the exact UTF-8 password. It imports this result as a non-extractable [HKDF-SHA-256](https://www.rfc-editor.org/rfc/rfc5869) key with UTF-8 salt `FlashChat/v2`. Distinct info strings separate the two purposes.

| Info | Result and visibility |
| --- | --- |
| `admission` | 256-bit bearer proof sent over WSS, retained only in the live room and checked in constant time |
| `messages/<room ID>/<sender ID>` | Non-extractable AES-256-GCM key derived locally for that room and sender |

Never reuse an account password. Choose a long, random room password and share it privately. The raw password and encryption keys stay in the browser. The public salt and a captured proof or encrypted message would allow offline password guessing. The proof itself grants admission but does not directly derive the traffic key. Per-address throttling slows online failures only. This design is not a password-authenticated key exchange. Every member with the password can derive the keys for recent history. There is no forward secrecy.

## Messages

Every admission, including a reconnect, gets a new random 128-bit sender ID from Node. Every message gets a separate random 128-bit browser ID. The 96-bit [AES-GCM IV](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams) combines the first eight message ID bytes and a big-endian 32-bit counter. The writer increments before encryption, starts at 1 and refuses to wrap. There is one writer per admission. The counter prevents IV reuse under that sender key, including concurrent sends. Simultaneous senders and reconnects have independent keys except for a negligible random ID collision. This assumes the relay assigns fresh IDs and clients implement the protocol.

Plaintext is UTF-8. Additional authenticated data is the UTF-8 JSON encoding of `[2, roomID, senderID, displayName, messageID, counter]`. The wire body is canonical base64url ciphertext including a 128-bit tag. The relay takes identity from the socket and supplies order and time. Sequence and wall time are relay metadata outside the tag. A malicious relay could suppress or reorder messages or lie about time and membership. A participant with the password knows everyone's key material. No independent identity or sender verification is claimed.

The server requires increasing counters per membership and tracks the last 512 message IDs per room. Each client checks contiguous sequences and tracks 512 IDs per connection. The initial history snapshot ends at a declared sequence. Rejoining replaces the local transcript with the available window, without resubmitting uncertain sends. These bounded checks do not establish freshness against a malicious relay replaying an entire old session.

Encryption failures have no plaintext fallback. Invalid tags, malformed UTF-8 and invalid text are never displayed as verified messages. The browser validates the 2,000-code-point limit before sending and after opening. The server can only enforce a ciphertext size bound of 8,000 UTF-8 bytes plus the tag. It cannot count characters or validate whitespace inside ciphertext. A modified client may consume a history slot with unreadable data.

## Privacy and operations

- The relay can see names, room membership, timing, sizes, typing, network addresses and the derived admission values. Members can forward the password. The room lock controls future admissions and cannot rotate or revoke a shared secret. A compromised device, browser extension or modified client served by the host can read text.
- The app stores only an explicit theme choice in local storage. HTML and health responses use `no-store`. Hashed public assets are immutable. No application chat logs, analytics or persistent chat store are used. Clipboard history, browser sync, extensions, screenshots, hosting logs and device memory are outside this boundary. Avoid sensitive room names because the directory is public.
- Detected creator exit synchronously drops map membership, the ring and replay references. Silent failures require detection, normally within 25 seconds of the last healthy response. Deletion removes application access. It cannot guarantee forensic erasure or remove copies kept by recipients.
- [HTTP policy](server/http.ts) checks the exact origin, Host, path and proxy scheme. Production requires TLS termination at a trusted edge. Block direct external access to the backend and verify that the proxy overwrites forwarded scheme and appends the rightmost client address. Shared NATs or an extra proxy can group rate limits. Origin checks protect browsers, and native clients can set arbitrary headers.
- [Relay controls](server/rooms.ts) include admission and socket checks, per-address connection, create and join budgets, per-socket event and send budgets, typing expiry, ping deadlines, 16 KiB inbound frames, bounded writes and no WebSocket compression. Defaults cap rooms at 100 and sockets at 500. A slow client can be disconnected. These are protective ceilings, not tested capacity guarantees.

## Before inviting the public

- [ ] Independently review key separation, nonce handling, the shared-password threat model, replay bounds, dependencies and the delivered client build.
- [ ] Re-run the clean build, npm audit and all tests. Review lockfile and applicable browser and server security updates.
- [ ] Verify edge TLS, original Host, forwarded headers, health response, custom domains, blocked origins, CSP and same-origin WSS on the deployed service. Follow the [OWASP WebSocket checklist](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html).
- [ ] Disable request-body, WebSocket payload, clipboard and client crash capture. Review proxy access logs, retention, backups and core-dump settings.
- [ ] Test realistic load, slow receivers, rate budgets and memory on the chosen plan. Confirm one process, manual releases and the shutdown notice.
- [ ] Verify real phone keyboard behavior, screen readers, clipboard permissions, history after lock changes and creator exit on the deployed origin.
