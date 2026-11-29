# Crew location presentation and navigation UI — 2026-11-29

## Scope and baseline

- Mode: IMPLEMENT_AND_SELF_REVIEW. Owner requested fixing the incorrect missing-location label on outer task cards, polishing Dẫn đường, and reducing technical metadata/helper clutter in Crew details.
- FE baseline: `b5bc1f6`, branch `main`; fetched `origin/main` before editing, tracking SHA `c053c69f8baf24ce910b8afd8cb3cf526cc4bc1d`. No tracked WIP at baseline. Existing untracked files preserved.
- Runtime BE: `2c17e79fda9b088c6efa9ab9537ff4cdc3a280fa`, image `roadguard-crew-sandbox-api:develop-2c17e79`, API `http://127.0.0.1:18181`. BE source read at this SHA; no BE/Web changes.

## Root cause and contract evidence

- API-037 `GET /me/inspection-tasks` returns summary fields without road name or GPS. FE previously treated this omission as the factual absence of a route/location.
- API-080 task detail contains `defectTarget`; case04 (`a04d9ca8-2464-4c0b-829a-79994154bd10`) returns latitude `10.802598035`, longitude `106.572300323`.
- Pinned DTO sources: `RoadGuardSystem.DTOs/Inspections/InspectionTaskResponseDto.cs` and `RoadGuardSystem.DTOs/Inspections/FieldInspectionWorkflowDtos.cs` (`FieldTaskView`). Crew detail/geometry provide route identifiers/geometry, without the road display name.
- PM geometry-draft GET confirms the QA seed has road code `QA-FT-3A-20261129`, road name `QA - Duong 3A, Binh Chanh`, status CONFIRMED. This fixture is not missing its road name. Discovery in `GeometryWorkflowService` is guarded for PM/Supervisor, so Mobile must not use a PM token or fabricate a name from instructions. Remaining road-name discovery: BE_DISCOVERY_GAP for Crew display.
- HTTP_VERIFIED (read): list/detail/geometry/PM road readback HTTP 200. Sanitized evidence: `C:/Users/ACER/AppData/Local/Temp/RoadGuard-Crew-UI-20261128/location-ui-fix/http-readback.json`. Authentication POST only; no business mutation.

## Changes

- Home/Tasks share location presentation: real route fields first; otherwise valid GPS; unread summary shows “Mở nhiệm vụ để xem vị trí”. Only a read detail without valid GPS shows “Chưa có tọa độ dẫn đường”.
- Inbox reuses already-read detail coordinates only from the current session/environment cache and matching actor, task, project, active assignment and version. It copies coordinates only, never detail/ETag/command authority. No extra detail HTTP requests across the list. Before detail has been read, or when cache identity/version differs, the neutral prompt remains.
- Detail refresh/readback also updates its coordinates from the validated response. Dẫn đường retains its handler with a 52dp target, gold navigation icon/border and existing press feedback.
- Technical identifiers remain available through compact rows and explicit “Xem mã đầy đủ”; expanded values remain exact/selectable. Status/mode are localized. WKT wall is replaced with segment count and coordinate metadata; LEGACY_UNKNOWN remains visibly unconfirmed. Map data are unchanged.
- Removed repeated helper lines; retained error/guard messages and made the existing Offline download CTA full width. No command/upload/validation/eligibility/ownership/replay changes.

## Verification

- `npx tsc --noEmit`: PASS, exit 0 on final source.
- `node --test --test-concurrency=4 tests/*.test.cjs`: PASS 2488/2488, 0 failures, duration 327835ms. Log: `C:/Users/ACER/AppData/Local/Temp/roadguard-location-full-final.log`.
- Added location label, cache provenance/session/environment isolation and technical disclosure behavior coverage. Updated existing harness imports/cache mocks for the new presentation dependency; retained prior guard assertions. Initial full run exposed harness failures, resolved before the final full run.
- `git diff --check`: PASS. Runtime icon/UD-06 scan and added-line privacy/secret review: no introduced violations.
- Android: existing Pixel_6_Pro Android 14 Dev Client, 1440×3120. Metro localhost:8081, ADB reverse 8081/18181. New bundle observed (`Android Bundled`, 2239 modules) and changed labels/button observed in app. No rebuild/reinstall/storage clear.
- ANDROID_E2E_VERIFIED, scoped read/navigation: Home and Tasks neutral label; open case04 detail; GPS display; Dẫn đường opens map at matching coordinates; Back returns; location/history read shows 7 segments; technical disclosure expands/collapses with exact UUID; Back to filtered Tasks shows `10.802598° B · 106.572300° Đ` on the outer card.
- Screenshots in the same temp evidence folder: `before-detail.png`, `after-detail.png`, `after-list.png`. Owner-provided screenshots are the list baseline. Images inspected visually.
- No accept/start/reject/upload/download/replay actions, fixture changes or business mutations. Full business/offline/native acceptance NOT_RUN for this UI scope. Existing native acceptance gate unchanged.

## Remaining limitation

Crew navigation still cannot display a real road name/address that its authorized contract does not return. GPS navigation works. No fabricated route display, privilege bypass or API fan-out was added. Metro remains running for owner inspection; old untracked artifacts remain untouched. Commit local only; no push.
