# HookTrace hosted delivery architecture

**Design for Phase 2. No hosted routes, tenants, forwarding or model calls are enabled.**

The local dashboard stays on loopback. Never put a reverse proxy in front of it. The new product has its own authenticated control plane, public signature-verifying ingress and isolated delivery workers. The onboarding playground uses only bundled data. It cannot see live secrets, real destinations, or local archives. Keep the report presentation and its evidence projection portable. Never import the local runner into the hosted process.

## First customer journey

1. Sign in with OIDC, create a workspace and select Playground or Connect a source. Invite teammates as viewer, operator, approver or owner. An invitation is expiring, single use and bound to the intended identity.
2. Choose a provider and environment. Generate an opaque source path and provision the provider's inbound verification secret through a write-only control. Show an example signed staging event. The inbox displays signature outcome, received time, event type, provider ID and delivery status. Hide bodies by default.
3. Register the application through a separate ownership ceremony. Prove domain control by a random, expiring DNS TXT challenge, then complete an endpoint challenge through the restricted connector. An approver enables the exact source-to-destination version after ownership and network checks. The user picks a destination ID on all subsequent requests.
4. Send one authorized staging event. Follow attempts, response status, latency, next retry and final receipt. Open a dead letter, preview redacted metadata, supply a reason and request a bounded replay. Require independent approval for production replay.
5. Select an incident time range and export the Morning Report. Show known facts, delivery uncertainty, missing evidence, unresolved actions and retention gaps. Exclude raw payloads, secrets and unrestricted provider text.

## Service boundaries

| Component | Allowed | Denied |
|---|---|---|
| Browser and gateway | Authenticated resource APIs, reports, approvals | Direct database, worker or local API access |
| Ingress | Resolve a source handle, verify bytes, write event and outbox atomically | Destination selection by payload, arbitrary egress |
| Delivery | Claim leased work, decrypt scoped content, sign once per attempt, send through egress policy | Shell, repositories, arbitrary URLs, redirects or model tools |
| Test worker | Explicitly approved staging suites with bounded synthetic data | Production fan-out, arbitrary bodies and cross-workspace fixtures |
| Report service | Read scoped immutable metadata and receipt views | Mutation, secret decryption, raw provider output |
| Optional agent | Redacted evidence, structured recommendation | Traffic, deployment, credentials, automatic code changes |

Use separate identities and deny-by-default network policies. Browser requests use a server-side session with Secure, HttpOnly, SameSite cookies, CSRF tokens, Origin checks and rotation on role changes. Verify issuer, audience, state, nonce and PKCE. A workspace URL parameter is a selector only. Check active membership and action permission on every call, including downloads. Require elevated authentication for key rotation, exports of sensitive data and production approvals.

## PostgreSQL ownership and invariants

Start with a transactional PostgreSQL queue. Use composite keys beginning with (tenant_id, workspace_id) on every scoped table and foreign key. Scope cache keys, object prefixes, indexes and unique constraints the same way. Reserve tenant membership lookup and opaque source resolution for narrow privileged routines. Set verified scope transaction-locally from server identity. Use forced row-level security with both read and write policies and a non-owner runtime role without BYPASSRLS. Missing scope denies access. Reset pooled connections. Test cross-tenant and same-tenant cross-workspace reads, updates, joins, queue claims and exports, including after connection reuse. [PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)

| Records | Required fields and invariants beyond scope |
|---|---|
| memberships, invites | Subject, role, expiry, revocation, hashed invitation proof |
| sources, secret_versions | Handle digest, environment, provider profile, verification key version and opaque KMS reference |
| destinations, routes | Immutable version, HTTPS host, port, path, ownership expiry, approved network policy, signing key version, source ID, enabled flag |
| events | Source, provider event ID, digest, redacted metadata, encrypted object reference, receipt time, retention deadline. Unique per source and provider event ID |
| deliveries, outbox | Event, destination version, generation, stable idempotency key, next attempt, deadline, lease generation. Unique per event, destination version and generation |
| attempts | Append-only send intent and outcome, attempt number, latency, status class, bounded reason code, signing version. Unique per delivery and attempt |
| approvals, replays, test_runs | Actor, independent approver, exact resource versions, scope digest, reason, limits, expiry, consumption time and parent ID |
| report_snapshots, audit_events | Immutable ordered event IDs, provider-independent fact codes, evidence range, rendering version, redaction policy and integrity digest |

