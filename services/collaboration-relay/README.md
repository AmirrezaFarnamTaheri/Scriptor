# Scriptor collaboration relay — experimental WSS service

**Experimental multi-author transport.** The relay forwards opaque updates between authenticated peers. The desktop journal feeds a live Markdown editor. A three-peer TLS test covers relay convergence and a separate two-browser test covers editing, cursors, receipt times and viewer permissions with simulated desktop IPC. End-to-end recovery across multiple installed clients remains unverified. This service does not provide live editing inside Google Docs or Overleaf.

## Join from Scriptor

Save the active Markdown note, open **Drive collaboration**, turn off Drive auto-sync and choose **Write together live**. The room does not need a Google account. Enter the room, document, epoch and writer ID agreed with the operator. Select **Prepare saved note** and give only the public registration key under **Register this device** to the operator. Verify it over a trusted channel. Each writer needs a unique ID and key. After registration, enter the trusted WSS address ending in `/v1/live`. If the copies differ, compare them before accepting the room copy. **Save and leave** waits for the journal and file. If relay delivery is uncertain, reconnect to the same room with the same writer ID to replay pending work.

The editor shows live selections and up to 30 recent events. Names identify authenticated room keys, not verified personal identities. Times come from the receiving device. Bursts from the same peer on the same line are grouped. Activity is not an audit log. Cursor messages are transient and expire after 12 seconds without a heartbeat. Internet delay, disk speed and document size affect latency.

## Register a room and members

In the service directory set `SCRIPTOR_RELAY_DATA_DIR` and `SCRIPTOR_RELAY_BOOTSTRAP_FILE` as below. Set `SCRIPTOR_RELAY_REQUEST` to a private JSON file (0600). Use these fields with the owner's actual registration key and the initial Markdown.

```json
{"roomId":"team","documentId":"paper","epoch":1,"ownerPeerId":"Alice","ownerPublicKey":"-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----\n","markdown":"Shared draft"}
```

Run `node --experimental-sqlite --experimental-strip-types src/cli.mjs prepare` once to generate the private seed, then run `pnpm bootstrap`. Reuse that seed for retries. For each other writer, replace the request file contents with their registration details.

```json
{"roomId":"team","documentId":"paper","epoch":1,"actorPeerId":"Alice","targetPeerId":"Bob","role":"editor","publicKey":"-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----\n"}
```

Run `node --experimental-sqlite --experimental-strip-types src/cli.mjs grant` as the local operator. Use `viewer` for read-only access. For revocation use `revoked` and omit the public key. Stop the service before changing membership offline and restart afterwards so clients reauthenticate. The request and seed files contain sensitive data. Protect them like the room database.

## Editing and recovery

Supply the full seed returned by the owner. Use `initialUpdate` for one frame or replace that field with `initialUpdates`, an ordered array of 1–256 envelopes following the example below. Use distinct message IDs and consecutive owner sequences starting at 1. The private JSON file must fit in 4 MiB. The relay commits the whole seed in one transaction. A retry must match all original frames, even after later edits. New edits start after the seed and any restored local sequence.

The desktop reserves the note before reading its baseline. Other notes remain writable. Ordinary saves, deletes and renames of the reserved note must wait until the owner releases it. A restarted projection can reconcile a lost write receipt when the recovered text exactly matches the file. A differing draft requires review.

A relay receipt confirms delivery. The local journal still holds the updates needed for offline recovery and stops accepting new data at 64 MiB per document and epoch. Preserve the journal if this happens. Automatic checkpoint compaction remains unavailable.

## Components and security boundaries

- `src/room-store.mjs`: SQLite WAL persistence (`synchronous=FULL`) with room/doc/epoch-scoped ACL, deduplicated message IDs, replay cursors, per-document quotas, and durable receipts. `member_keys` stores owner-approved canonical Ed25519 public keys and current roles. Revoked users and rotated keys cannot authenticate again.
- `src/challenge-auth.mjs`: one-time Ed25519 challenges cryptographically bound to room, document, epoch, peer identity and a server-generated nonce; unused attempts expire.
- `src/session-hub.mjs`: challenge/authentication state machine for WebSocket connections. Every read, update, grant and presence event checks the **current** membership and public key in SQLite. Trusted session identity is derived from a verified signature, never taken from request JSON. A committed update gets a durable ACK; it is broadcast to authorized live sockets without the sender's private local vault ID. Reconnecting clients retrieve durable cursor pages.
- `src/server.mjs`: explicit HTTPS/WSS listener using the audited `ws` package. Production requires a real TLS certificate and group/world-unreadable private key; only `/v1/live` and exact subprotocol `scriptor-live-v1` are accepted. Browser Origins must match an operator-provided allowlist, with no wildcard. Message size, WebSocket compression and session counts are bounded. Inbound binary frames, unexpected messages and unapproved clients fail closed.
- `src/cli.mjs`: explicit operator-only `prepare`, `bootstrap`, `grant` and `serve` commands. Neither runs automatically when Scriptor starts. A bootstrap file must be private (`0600` on POSIX). The server does not provide a remote room-creation endpoint.

