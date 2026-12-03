# Reporter Terrain UI — 03/12/2026

- Mode: IMPLEMENT_AND_SELF_REVIEW; baseline `2f26751`, branch `main`.
- Scope: owner-approved Terrain Reporter Home and six inner screens (report,
  track, detail, supplement, account, profile). Capture/upload-state routes use
  the shared header appearance. UI only; no API, store, journal, auth, GPS,
  checksum, upload, permission, endpoint, dependency or native configuration delta.
- Auth cinematic Login and Knowledge Space WIP are excluded and preserved.
- `NATIVE_ACCEPTANCE_VERIFIED=false`.

## Implementation and visual review

Home uses the approved road hero and cream content panel. Inner screens share
the terrain header, warm cards, typography and spacing. New theme/safe-area
options are opt-in; Crew/Operator and existing shared defaults are unchanged.
MaterialIcons and Roboto native fixes are unchanged. No new animation loop.

Official `assets/logo_hoanghai_icon.png` is RGBA with transparent background;
ReporterHeader uses contain, no tint and no backing frame. The dark/navy truck
details are intrinsic to the asset; the cocoa hero shows through transparent
parts. This explains the dark appearance raised by owner; the asset has not
been recolored/replaced. The generated concept's full seal is not substituted
for the icon-only internal brand asset required by DESIGN.md.

## Executed checks

- `node node_modules/typescript/bin/tsc --noEmit`: exit 0 (before final test-only
  harness changes; runtime TS source unchanged afterwards).
- Reporter focused suite: 120/120 PASS; exact command in this checkpoint:
  `node --test --test-concurrency=2 tests/reporter-modern-ux.test.cjs tests/reporter-home-recovery.test.cjs tests/reporter-track-ux.test.cjs tests/reporter-logout-transition.test.cjs tests/reporter-ui02.test.cjs tests/reporter-ui03.test.cjs tests/reporter-ui05.test.cjs tests/reporter-ui06.test.cjs tests/reporter-ui07.test.cjs tests/reporter-nav01.test.cjs tests/reporter-b2-screen.test.cjs`.
- Full suite executed once with reduced concurrency for RAM:
  `node --test --test-concurrency=1 tests/*.test.cjs`:
  2620 tests, 2610 PASS, 10 FAIL, approximately 678 seconds.
- Six Reporter failures addressed without removing business assertions:
  five G5 mounted-publication tests needed the new theme export in their token
  stub; photo-status spacing assertion needed the existing 8dp value (the source
  value was already 8dp at baseline). Added explicit trailing-chevron assertion.
- Follow-up `node --test --test-concurrency=1 tests/final-reporter.test.cjs tests/reporter-photo-feedback.test.cjs tests/reporter-terrain-ui.test.cjs`:
  42/42 PASS. No second full-suite run.
- Four unresolved full-suite failures belong to excluded Login WIP:
  `tests/fix01-ui.test.cjs` RPT-01 login visual assertion expects first Image
  width 64, receives `100%` from cinematic background; `tests/t02.test.cjs`
  login recovery, mustChangePassword and explicit-403 cases cannot resolve
  `CinematicLoginField.ts` (the WIP component is TSX). Reporter changes do not
  modify Login or this resolver. Full project regression is NOT all green.
- Diff whitespace check PASS; runtime icon/UD-06 scans: no prohibited matches.
  Added source lines: no new network/persistence calls, credential literals or
  disabled font scaling. Review confirms presentation-only handler retention.

## Android evidence and limits

Only existing `emulator-5554`, RoadGuard Dev Client + Metro 8081, Docker sandbox
API 18181. Authenticated synthetic Reporter fixture and existing reports used;
no new photo/report/submission created to prove appearance.

Evidence root: `D:/Do_AN_Drone/FE_AppMobile/.cache/reporter-terrain-concepts-20261203/`.

| Screen | Before | After |
|---|---|---|
| Home | runtime-home-before.png | after-home.png |
| Gửi phản ánh | runtime-report.png | after-report.png |
| Phản ánh của tôi | runtime-track.png | after-track.png |
| Chi tiết | runtime-detail.png | after-detail.png |
| Bổ sung | runtime-supplement.png | after-supplement.png |
| Tài khoản | runtime-account-local-only.png | after-account.png |
| Hồ sơ | runtime-profile-local-only.png | after-profile.png |

`qa-final-comparison.png` and `qa-inner-comparison.png` compare actual screens
with approved generated concepts; real fixture descriptions/status/photos remain.
Final Home is scrolled to top; final profile capture has loaded account data.

- Runtime clean screenshots: Home at 320dp/1.3 and 360dp/1.3; profile at 320dp/1.3;
  report input with keyboard and invalid-submit validation at 320dp/1.3.
  Long text wraps, form remains scrollable, keyboard hides dock, missing inputs
  show local validation. No submission made with invalid fields.
- Files: `responsive-home-320-font1.3.png`, `responsive-home-360-font1.3.png`,
  `responsive-profile-320-font1.3.png`,
  `responsive-report-keyboard-320-font1.3.png`,
  `responsive-report-validation-320-font1.3.png`.
- Final 390dp/1.0 and 430dp/1.0 Home captures are clean and visually reviewed:
  `responsive-home-390-font1.0.png`, `responsive-home-430-font1.0.png`.
  Kept physical density 560; only resized the existing emulator to 1365x2954
  and 1505x3262, waited for layout, then restored. No extra emulator/build.
  Earlier size+density recreation sometimes yielded null hierarchy/transient
  layout and development navigation/linking warnings. A settled cold launch at
  320dp cleared that transient state. No navigation root-cause claim or unrelated
  navigation rewrite in this checkpoint; clean captures do not prove warnings
  cannot recur. The four widths cover Home, not every inner screen/state.
- Shared header tests cover 320/360/390/430dp, long titles, retained back/action,
  scalable text and unchanged logo asset. Node tests do not replace device proof.
- Restored and read back Pixel original 1440x3120, density 560, fontScale 1.0.
- OPPO Android 9, other physical Android devices and iPhone: NOT_VERIFIED;
  owner prohibited OPPO interaction. No standalone/native acceptance claim.
- New image upload, offline replay and all business states were not rerun for
  this presentation-only change; focused logic evidence is separate from E2E.

## Storage

Closeout measurements: before C 1,831,424,000 B (~1.71 GiB),
D 40,014,413,824 B (~37.27 GiB), prior available RAM ~1.17 GiB;
after C 1,301,475,328 B (~1.21 GiB), D 40,020,160,512 B (~37.27 GiB),
available RAM 1.83 GiB. C decreased during the session; no attribution to an
unmeasured process. No additional build, emulator, cache purge or pagefile change.

Keep two runtime assets: `assets/reporter/terrain-road.png` (2,416,587 B) and
`terrain-header.png` (1,408,138 B), plus before/after, comparison and test evidence.
No APK created. Own completed-run intermediates deleted only from the evidence
root: home-first-render.png, qa-contact.png, qa-live-small.png, qa-responsive.png,
responsive-current.png, responsive-live.png, responsive-check.py.
Total actual file lengths removed: 5,744,958 B. No historical/owner evidence,
Login WIP, SDK/Gradle cache, database or device data removed.

Checkpoint is scoped Reporter implementation with the verification limits above;
it is not a claim that all device or full-project acceptance gates are complete.
