# Local workspaces and signed events

Use a single Linux owner and Node 22.22+ or 24. Install locked dependencies, build the UI and run `npm run platform`. Register on http://127.0.0.1:4180, create a workspace, and register a source. Keep the one-time key in a password manager. A separate `npm run dashboard` starts the synthetic playground on 4173. These ports use different APIs. Never publish either server.

## Send an event

Use the source UUID at the end of the endpoint URL. From a local Bash terminal, supply the displayed key to the sender's standard input without storing it in shell history.

~~~bash
read -rsp 'Signing key ' signing_key
printf '%s' "$signing_key" | node scripts/send-local.mjs SOURCE_UUID order_1
unset signing_key
~~~

Refresh the inbox. Sending the same event again returns 200 without a second delivery. A new ID creates a new event. The example body contains no real customer information.

POST /hooks/{source UUID} accepts 1 to 65,536 raw bytes. Sign the ASCII Unix timestamp, a dot, the external event ID, another dot and the exact body bytes with HMAC-SHA256. Use the displayed hex characters as UTF-8 key material. Send lowercase hex in ht-signature, whole seconds in ht-time and a stable 1 to 96 character ASCII letter, digit, underscore or hyphen ID in ht-id. The clock window is five minutes. Responses include 202 accepted, 200 duplicate, 400 invalid envelope, 401 invalid key or time, 409 reused ID with changed bytes, 413 excessive size and 429 quota. Acknowledgement means stored, not delivered.

The quota of 90 signed events per minute for a workspace is charged only after the signature check. Forged or stale requests always receive 401 and never spend that quota, the separate owner action quota or the shared request ceiling. The service keeps one rejection record per source per hour and at most 500 per workspace. A single record can therefore represent many rejected requests. Volumetric floods still cost CPU and need an edge limit before any shared deployment.

## Local control API

POST operations require JSON, matching Origin and X-HookTrace set to workspace. Use a browser session. Never put a cookie or key in a URL. The host is pinned to the numeric loopback origin. Local HTTP uses HttpOnly and Strict SameSite with an eight-hour lifetime. Sign-in revokes previous sessions. A shared or public deployment needs TLS, a Secure host-only cookie, CSRF tokens, account verification and recovery.

| Path | Operation |
|---|---|
| POST /account/register or /account/login | login and password (12+ characters). Local account names have no email identity proof. |
| GET or POST /workspace | Current memberships or create with name |
| POST /workspace/logout | End all sessions for this account |
| GET /workspace/{space} | Members, sources, destinations, 100 latest events and jobs, 200 attempts and activity records |
| GET /workspace/{space}/alerts | Authenticated polling boundary for recent incidents |
| POST /workspace/{space}/member | Owner supplies existing login and role viewer, operator or remove |
| POST /workspace/{space}/source | Owner supplies name, receives secret once |
| POST /workspace/{space}/rotate or /revoke | Source id. Rotation immediately replaces the old secret. |
| POST /workspace/{space}/destination | Source UUID in source, exact approved url, tries from 1 to 5. Save the separate outbound secret. |
| POST /workspace/{space}/verify or /pause | Destination id. Enabling authorizes delivery. Pausing blocks subsequent claims. |
| POST /workspace/{space}/replay | Operator requests redrive by failed or uncertain job id |
| POST /workspace/{space}/approve or /reject | Owner decides by job id. Review external effects first. |
| POST /workspace/{space}/erase or /purge | Delete encrypted event body by id. Purge requires age over seven days. Active work prevents deletion. Metadata stays for deduplication. |

## Destination boundaries

The default list is empty. Only an operator may configure HOOKTRACE_DESTINATIONS as a comma-separated list of exact HTTPS paths. Use only dedicated staging domains under your control. Register a route and publish its random proof as TXT at _hooktrace on the exact host. Keep the proof in place. Verify and enable before sending a new event. Inbound history is never automatically backfilled.

Outbound requests use the same signature format with the outbound secret. The stable delivery UUID is both ht-id and Idempotency-Key. Verify the signature, then enforce uniqueness at the receiver in the same transaction as the business effect. TLS uses the original host and the connection uses one checked address. No redirects. The request is written only after the TLS session is verified. A failure before that point, including DNS, ownership, connection refusal and handshake errors, is recorded as not sent and retried. A lost connection or timeout after that point stops the send as uncertain. So does every 5xx response, because the receiver or a proxy may have acted before failing. HTTP 408 and 429 are retried. Other responses outside 2xx are dead letters. Waits are 30 seconds, 2 minutes, 10 minutes and 30 minutes. The automatic limit includes the initial send. An approved redrive can send again with the same key, up to ten lifetime attempts. A non-idempotent receiver needs manual reconciliation.

## Operator runbook

- Use one process per store on a private Linux filesystem. No simultaneous writers or shared mount. GET /health checks the database. Watch ht_job state, oldest due time, ht_attempt latency and ht_log rejection rate. Structured error messages exclude payloads. The local rate limiter resets at restart. Per workspace limits include 20 sources, 10 destinations, 25 members and 1,000 retained bodies.
- The database is embedded PostgreSQL through PGlite. The startup migration in src/platform/store.ts runs transactionally. Only empty databases may roll back through rollbackEmpty. For populated upgrades, stop the process, take a backup, test the upgrade on a private copy, then roll forward. On failure restore the prior binary and matching store in a separate directory.
- Stop ingestion and the queue before backup. Copy runs/platform/db to encrypted storage. Escrow the separate 32-byte master key under separate access controls. Keep both outside Git. Restore into an isolated owner-only directory with egress denied. Verify login, event digests, key decryption, membership, outstanding leases and delivered IDs before resuming traffic. Never run a restored copy alongside the original. Rotation of the master key needs a re-encryption migration.
- A stale send lease becomes uncertain after 60 seconds. Investigate the receiver's durable receipt before requesting replay. Never delete a stuck queue row to force a resend. Revoke compromised sources, pause affected routes and retain non-sensitive incident records.
- Deployment remains local. Production gates include a managed key service, independent database roles and row policies, protected backups and restore drills, bounded metadata retention, externally verified HTTPS delivery, DNS and egress enforcement, centralized abuse limits, operator alerts, load testing and independent security review. See [hosted design](HOSTED-ARCHITECTURE.md).
