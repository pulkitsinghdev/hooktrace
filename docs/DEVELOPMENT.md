# Local development

**Current release** · New live dispatch is locked until a transport can independently enforce the provider budget. Historical live setup and cost guidance below does not enable dispatch. Use the [user guide](USER_GUIDE.md) to run a sample.

Run the checks in README first. Treat setup, authentication, external model use, remote publication, deployment and any paid resource as separate decisions. Stop before each one. Never paste credentials into the chat.

Vitest discovers application tests under tests/. Keep private evidence outside this source directory. Some archived operator rehearsals contain standalone Node programs with a .test.mjs suffix. Automatically importing arbitrary run artifacts as tests would execute them with application privileges. The published coverage scope is unchanged.

## Record the baseline

After checking the files and the generated lockfile, initialize only the new project folder. Inspect the staged summary before committing.

~~~powershell
git init -b main
git status --short
git add -- .github .gitattributes .gitignore .env.example docs fixtures runs/README.md sample scripts src tests web README.md SECURITY.md AGENTS.md DEVELOPMENT_STATUS.md LICENSE package.json package-lock.json tsconfig.json vite.config.ts eslint.config.js index.html sonar-project.properties
git diff --cached --stat
git diff --cached --check
~~~

The staged list should contain only reviewed source, documentation, configuration and the lockfile. After review, git commit -m "Add HookTrace reference receiver and regression harness" records a local snapshot. Git may require your name and email. Configure those privately. No remote is involved.

## Tirion development checkpoint

Check Get-Command tirion and tirion --help against the [official documentation](https://www.tirioncode.com/reference/automate/headless/). If the executable is missing, consult the [installation page](https://www.tirioncode.com/). Stop before account or provider setup and confirm the intended model and cost. Prefer a separate environment without unrelated credentials. Require a supported shell sandbox.

The [contribution audit](PROVENANCE.md) records the original source and subsequent Tirion work. Review the two agent steps in src/triage.ts before running an audit or repair. The offline Vitest fixtures exercise the handoff logic without account access. Each live agent uses a separate CLI session. An interrupted call with a saved intent and no validated receipt requires review.

The model budget for the reference watch is zero. A supervised live audit targets two model decisions. Live repair additionally allows up to three coding requests. The worker may edit the file and still reach the limit before returning a final response. An incomplete receipt always blocks acceptance. The one-request CLI flag is a turn cap. Verify provider transport retry limits separately before any unattended use.

## Debug by evidence

- If preflight fails, compare npm.cmd ls with the installed type definitions. Do not substitute a different npm scope.
- If the child fails to bind, verify that Node supports node:sqlite and imports tsx. Check the test directly with npm.cmd test -- tests/receipt.test.ts.
- If the repair is rejected, inspect worker.json. An unavailable sandbox, approval prompt, incomplete task or changed format blocks acceptance. Do not loosen guardrails to force success.
- If the gate remains pending, check the main revision, project key, analysis date, network access, configured Cloud region and API availability. The reader targets sonarcloud.io. It does not support other regions.
- For automatic recovery, inspect the newest checkpoint and audit. A workflow step can replay after intent was recorded. A confirmed result prevents a repeat. An unresolved worker requires review.

Run npm.cmd run coverage to see local coverage. It also counts the lines that the tests execute in separate processes, such as the hosted service and the operator commands. A process that is stopped with SIGKILL cannot report its lines. Never infer test coverage from the number of HTTP requests.
