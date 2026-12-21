# Engineering decisions

1. Count committed units independently. HTTP success alone cannot prove the credit balance.
2. Keep one Express endpoint and a single SQL statement. A unique message ID makes an atomic insert possible. Concurrent clients share one Node process, so this fixture does not prove multi-host safety.
3. Keep the deliberately incorrect credit update in fixtures/red.ts. The normal receiver uses the reference statement selected by the harness. Signature verification stays enabled on both paths.
4. Only the controlled SQL declaration may change. This deliberately trades general repair flexibility for reviewability. The repair is independent re-creation of a known fix.
5. Use official Omega tool steps, with a separate operation journal. Storage is local and one operator owns a run. A resumed external call is never assumed safe.
6. Keep the dashboard read-only. Untrusted text never becomes a command. There is no arbitrary remote repository selector.
7. The included CI configuration scans main after a push. Require human review and a separate pre-merge analysis before merging later changes. This workflow alone cannot enforce a repository protection rule.
8. The project uses the MIT license as a suggested default. Review copyright and licensing before publication.
