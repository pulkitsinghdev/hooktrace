# Agent operations

Models are optional. Ingestion, storage, delivery, retries, replay and reports work with none installed. The hosted service holds no model credentials and cannot start one.

## Diagnose an incident

1. An operator opens an incident and asks for a diagnosis. The service first applies fixed rules and stores its own assessment. It then writes a prompt that contains only numbers and fixed codes. Payloads, names, addresses and secrets are left out.
2. An owner approves or rejects the task.
3. An operator downloads the task and runs it on their own computer, inside the [offline sandbox](LOCAL-ISOLATION.md):

   ~~~bash
   npm run agent -- hooktrace-task.json receipt.json
   ~~~

4. The operator uploads the receipt. The service checks the prompt digest, model, session and request count. It accepts one of six causes and shows whether the model agrees with the rules.
5. A person decides what to do. After a later attempt, the task shows whether it succeeded.

## Limits that hold

- One model request for each task. The intent is saved first, so an interrupted task is never sent twice.
- No tools, no network, no repository access and no automatic action.
- The answer must be one of the fixed causes. Anything else is rejected.
- An answer is UNVERIFIED in the trust ledger, whatever the model says.
- There is no fallback to a hosted model, and no subscription is used.
- Dispatch to hosted coding agents remains locked, because an independent limit on provider requests cannot be proven.

## What is tested

Automated tests cover the rules, redaction, approval, receipt checks and reuse, with injected model output. The Tirion and Ollama path was exercised in the archived six-hour audit with a different, fixed task. The incident task has not been run with a live model.
