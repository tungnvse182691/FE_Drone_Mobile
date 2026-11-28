# Offline signed sync and legacy evidence

This is the Crew Mobile execution boundary. Backend offline operations also admit PM and, for grant/package preparation operations, Supervisor under separate guards. Operator and Reporter do not receive signed sync enrollment merely because they use Mobile Expo.

## Enrollment and snapshot

PM/Crew uses API-116 to register a device and API-118 to revoke it; API-127 creates a scoped snapshot and API-128 reads it. Registration binds project/device/public keys and current source/task scope. Private keys remain on the device; Backend does not issue or escrow a private key. Lost key, uninstall or device replacement can strand unacknowledged evidence; no recovery is inferred.

## Canonical signed batch

Use the exact Phase 2C wire: P-256 ECDSA, SPKI public key, IEEE P1363 64-byte signature, canonical Web JSON options, descriptor order by `OriginId.ToString("N")`, lowercase SHA-256 hashes and the declared manifest/source registration IDs. Claim digest and encrypted package signature are different formats. Do not use JSON.stringify, DER signatures, client timestamps or altered field order as substitutes.

API-130 accepts the signed sync envelope. API-129 reconciles starts. Per-item outcomes include `COMMITTED`, `REPLAYED`, `PENDING_DEPENDENCY`, `STALE_SNAPSHOT` and `CONFLICT`. Check the durable receipt for each item before acknowledging it locally.

## Crew reassignment

The owner decision dated 28 November 2026 replaces Mobile 42A with section 3 of `ROADGUARD-FE-MOBILE-UPDATE-20261128.md`. `GET /me/inspection-tasks` and the scoped task detail enforce the current assignment. The former Crew can receive `field.task.assignment_ended.v1` and task detail returns `403 field_assignment_reassigned`. The newly assigned Crew uses its own assignment and evidence. A subsequent start retains the first-start origin recorded by Backend. **Receiving H01** and the **Fast Track route handover record** remain separate.

## Legacy 42A evidence

Mobile no longer exposes a 42A screen, recipient card, or export/import command. Existing journal and artifact rows retain their original data and states, including uncertain outcomes. Sync displays existing history without providing a 42A replay action.

`readHandoverCapture` remains available to the legacy admission transport for an existing `RECEIVED` import. It reads the original grant, package and artifact and verifies the recipient, device, manifest, signature and checksums before returning bytes. The original partition and live authorization still apply. Android keeps the package decoder and interoperability tests. The Mobile scope decision leaves the BE contract intact.

`CURRENT_IMPLEMENTED_BE` is source/contract evidence. Native Expo key generation, P-256 interoperability, encrypted queue/package storage and background sync are `PROPOSED_EXPO`/`NOT_VERIFIED_EXPO_E2E`; .NET codec presence is not a device test.
