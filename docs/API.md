# API

All examples use `ORIGIN` for the service address. Responses are JSON. The TypeScript shapes are in [web/api.ts](../web/api.ts).

## Send events

`POST ORIGIN/hooks/{source id}` with a body of 1 to 65,536 bytes. Accepted types: JSON (including `+json`), form data, XML, plain text and octet stream. Compressed bodies are not accepted.

**Generic HMAC**

| Header | Value |
| --- | --- |
| `ht-id` | Your event ID: 1 to 96 letters, digits, `_` or `-`. It stays the same when you resend. |
| `ht-time` | Unix time in seconds, within five minutes of the server |
| `ht-signature` | Lowercase hex HMAC-SHA256 of `time + "." + id + "." + raw body`. Use the displayed secret as text. |
| `ht-type` | Optional event type |

**GitHub.** In the repository or organisation, add a webhook with the endpoint and secret, and choose `application/json`. HookTrace checks `X-Hub-Signature-256` and uses `X-GitHub-Delivery` as the event ID. GitHub does not sign that ID or a time, so the same body under a new ID counts as a duplicate. Two genuine events with identical bodies are therefore stored once. GitHub does not retry failed deliveries by itself. Use Redeliver in its settings.

**Stripe.** Add a Stripe source, create an endpoint in Stripe with the address shown, then save its `whsec_` secret in HookTrace. HookTrace checks `Stripe-Signature`, its time and the `v1` values, and uses the event's `id`.

Generic, GitHub and Stripe signatures are tested against fixtures made with the providers' own libraries. Live GitHub and Stripe accounts have not been tested. Other providers are not supported.

| Status | Meaning |
| --- | --- |
| 202 | Stored. `deliveries` is the number of queued sends. This does not mean delivered. |
| 200 | Already stored. Nothing is sent again. |
| 400 | Missing or malformed headers or body |
| 401 | Unknown source, wrong signature, old time, or a suspended or revoked source |
| 409 | The event ID was used before with a different body |
| 413, 415 | Body too large, or unsupported type |
| 429, 503 | A limit or the service capacity was reached. `Retry-After` is set. |

## Receive deliveries

HookTrace sends the original body with `ht-id`, `ht-time`, `ht-signature`, `Idempotency-Key`, `ht-source` and, when known, `ht-type`. `ht-id` is the delivery ID and stays the same on every attempt. The signature works as above, with the destination secret. Answer with 2xx within eight seconds.

| Your answer | Result |
| --- | --- |
| 2xx | Delivered |
| 408, 429 | Retried |
| No connection, DNS or TLS failure before data was sent | Retried |
| 5xx, or no answer after data was sent | Uncertain. Retried only if you marked the receiver as idempotent. |
| Anything else, including redirects | Stopped as a dead letter |

Waits start near 30 seconds and grow with jitter. Retries stop at your attempt limit (1 to 8) or after 24 hours. Prove ownership with a TXT record at `_hooktrace.HOST` or a file at `/.well-known/hooktrace.txt`. Both contain `hooktrace=CHALLENGE`. If several destinations share a host, add one TXT record or one line in the file for each.

## Accounts

The browser session is an HttpOnly cookie. Changes need the headers `Origin: ORIGIN`, `X-HookTrace: workspace` and `Content-Type: application/json`. There are no API keys for the control API yet.

| Route | Body |
| --- | --- |
| `GET /config` | Sign-up state, challenge site key and contact |
| `POST /account/register` | `login`, `password`, `terms`, optional `captcha`, `code` |
| `POST /account/verify`, `/account/reset` | `token`, `password` |
| `POST /account/resend`, `/account/forgot` | `login` |
| `POST /account/login`, `/workspace/logout` | `login`, `password` / none |
| `POST /workspace/account/password`, `/delete` | `current`, `password` / `password` |
| `GET /workspace/account/export` | Your account data |
| `GET`, `POST /workspace` | Your workspaces / create with `name` |
| `POST /workspace/accept`, `/workspace/feedback` | `token` / `message` |

## Workspaces

Reads use `GET /workspace/{space}` followed by:

| Path | Returns |
| --- | --- |
| *(empty)* | Overview with settings, members, sources, destinations and recent records |
| `/events`, `/jobs`, `/incidents` | `{items, next}`, newest first. Use `limit` (1 to 100), `before=next` and `state` (not for events). `next` is null on the last page. |
| `/events/{id}`, `/jobs/{id}`, `/incidents/{id}` | Detail. Opening a payload is recorded. Viewers do not receive payloads. |
| `/usage`, `/metrics?hours=24`, `/alerts` | Quotas, delivery figures and recent failures |
| `/tasks` | The newest 50 diagnosis tasks: state, cause, times. No prompts or evidence. |
| `/tasks/{id}` | One diagnosis task with its evidence, for the local agent |
| `/report…`, `/export/…` | [Morning After](REPORT-API.md) |

Changes use `POST /workspace/{space}/{action}`.

| Role | Actions |
| --- | --- |
| Owner | `source`, `source-edit`, `source-delete`, `secret`, `rotate`, `revoke`, `destination`, `destination-edit`, `destination-rotate`, `destination-delete`, `verify`, `pause`, `deliver`, `erase`, `purge`, `approve`, `reject`, `task-approve`, `task-reject`, `member`, `invite`, `uninvite`, `settings`, `delete` |
| Operator and owner | `cancel`, `replay`, `resolve`, `diagnose`, `task-receipt` |

`replay` takes `id` and needs `acknowledge: true` when the receiver may already have the event. An owner's replay starts at once. An operator's replay waits for `approve`. The exact fields are in [actions.ts](../src/platform/actions.ts).

Delivery states: `queued`, `sending`, `retry`, `delivered`, `dead`, `uncertain`, `approval`, `cancelled`.

## Errors

~~~json
{"error": "Choose a past window of up to seven days", "code": "invalid_window"}
~~~

Use `code` in programs. The text can change. Invalid input also returns `fields`. Every response has an `X-Request-Id` to quote in a report.

`GET /health` shows that the process is up and never reads the database. `GET /ready` also checks the database and its schema.