Encrypt each secret and retained payload using authenticated envelope encryption, with the scope, resource, purpose and version as authenticated context. Restrict key use to the worker that needs it. Show generated signing secrets once, store references in application rows and rotate with bounded overlap. Keep inbound and outbound keys separate. No sensitive request headers, full URLs with credentials, request bodies or response bodies in logs or reports. Default to metadata retention, with explicit bounded encrypted retention for delivery and replay. Expired content cannot be replayed. Delete objects and keys on policy deadlines, retain a non-sensitive audit tombstone, and account for backups. [Envelope encryption](https://docs.aws.amazon.com/kms/latest/developerguide/kms-cryptography.html)

## Ingress and delivery protocol

- **Ingress** uses POST /hooks/{opaqueHandle}. Enforce streaming byte and time limits and per-source and workspace quotas before buffering. Select the pinned provider adapter from the source. Verify unmodified bytes, signed message ID and timestamp using the provider SDK or an explicitly configured versioned HMAC scheme with constant-time comparison. Reject ambiguous signature headers, unsigned IDs, stale timestamps and unknown versions. Parse only after verification. [Stripe webhook guidance](https://docs.stripe.com/webhooks)
- **Durability** requires durable encrypted content and a committed event, initial deliveries and outbox entries before acknowledging. Use an atomic insert with a unique constraint. A repeated ID with the same digest receives the same acknowledgement without another delivery. Quarantine a digest conflict. Never leak source existence through detailed unauthenticated errors. Clean up orphaned uploads if the database transaction fails.
- **Destination verification** permits only approved HTTPS endpoint versions. Require domain proof first. Canonicalize hostnames, reject userinfo, fragments, IP literals, unexpected ports and unapproved paths. Recheck DNS and every A and AAAA result at each connection. Reject any non-global, local, reserved, multicast, link-local, private or metadata address including mapped addresses. Bind the actual connection to an approved result while verifying TLS for the original host. Disable redirects and ambient proxies. Independently restrict network egress. Changes to DNS policy, ownership or route version suspend dispatch pending revalidation. Apply the same controls to verification traffic. [OWASP SSRF prevention](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)
- **Dispatch** leases due rows with SKIP LOCKED, tenant fairness and a fencing generation. Commit an attempt intent before I/O. Release the database transaction during I/O. Recheck route, budget, revocation and expiry immediately before sending. Supply only allowlisted headers, an outbound signature over a fresh timestamp, stable event ID and body, and the same idempotency key across retries. Bound connection time, total duration and response bytes. Save the outcome and next state atomically under the current lease.
- **Failure policy** treats 2xx as delivered. Retry transient transport failures, 408, 429 and selected 5xx with exponential backoff, jitter, bounded Retry-After and a hard age and attempt cap. Terminal errors go to dead letters. An expired lease after send intent with no result is uncertain. Reconcile with destination receipts or pause for approval unless the destination has an explicit safe idempotency contract. A fencing token cannot undo a remote effect. Delivery is at least once.
- **Replay** accepts only a prior event ID and verified destination version through a scoped request. Recheck expiry, permissions and payload availability. Require a unique client operation key. A single-use approval binds the exact payload digest, destination, environment, budget and action. Default to the original business key. A deliberate new side effect requires separate approval. Never rewrite the original attempts.
- **Testing** uses a separate staging-only queue, verified workspace-owned endpoint, fixed suite IDs and expiring explicit consent for the number of requests, concurrency and time window. Start with one event before enabling duplicate and concurrent trials. Enforce per-tenant ceilings and an emergency stop. Report observed effects only if the destination supplies trustworthy receipts. HTTP success alone cannot prove exactly one effect.
- **Reports** project a consistent evidence cutoff into incident-specific counts, attempts, timing, failures, retries, replay approvals, uncertainty and human actions. Keep delivery facts separate from the playground's SQLite scenario scores. No synthetic quality gate. Optional recommendations must cite immutable evidence IDs. Any proposed change needs independent human approval and CI.

## Delivery order and gates

1. Build identity, membership, tenant-scoped migrations and deny-by-default tests. Ship an authenticated empty inbox plus the isolated playground.
2. Implement a single signed provider adapter and an inbox with duplicate, changed-body, clock skew, concurrency, crash and quota tests. Keep outgoing traffic disabled.
3. Implement destination proof and policy enforcement. Test redirect denial, mixed DNS answers, rebinding, certificate validation, network denial and revocation in a controlled test network. Then add delivery and run lease-expiry and lost-response drills.
4. Add replay, dead letters, staging suites, incident reports and scoped exports. Prove approval expiry, single use, data deletion and retry caps.
5. Gate launch on independent security review, backup restore, load and abuse testing, incident response and alerting for queue age, tenant saturation, verification failure, delivery uncertainty and dead letters. Keep agent tools disabled until a separate review.
