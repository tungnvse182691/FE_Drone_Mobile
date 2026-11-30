# Operator survey type — 2026-11-30

Mode: IMPLEMENT_AND_SELF_REVIEW. Baseline FE `85f8135`; BE `57f5e284ce8b38fb036c92e909b99d10fdc4c376`.

## Source

- Retain raw optional `surveyType` from BE through DTO and local projections. Shared display mapping covers PERIODIC, AD_HOC, BASELINE and unknown/legacy fallback.
- Home, list, detail, decline, work package and local offline reading use the same mapping. Project name and targetBand remain separate; no inferred type, extra requests or mutation authority.
- Command, upload, recovery, GPS, ETag and idempotency behavior unchanged.

## Executed verification

- `npm run typecheck`: exit 0.
- Targeted Operator suite: 88/88 PASS; final Home consistency suite: 15/15 PASS.
- `node --test --test-concurrency=4 tests/*.test.cjs`: 2555/2555 PASS, zero failures/skips, 326923 ms.
- `git diff --check`: exit 0. Self-reviewed diff and added-line privacy/contract checks.
- Docker sandbox image `develop-57f5e28` healthy. Login 200; GET task list (55 rows), detail and work-package all 200. Read-only task checks found matching actor/project/type across the three responses:
  - PERIODIC `6c2fef9e-a8a3-4860-8c02-7a32f58e90aa`.
  - AD_HOC `4a230453-2292-44fd-9f53-6e18b57c8a89`.
  - BASELINE `25324063-5559-4c70-9283-d0ec321e09d6`.
- Android API 34 / Pixel_6_Pro / existing Dev Client: verified Home/list/detail/work package and all three type labels. After API disconnect and force-stop, local reading retained all three task identities/types; opened BASELINE local draft. No task/file/save/upload mutation performed. Restored API reverse and network settings.
- Evidence: `.cache/operator-survey-type-20261130/` (local only). `after-offline-local-list.png` and `after-offline-local-work.png` prove local reading after restart. `after-offline-detail.png` does not prove transport fallback and is not used as such.

## Limits and artifacts

- Emulator visual/read verification is not hardware-security acceptance; `NATIVE_ACCEPTANCE_VERIFIED=false`.
- No fixture mutation, APK/Docker build or push. Owner requested separate local-draft/list UI polish afterward; this record covers type alignment before that edit.
- Free storage: C 5.78 / D 38.67 GiB before original work; C 3.66 / D 38.65 GiB at this checkpoint. Evidence/log folder approximately 3.9 MiB. No source copies or native build artifacts created; historical untracked data preserved.
