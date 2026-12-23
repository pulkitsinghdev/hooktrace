# Deploy the free beta

**Status on 23 December 2026: deployed at https://hooktrace-beta.onrender.com** on Render Free, Neon Free and Brevo. Registration is open with an access code. The [live test](../DEVELOPMENT_STATUS.md#live-test--23-december-2026) passed. Step 7 below, opening it to everyone, has not been done. Follow this guide to run your own copy. The steps that create accounts or enter secrets belong to the project owner.

## Choice of host

The service needs a long-running Node process, raw TLS sockets with a pinned address, PostgreSQL with roles and row policies, and no charges. Limits below come from the providers' own documentation, read on 23 December 2026.

| Option | Free allowance and limits | Decision |
| --- | --- | --- |
| [Render web service](https://render.com/docs/free) | 750 hours a month for each workspace. Sleeps after 15 idle minutes, and waking takes about a minute. Files are lost on restart. No free background workers. Render says not to use it for production. Without a payment method it suspends services at a limit. | **Chosen** for the app, with the worker in the same process |
| [Neon PostgreSQL](https://neon.com/docs/introduction/plans) | 100 compute hours and 1 GB for each project, 5 GB of egress, sleeps after 5 idle minutes, 6 hours of history. Compute stops when hours run out. | **Chosen** for data |
| [Brevo email](https://www.brevo.com/pricing/) | Up to 300 emails a day after the account is approved | **Chosen**, with one verified sender address and no domain |
| [Resend email](https://resend.com/docs/knowledge-base/account-quotas-and-limits) | 100 emails a day, 3,000 a month | Supported. Sending to other people needs a domain. |
| [Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/plans/) | Up to 20 widgets | Optional. Needed for open registration without an access code. |
| [Cloudflare Workers](https://developers.cloudflare.com/workers/platform/limits/) | 10 ms of CPU for each request | Rejected. Too little CPU for password hashing, and the pinned-address TLS send is not available. |
| [Render PostgreSQL](https://render.com/docs/free) | Expires after 30 days | Rejected |

Known effects: a sender with a short timeout can miss a sleeping service, and GitHub does not retry by itself. An uptime check on `/health` every 10 minutes prevents sleep and uses about 744 of the 750 hours, so run only one always-on free service. This setup is for a beta, not for critical traffic.

## Deploy

1. **Prepare the database.** Sign in to Neon and create a project in Singapore on the Free plan. Do not add a payment method. Copy the *direct* connection string of the owner role.
2. **Create the schema and secrets** on your computer. The command creates the restricted role and writes `runs/hosted/web.env` and `runs/hosted/master-keys`, readable only by you.

   ~~~bash
   read -rsp 'Owner database URL ' HOOKTRACE_OWNER_URL; export HOOKTRACE_OWNER_URL
   npm run hosted -- setup
   unset HOOKTRACE_OWNER_URL
   ~~~

3. **Prepare email.** Sign in to Brevo, verify one sender address and create an API key for transactional email.
4. **Create the service.** In Render choose New, then Blueprint, connect the repository through GitHub sign-in and pick the reviewed branch. [render.yaml](../render.yaml) sets the free plan. Enter the secret values when asked. Use a long random access code. Do not add a payment method.
5. **Check it while registration is closed.**

   ~~~bash
   curl -fsS https://YOUR-HOST/health
   curl -fsS https://YOUR-HOST/ready
   ~~~

   `revision` must match the deployed commit.
6. **Open registration to invited testers.** Set `HOOKTRACE_SIGNUP=open` and keep the access code. Complete the live test below.
7. **Open it to everyone** only after the live test and security review pass. Create a Turnstile widget for the host name, set both keys and remove the access code.

Finally delete `runs/hosted/web.env`, move the master key to a password manager and make a first backup. See [operations](OPERATIONS.md) for backup, rollback and recovery.

## Live test

Use a disposable mailbox and the [staging receiver](../render.receiver.yaml), which is a real HTTPS service you control.

1. Register, read the email, verify, sign out and sign in again. Reset the password once.
2. Create a workspace and a generic source.
3. Deploy the receiver. Add the destination `https://RECEIVER/hooks/ok` with the file method. Put its challenge and secret into the receiver settings, then enable it. Both settings accept a comma-separated list, so all the test destinations can be set up together.
4. Send a valid event, the same event again and one with a wrong secret. Expect 202, 200 and 401.
5. Confirm the delivery, its attempt record and the receiver's count at `/health`.
6. Repeat with `/hooks/busy-once` (retry), `/hooks/reject` (dead letter) and `/hooks/silent` (uncertain). Replay one of them.
7. Restart the service during the test and confirm that nothing is sent twice.
8. Build the Morning After, check its integrity and download each export.
9. Try to read the first workspace from a second account. Expect 403.
10. Send false `x-forwarded-for` and `true-client-ip` headers and confirm that sign-in limits still apply. Render's network refuses a false `cf-connecting-ip` header with 403 before it reaches the service.
11. Delete the test workspace and accounts. Remove the receiver.

Record the date, revision and results in [the status page](../DEVELOPMENT_STATUS.md). Do not call the beta live before this passes.
