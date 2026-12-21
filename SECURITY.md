# Security and scope

Only the bundled synthetic fixture is supported. No arbitrary URL or repository runner exists. The receiver binds loopback on an ephemeral port. Each scenario generates fresh signing material in memory. The synthetic sender signs the exact UTF-8 body and uses the Svix header names. The receiver passes the raw buffer to the library. A changed byte and an old timestamp must both produce a 401 and zero effects. See [Svix verification](https://docs.svix.com/receiving/verifying-payloads/how).

Run in a dedicated, nonprivileged environment with trusted Git configuration, no global hooks, no untrusted plugins or MCP servers, and no unrelated secrets. Treat all source, comments, logs, prompts and worker output as untrusted. Only fixed command arguments are used. Tirion gets a temporary working directory, a restricted environment, required shell sandbox, denied command network access and fail-on-ask. Its model can still require network access. Check your provider terms and local session before enabling it. A disposable folder alone is not an OS sandbox.

The verifier never imports generated TypeScript. It accepts a reviewed source shape and executes only the approved SQL via a parameterized statement. Invalid worker output is discarded. Only validated metadata reaches the dashboard. Audit logging uses fixed messages plus defensive redaction. Never post raw checkpoints, session exports, .env, workspace paths, signing material or provider output. The dashboard has no user authentication and must stay on loopback.

Trust the local machine and run one process per job. A malicious local writer could forge evidence. Process crashes, power loss and remote service timeouts have different failure modes. Do not automatically merge, push, publish or spend money.