The operator of this non-end-to-end-encrypted relay **can read collaboration content**. TLS secures the transport, not the contents against the operator. Never place long-lived private signing keys, Google access tokens, Overleaf cookies or vault paths in the server database or URLs.

## Operator bootstrap (development only)

Use Node.js 22.16+ with the exact locked workspace dependency graph. Use a private local directory owned by the operator. On POSIX, set its mode to `0700`. On Windows, restrict the directory and its children, bootstrap file and TLS key to the service account and trusted administrators using ACLs before starting the relay. The relay cannot verify Windows ACLs from Node file modes. Generate an Ed25519 key pair in a trusted native client and keep the *private* key on the client. Create a `0600` bootstrap JSON file containing exactly:

```json
{
  "roomId": "random_room_id",
  "documentId": "random_document_id",
  "epoch": 1,
  "ownerPeerId": "owner_peer_id",
  "ownerPublicKey": "-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----\n",
  "initialUpdate": {
    "version": 1,
    "kind": "LOCAL_UPDATE",
    "vaultId": "local_vault_id",
    "roomId": "random_room_id",
    "documentId": "random_document_id",
    "epoch": 1,
    "peerId": "owner_peer_id",
    "messageId": "unique_seed_id",
    "clientSeq": 1,
    "payload": "base64_crdt_bytes"
  }
}
```

The payload must be a real, independently verified binary CRDT seed; the relay does **not** generate or validate Yjs updates. A source-file string encoded in base64 is not a CRDT seed. A bootstrap repeat with identical content is idempotent; a different owner, epoch, or seed is rejected.

```sh
export SCRIPTOR_RELAY_DATA_DIR=/private/scriptor-relay
export SCRIPTOR_RELAY_BOOTSTRAP_FILE=/private/bootstrap.json
pnpm --dir services/collaboration-relay bootstrap
```

Then run a TLS-enabled WSS listener:

```sh
export SCRIPTOR_RELAY_TLS_KEY=/private/tls-key.pem
export SCRIPTOR_RELAY_TLS_CERT=/private/tls-cert.pem
export SCRIPTOR_RELAY_HOST=127.0.0.1
export SCRIPTOR_RELAY_PORT=8443
# For browser-based clients, explicitly allow each exact Origin:
export SCRIPTOR_RELAY_ALLOWED_ORIGINS='tauri://localhost,app://scriptor'
pnpm --dir services/collaboration-relay serve
```

The public endpoint is `wss://HOST:PORT/v1/live` using subprotocol `scriptor-live-v1`. Native clients that omit `Origin` still need their approved Ed25519 signing identity. TLS private key permissions must be `0600` on POSIX. Do not use test certificates, `rejectUnauthorized: false`, wildcard Origins, or an unprotected proxy in production.

## Wire flow

Clients send JSON messages in this order:

1. `{"type":"hello","scope":{"roomId":"...","documentId":"...","epoch":1,"peerId":"..."}}`
2. Server sends a one-use `challenge` containing `challengeId` and signed message text; client signs the UTF-8 challenge with its registered **private** Ed25519 key.
3. Client sends `{"type":"proof","challengeId":"...","signature":"base64url"}`. On success server replies `ready` with current role.
4. Client sends `{"type":"sync","afterCursor":0}` for bounded replay, or `{"type":"update","update":{...}}` with the versioned local-update envelope. A persistent write receives `ack` (`durable: true`, cursor, duplicate). Existing authenticated peers receive `update` events only after commit.
5. Owner may send `grant` with `targetPeerId`, `role` and optional approved public key. Revocation or key rotation immediately invalidates existing sessions. Ephemeral `awareness` messages do not persist.

A durable server ACK **does not** mean another participant applied the change, nor that the native file was saved. The protocol currently provides cursor replay, not CRDT state-vector reconciliation or snapshot compaction. At the quota limit, further updates are rejected without replacing prior history. Long-offline recovery requires dedicated native storage before user deployment.

## Verification and remaining blockers

Run tests with `pnpm --dir services/collaboration-relay test`; the root source-test runner also discovers the tests. Unit tests cover persistence, key rotation, revocation, signed challenges, three-client routing, pagination, quota refusal and TLS policy. The WSS socket integration test runs when the locked `ws` dependency and OpenSSL are present; test-only self-signed certificates are **not** deployment credentials.

Blocking milestone M1 tasks: native durable operation journal and CAS projection coordinator; a proven Yjs text CRDT with causal update/state-vector semantics and CodeMirror/Monaco incremental bindings; native-managed signing-key storage and relay connection; persistent invitation acceptance and consent UX; published security review; three-device offline/partition/crash convergence and installed-app verification. Google Docs structured rich-text and Overleaf whole-project Git adapters are later, independent milestones. Keep PR #339 in draft until those are complete.
