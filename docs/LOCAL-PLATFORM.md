# Local workspaces

Run HookTrace for yourself on one trusted computer. It uses embedded PGlite and local user names, and it listens on loopback only. The hosted service uses PostgreSQL and email accounts. See [deployment](DEPLOYMENT.md).

## Start

~~~bash
npm ci
npm run build
npm run platform
~~~

Open http://127.0.0.1:4180, register, create a workspace and add a source. Then send an event from another terminal. The prompt keeps the secret out of your shell history.

~~~bash
read -rsp 'Signing secret ' secret; printf '%s' "$secret" | node scripts/send-event.mjs SOURCE_UUID order-1; unset secret
~~~

Send it again and you get 200, a duplicate. The [API guide](API.md) has the signature format and every route.

| Setting | Default | Use |
| --- | --- | --- |
| `HOOKTRACE_PORT` | 4180 | Listening port |
| `HOOKTRACE_DATA` | `runs/platform` | Private data folder. It must be yours alone (mode 700). |
| `HOOKTRACE_DESTINATIONS` | empty | Exact HTTPS endpoints that may receive deliveries, separated by commas. Nothing is sent while it is empty. |
| `HOOKTRACE_UPGRADE` | off | Set to 1 to back up and upgrade an older store |

## Upgrade an older store

A new version never changes an existing store without asking. If the schema is older, the service stops and says so. Start it once with `HOOKTRACE_UPGRADE=1`. It copies the closed store to `runs/platform/backups/`, compares every table in the copy, and only then upgrades.

## Back up and restore

Stop the service first. Copy `runs/platform/db` and, separately, `runs/platform/master`. Without the master file the stored payloads and secrets cannot be read. To restore, put both into an empty private folder and start with `HOOKTRACE_DATA` pointing to it. Never run a restored copy beside the original.

Use one process for each store, on a Linux file system. Do not publish this port through a proxy or tunnel.
