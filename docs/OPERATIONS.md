# Operations runbook

Run owner commands on your own computer, never on the web host. Put the database owner address in the environment for one command, and take it from your password manager.

~~~bash
read -rsp 'Owner database URL ' HOOKTRACE_OWNER_URL; export HOOKTRACE_OWNER_URL
npm run hosted -- status
unset HOOKTRACE_OWNER_URL
~~~

| Command | Does |
| --- | --- |
| `setup` | Migrates an empty database, creates the restricted role and writes the secrets to `runs/hosted/` |
| `migrate` | Applies new schema versions |
| `status`, `check` | Totals and queue / consistency checks. `check` exits with 1 on a problem. |
| `backup [file]`, `restore <file>` | Encrypted snapshot / load into an empty database |
| `rekey` | Encrypts stored values again with the first key in the key file |
| `feedback` | Shows messages from users |
| `remove <email>` | Deletes an abusive account and every workspace it owns. This cannot be undone, so back up first. |

## Watch

- Point a free uptime monitor at `/health` every 10 minutes. This reads no database, so the database can still sleep.
- Check `/ready` after a deployment or when `/health` looks wrong.
- `workerLastSuccess` in `/health` shows the worker's last completed pass. It can be about an hour old on a quiet service.
- Logs are JSON lines with a route template, status, time and request ID. Look for `platform_error`, `alert_failed` and `mail_failed`.

## Stay at zero cost

Never add a payment method to the host or database account. Without one, the free services stop at their limits instead of charging. HookTrace also stops earlier by itself: 200 accounts, 20,000 events a day, 700 MB of stored payloads and 90 emails a day. Check the provider dashboards weekly. If an allowance runs out, wait for its reset or lower the limits. Paid plans need the owner's explicit decision.

## Back up and restore

Run `backup` at least weekly and before every migration. The file is encrypted with the master key, so keep the key and the backup in different places. Neither is useful without the other.

1. Close registration and stop the web service.
2. Create an empty database and run `setup` in a new folder, or `migrate` if the restricted role already exists.
3. Set `HOOKTRACE_KEY_FILE` to the original key file and run `restore <file>`, then `check`.
4. Put the new database address and the **original** master keys into the host settings, and start the service.

Everyone signs in again after a restore. Deliveries that were waiting are held as uncertain, because they may have been sent after the backup. Events received after the backup are lost, so ask senders to send them again.

## Rotate secrets

- **Master key.** Put `2:NEWKEY,1:OLDKEY` in the host settings and restart. Write the same line to `runs/hosted/master-keys`, run `rekey` until it reports 0, then remove the old key from the host. Keep the old key for as long as you keep older backups.
- **Database password.** Change it for `hooktrace_web` in the database console and update the host setting.
- **Mail or challenge key.** Issue a new one at the provider, update the host, then revoke the old one.

## Roll back

Redeploy the previous commit in the host dashboard. Code from before a schema change refuses to start on the newer schema. In that case restore the backup you made before the migration. Migrations run in one transaction for each version, so a failed one leaves the earlier version in place.

## Respond to a problem

| Sign | First steps |
| --- | --- |
| Possible data exposure or a broken tenant boundary | Suspend the service in the host dashboard. Keep the logs. Rotate every secret. Tell affected people. |
| Delivery to a wrong or hostile host | Pause the destination. Every send needs a fresh ownership proof, so removing the record also stops it. |
| Queue does not move | Check `/ready` and `workerLastSuccess`, then restart. Expired leases become uncertain and are not sent again. |
| Abuse by one account | Run `backup`, then `remove <email>` |
| Sign-up abuse | Set `HOOKTRACE_SIGNUP=closed` and restart |
| `check` finds a mismatch | Stop the service, make a backup and investigate before changing rows |
