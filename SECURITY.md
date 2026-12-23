# Security

**Report a problem:** use a private [GitHub security advisory](https://github.com/pulkitsinghdev/hooktrace/security/advisories/new). Do not open a public issue, and do not access other people's data. HookTrace has had automated tests and an internal review. It has no independent audit or certification.

## Workspace service

| Risk | Control |
| --- | --- |
| Forged or replayed events | HMAC over raw bytes, constant-time comparison, five-minute window where the provider signs a time, unique event IDs |
| Requests to internal systems | Public HTTPS on port 443 only. Every resolved address must be public, the connection uses the checked address, and redirects are not followed. |
| Sending to someone else's host | DNS or HTTPS ownership proof, checked again before each send |
| Access to another workspace | Membership check in each transaction, PostgreSQL row policies and a role that cannot bypass them |
| Stolen database copy | Encrypted payloads and secrets, scrypt passwords, hashed session and email tokens. Email addresses and delivery metadata are readable. |
| Account attacks | Limits for each address and login, equal answers for known and unknown email addresses, verification that needs the mailbox and the password, sessions ended by a reset |
| Cross-site requests | Strict host-only cookie, exact Origin, a custom header, JSON only and a strict content policy |
| Abuse and cost | Limits for accounts, workspaces, events, bytes, storage and email. New work is refused at a limit. |
| Leaks through logs | Route templates, status codes and IDs only |

## Known limits

- The host, database and email providers can access what they process. The master key is in the host's secret settings, not in a dedicated key service.
- Rate limits reset when the process restarts. There is no protection against large network floods beyond the host's own.
- GitHub does not sign its delivery ID or a time. A captured request with the same body is treated as a duplicate.
- Members who can open payloads can copy them. Openings are recorded.
- A signed-in user can read enough data to use up the database's free monthly transfer. The database then stops until the allowance resets, and nothing is charged. Remove such accounts.
- There is no two-factor sign-in, single sign-on or control API key yet.
- Do not send card data, health records, government IDs or passwords.

## Receiver experiment and local dashboard

The dashboard on port 4173 has no accounts. It accepts same-origin JSON on loopback only, runs fixed sample jobs and must never be published or tunnelled. Run it as an ordinary user, without unrelated secrets, global Git hooks or untrusted plugins.

The verifier never imports generated code. It accepts one reviewed source shape and runs only the approved statement with parameters. Launching hosted coding agents is locked. The local audit runs in the [offline sandbox](docs/LOCAL-ISOLATION.md). A temporary folder by itself is not a sandbox.

Run records under `runs/` can contain local paths and session identifiers. They stay out of Git. Publish only the sanitised package.
