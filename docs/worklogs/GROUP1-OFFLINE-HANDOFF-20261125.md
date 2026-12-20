# GROUP 1 OFFLINE — STOP & HANDOFF — 2026-11-25

## Trạng thái bàn giao

**STOPPED — GROUP 1 CHƯA DONE.** Owner yêu cầu dừng tại checkpoint hiện tại. Chỉ đọc metadata/evidence sẵn có và viết báo cáo này sau lệnh STOP; không sửa source, chạy test/build mới, tiếp tục Android, mutation BE, commit, push hoặc xóa thêm dữ liệu. Báo cáo để owner và Senior Reviewer kiểm tra; đây không phải independent review.

Phạm vi: prompt `ROADGUARD-GROUP1-FINAL — BE SYNC, ADMISSION UPLOAD, REPAIR & ANDROID ACCEPTANCE`, baseline FE `f3b14f3`, BE local `fb27616`, deployed API `b891e88`.

- Source admission/FIELD/REPAIR đã cập nhật và commit local.
- API sandbox đã cập nhật, hai migration đã áp dụng; evidence bảo toàn dữ liệu trong khoảng deploy có sẵn.
- APK đúng source cuối đã build, cài lên emulator, xác minh hash bản cài; đăng nhập Crew thành công.
- **Chưa nghiệm thu luồng signed FIELD, ba thao tác signed REPAIR, admission/upload/replay và fault/restart matrix trên Android.** Không có per-origin business receipt mới cho các luồng này trong phiên.
- Cold signed creation: `BLOCKED_POLICY`; warm-session Android acceptance: `NOT_RUN`, không kết luận BE thiếu API.

### Quy ước bằng chứng

`PASS` chỉ cho phạm vi đã thực thi; `FAIL` giữ nguyên lịch sử lỗi; `BLOCKED` ghi điều kiện thiếu; `NOT_RUN` là chưa thực thi. `LOGIC_TESTED` không thay `HTTP_VERIFIED` hoặc `ANDROID_E2E_VERIFIED`. `LOCAL_SAVED ≠ SENT ≠ FILE_VERIFIED ≠ WORK_FINISHED ≠ PM_ACCEPTED`.

Đường dẫn gốc:

- FE: `D:/Do_AN_Drone/FE_AppMobile`.
- BE: `D:/Do_AN_Drone/RoadGuardSystem-develop`.
- Evidence phiên: [thư mục evidence](D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124).

## 1. Git FE/BE, commit và WIP

Đọc lại metadata lúc handoff; không fetch mới sau STOP. Ahead/behind dưới đây so với remote-tracking ref hiện có, không cam kết remote chưa thay đổi sau lần fetch trước đó.

### FE

| Mục | Giá trị |
|---|---|
| Branch | `main` |
| HEAD | `bd329a215614507adba4a902a7a3c5a28cafba6c` |
| Cached origin/main | `71aeb0ab45fbc71bf75121e6c221acac108b4ad5` |
| Behind / ahead | `0 / 37` |
| Tracked WIP/index | Không có trước khi viết báo cáo |
| Push | Không thực hiện |

Hai commit mới của task này, cộng vào 35 commit local có trước baseline:

1. `86624c10fdaa0b67d968220a1871db7d15d1bbc3` — `fix(offline): preserve canonical compatibility for evidence size`.
2. `bd329a215614507adba4a902a7a3c5a28cafba6c` — `feat(offline): resume signed evidence through admission uploads`.

Toàn bộ 37 commit ahead, mới → cũ (short SHA đủ tra cứu tại repo):

```text
bd329a2 86624c1 f3b14f3 00d329e 9bec1d8 6989ffb fe7a7e8
f04be3e e6b6c77 32b89f3 5209b28 89694bd cff3114 5421895
5bf0c9d 07ec866 48db447 7b14170 a690a0b 8045027 138fa84
e8d3e58 2871fc5 2f53bbb 6991ed0 745e0c9 e1e9652 37e7156
1050854 dfa18eb 311fd50 275bf52 00f2df0 f86afa6 dfa7667
d943806 a0f6e08
```

Untracked tại handoff, giữ nguyên; không mặc định mọi file dưới đây do phiên này tạo:

```text
.cache/
docs/worklogs/OFFLINE-HANDOFF-FULL-20261125.md
full-regression-07c.log
full-regression-final.log
full-regression-g02b-final.log
full-regression-image-evidence-final.log
full-regression-image-evidence.log
full-regression.log
hs_err_pid44272.log
hs_err_pid8324.log
modules/roadguard-offline-crypto/android/.cxx/
modules/roadguard-offline-crypto/android/build/
mydatabase.db
op-fe08-full.log
op-fe08-targeted.log
replay_pid8324.log
targeted-recovery-final.log
```

Báo cáo `docs/worklogs/GROUP1-OFFLINE-HANDOFF-20261125.md` được thêm untracked bởi yêu cầu handoff; không stage/commit.

### BE

| Mục | Giá trị |
|---|---|
| Branch | `develop` |
| Local HEAD | `b8f718dd372b9aa8b2923045fdcd82dd0e5e0583` |
| Official pinned SHA / cached origin/develop | `8d7595afa5caed33f4c71834d3d8c6d796568c7b` |
| Behind / ahead | `0 / 13` |
| Tracked WIP/index | Không có |
| Commit mới local của phiên | `b8f718d` — merge origin/develop, bảo toàn local history |

Không sửa nghiệp vụ C#; không chỉnh FE_Web trong task. Không push repo nào.

Các official commit được hợp nhất từ baseline local:

| SHA | Nội dung |
|---|---|
| `8d7595a` | Complete scoped repair exports and offline capture admissions |
| `fbde7c4` | Verify export scope after obligation transfer |
| `b24e998` | Align export reads with current membership role |
| `1a2520f` | Complete Web B matching and safety resolution |
| `71d8ae8` | Complete scoped Web matching and repair history read contracts |
| `b891e88` | Isolate Survey notification acceptance from shared dispatch work |
| `4284daf` | Expose handover document discovery and verify post-acceptance contracts |

13 commit local ahead cached origin/develop:

```text
b8f718d fb27616 a6303ca fe08de0 5d20a09 108855d 82dedf4
e7c248c f77ee7b 8b27ca0 d7a0a19 103cb0b de14374
```

BE untracked có sẵn, không xóa/chạy lại:

```text
deploy/fe-handoff/OPERATOR-SANDBOX-SEED-ACCEPTANCE.md
deploy/fe-handoff/operator_sandbox_seed.py
deploy/fe-handoff/test_operator_sandbox_seed.py
```

## 2. Backend/Docker, migration và bảo toàn dữ liệu

### Deployment

| Mục | Giá trị / trạng thái |
|---|---|
| Project | `roadguard-crew-sandbox` |
| API image | `roadguard-crew-sandbox-api:develop-8d7595a` |
| Image ID | `sha256:6f1e72603d48dc615822e7e910e75100d58e6baa21b38065f828a9207ef065a6` |
| Official / local source | `8d7595a` / `b8f718d` |
| API ports | `127.0.0.1:18181→8080`, `127.0.0.1:18543→8443` |
| Health đã thực thi | HTTP 200 lúc deploy; Docker metadata lúc handoff: healthy |
| Swagger | HTTP 200, có offline upload và schema `OfflineAdmissionReadback` |
| Rollback image giữ lại | `roadguard-crew-sandbox-api:develop-b891e88` |
| CI đúng SHA | `NOT_VERIFIED`: GitHub API 504, lần credentials trước 401; không báo CI PASS |

Container hiện vẫn chạy: API healthy, SQL healthy (`roadguard-crew-sandbox-sql`), Mailpit healthy (image ID rút gọn `23fe39e81bde`), MinIO Up (`roadguard-crew-sandbox-minio`, không có kết luận Docker healthcheck). MinIO port `127.0.0.1:19101→9000`; Mailpit `127.0.0.1:18126→8025`.

### Hai migration

1. `20261125053521_ReportMatchingLocationConfirmation`.
2. `20261125072411_TemporarySafetyResolution`.

Owner đã cho phép hai migration chính thức. **Cách chạy thực tế:** áp dụng SQL do EF sinh trong `group1-upgrade.sql` bằng `sqlcmd`, một transaction với `XACT_ABORT`; không phải bằng chứng đã chạy CLI `dotnet ef database update`. Script xác nhận đúng hai migration mới và tổng 15 bản ghi `__EFMigrationsHistory`. Không seed/reset. Reviewer cần lưu ý cách thực thi thực tế này khi đối chiếu yêu cầu “bằng EF”.

### Bảo toàn dữ liệu và volumes

- Fingerprint các cột đã tồn tại của **197 bảng nghiệp vụ** trước/sau migration trùng nhau, trong khoảng API dừng để deploy.
- Digest nội dung MinIO trước/sau trùng nhau.
- Identity và StartedAt của SQL/MinIO/Mailpit không đổi trong deploy; mounts/env/ports được so sánh, bảo toàn.
- Không `down -v`, prune, reset, seed lại hoặc tạo stack mới.
- Các assertion và kết quả nằm trong [deployment result](D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/group1-deployment-result.json), [deployment script](D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/group1-deploy.py), [rows before](D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/group1-rows-before.txt), [MinIO before](D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/group1-minio-before.txt), [migration log](D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/group1-migration-applied.log).
- Giới hạn: không có file snapshot after riêng; script so sánh trực tiếp và ghi result sau khi assertion đạt. Chứng minh này chỉ cho khoảng deploy, **không có nghĩa DB không thay đổi bởi QA sau đó**. FIELD fixture mới và REPAIR accept/start đã mutation hợp lệ sau deploy.

Volumes kiểm tra từ metadata handoff:

| Volume | Container / mount |
|---|---|
| `roadguard-crew-sandbox_state` | API, SQL, MinIO `/handoff`, read-only |
| `roadguard-crew-sandbox_keys` | API `/keys`, read-write |
| `roadguard-crew-sandbox_tls` | API `/tls`, read-only |
| `roadguard-crew-sandbox_sql-data` | SQL `/var/opt/mssql`, read-write |
| `roadguard-crew-sandbox_objects` | MinIO `/data`, read-write |
| `roadguard-crew-sandbox_mail` | Mailpit `/data`, read-write |

Không chạy lại `group1-deploy.py`: script giả định migration baseline trước nâng cấp; đây là evidence, không phải lệnh resume an toàn tự động.

Contract đã đối chiếu tại pinned SHA: [OFFLINE-ADMISSION-UPLOAD-RESUME.md](D:/Do_AN_Drone/RoadGuardSystem-develop/deploy/fe-handoff/OFFLINE-ADMISSION-UPLOAD-RESUME.md). Swagger/CI evidence: [group1-contract-ci.json](D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/group1-contract-ci.json).

## 3. Chức năng đã triển khai trong source

Các mô tả dưới đây là implementation và logic evidence; không tự cấp nhãn Android acceptance.

### Canonical evidence size — `86624c1`

- `sizeBytes` nullable theo DTO .NET chính thức. Null/omitted giữ canonical bytes/hash cũ; có size thì đưa vào canonical đúng oracle.
- Source: [crewOfflineProtocol.ts](D:/Do_AN_Drone/FE_AppMobile/src/api/crewOfflineProtocol.ts), [reference DTO](D:/Do_AN_Drone/FE_AppMobile/tests/c10-reference/Dtos.cs), [provenance](D:/Do_AN_Drone/FE_AppMobile/tests/c10-reference/provenance.json), [oracle test](D:/Do_AN_Drone/FE_AppMobile/tests/c10a.test.cjs).

### Admission / upload / resume / exact replay — `bd329a2`

- [crewOfflineAdmission.ts](D:/Do_AN_Drone/FE_AppMobile/src/api/crewOfflineAdmission.ts): resume đọc origin bằng authentication hiện hành; cached admission không cấp authority.
- Kiểm actor/registration, origin/capture/admission lineage, client sourceBatch/serverBatch, hash/size/MIME/purpose/cardinality.
- Persist body và Idempotency-Key upload create trước POST; transport mapping `{batchIntentId, originId, admissionId, createIntentId}` lưu riêng.
- Mất create response: phục hồi cùng upload/file bằng authenticated mapping + session GET hoặc exact replay cùng body/key.
- Dùng uploader multipart, encrypted draft/media vault đang có; không tạo journal/uploader thứ hai.
- Không chèn admissionId/fileId vào signed core, không ký lại; giữ `fileId:null`, signature/payload gốc.
- Chờ verification/replay/receipt; item pending không bị ACK/xóa theo batch chung. HTTP 202 không tự thành VERIFIED.
- Source liên quan: [crewOfflineWorkflow.ts](D:/Do_AN_Drone/FE_AppMobile/src/api/crewOfflineWorkflow.ts), [crewSignedSync.ts](D:/Do_AN_Drone/FE_AppMobile/src/offline/crewSignedSync.ts).
- Trạng thái: `API_CONNECTED`, `LOGIC_TESTED`; **real Android admission → multipart → VERIFIED → original batch replay → per-origin ACK chưa chạy**.

### FIELD offline

- `FieldDraft.offlineStart` lưu thao tác accept/start local thật cùng source authority.
- Accept → start → submission được ký trong cùng batch để dùng dependency protocol trong một đợt mất mạng.
- Cho ký ảnh local đã seal, chưa upload; giữ guard online. Camera/editor truyền nguồn đúng lineage.
- Signed media được khóa với journal/draft atomic, ngăn xóa/thay/cancel hoặc ký chồng trong race.
- Source: [crewFieldDraft.ts](D:/Do_AN_Drone/FE_AppMobile/src/api/crewFieldDraft.ts), [crewOfflineField.ts](D:/Do_AN_Drone/FE_AppMobile/src/api/crewOfflineField.ts), [field-review.tsx](D:/Do_AN_Drone/FE_AppMobile/app/(crew)/field-review.tsx), [viewfinder.tsx](D:/Do_AN_Drone/FE_AppMobile/app/(crew)/viewfinder.tsx).
- Warm offline E2E trên APK cuối: `NOT_RUN`.

### REPAIR assessment / execution start / execution finish

- Kế thừa `f3b14f3`; không làm lại nền tảng.
- Assessment nhận ảnh sealed local hoặc ảnh đã VERIFIED.
- Start kiểm durable assessment receipt trước đó và resolved file lineage đúng draft.
- Giữ snapshot/version, assignment/item/binding, firstStart gốc, approved NORMAL plan, previous receipt và refresh giữa các operation có giới hạn.
- Finish mang start reference; không coi gửi hồ sơ là PM nghiệm thu/đóng lỗi.
- NORMAL/FastTrack guard giữ nguyên; không dùng NORMAL context thay FastTrack bootstrap, không mở capability thiếu authority.
- Source: [crewOfflineRepair.ts](D:/Do_AN_Drone/FE_AppMobile/src/api/crewOfflineRepair.ts), [crewRepairWorkflow.ts](D:/Do_AN_Drone/FE_AppMobile/src/api/crewRepairWorkflow.ts).
- Cả ba signed operation trên Android: `NOT_RUN`. HTTP accept/start nhiệm vụ ở mục 4 chỉ là chuẩn bị fixture.

### Editor / journal / recovery

- Tái sử dụng editor/camera/GPS/đo đạc/draft, encrypted vault và durable source hiện có.
- [crewOfflineJournal.ts](D:/Do_AN_Drone/FE_AppMobile/src/api/crewOfflineJournal.ts) giữ journal immutable và khóa race signed/online; recovery không thay actor/body/key hoặc tự xóa pending.
- Logic mất response, reopen upload và resume cùng upload được test trong harness. Chưa chứng minh process-kill/restart giữa từng network boundary trên APK hiện tại.
- Cold boot: `src/store/auth.ts` khởi động chưa có token và cần refresh thật. `app/_layout.tsx` cho xem local saved drafts khi restore thất bại, không mở toàn bộ role routes.
- Cold signed creation `BLOCKED_POLICY`: chưa có local unlock/TTL/revocation/session-binding policy được owner duyệt. Production fail closed; không fake token/session.

### UI/UX và logic nút bấm

- [LocalSavedDrafts.tsx](D:/Do_AN_Drone/FE_AppMobile/src/components/LocalSavedDrafts.tsx): bỏ raw saved draft UUID.
- [CrewOfflinePanel.tsx](D:/Do_AN_Drone/FE_AppMobile/src/components/crew/CrewOfflinePanel.tsx): loại transport upload intents khỏi task queue/KPI; phân biệt upload, verification, chờ receipt.
- [CrewOfflineFieldTask.tsx](D:/Do_AN_Drone/FE_AppMobile/src/components/crew/CrewOfflineFieldTask.tsx): start local ghi đúng “đã lưu trên thiết bị/chưa gửi”.
- Signed editor ẩn nút ordinary upload trước ký, để đi admission flow; điều kiện media/journal bảo vệ thao tác thay/xóa.
- Giữ shared components/tokens, không redesign lớn.
- **Chưa nghiệm thu native** các CTA/state, back/route, scroll/safe area/font scale, double tap, retry/conflict/rejected/stale snapshot. Không báo UI/UX PASS từ test Node.

## 4. Kết quả thực thi và giới hạn

### TypeScript / targeted / full regression

Chỉ tổng hợp log đã có; không chạy lại để viết handoff. Lệnh full đã dùng: `node --test tests/*.test.cjs`; typecheck: `npm run typecheck` (`tsc --noEmit`); oracle: `node --test tests/c10a.test.cjs`.

| Phạm vi | Kết quả | Evidence trong thư mục phiên / giới hạn |
|---|---|---|
| TypeScript cuối | PASS | `group1-final-typecheck.log` |
| Oracle canonical | PASS 24/24 | `tests/c10a.test.cjs`, checkpoint canonical; `PROTOCOL_INTEROP_TESTED` |
| Canonical full | PASS 2222/2222 | `group1-canonical-regression.log`; trước admission cuối |
| Earlier full | FAIL 2214/2215 | `group1-full.log`; assertion UI text “Yêu cầu xem xét lại” |
| Earlier full sau chỉnh | PASS 2215/2215 | `group1-regression-check.log`; không đại diện source cuối |
| Targeted tổng | PASS 136/136 | `group1-targeted.log` |
| Chain targeted | PASS 72/72 | `group1-chain-targeted.log` |
| Admission targeted sớm | FAIL 87/88 | `group1-admission-targeted.log`; expected POST count 2, actual 1 ở recovery mapping |
| Recovery targeted sớm | FAIL 49/50 | `group1-recovery-targeted.log`; test DB stub thiếu `withExclusiveTransactionAsync` |
| Admission full trung gian | FAIL 2181 pass, 4 fail, 46 cancelled / 2231 | `group1-admission-regression.log`; giữ nguyên lịch sử, không tính xanh |
| Media targeted cuối | PASS 31/31 | `group1-media-targeted.log` |
| Uploader targeted cuối | PASS 48/48 | `group1-uploader-targeted.log`; dùng shipped uploader trong harness, interrupt/reopen/resume cùng upload |
| Source full trước JSX cuối | Đã báo 2233/2233 trong phiên; log không còn độc lập | `group1-source-final-regression.log` bị ghi đè bởi lượt concurrent thất bại; không dùng như durable final PASS |
| Concurrent full/build | FAIL môi trường | `group1-source-final-regression.log` và build log; Node crash/LLVM OOM khi thiếu RAM/pagefile |
| Serial full cuối | FAIL 2232/2233, không cancelled | `group1-source-final-regression-serial.log`; sole failure expectation ordinary upload trong signed editor |
| Complete test file sau sửa expectation | PASS 18/18 | `group1-signed-editor-gate.log`; behavior mới dùng admission, không ordinary pre-sign upload |
| Diff / privacy / UD-06 / icon scan trước commit | PASS trong scope đã kiểm | Evidence thực thi trước commit; không rerun sau STOP |

**Kết luận regression hiện tại:** có evidence ghép 2215 case còn lại đạt trong full serial + file 18/18 sau sửa. **Không có một lần full invocation toàn xanh sau sửa cuối.** Các failure sớm không được xóa; targeted/full sau đó chỉ chứng minh scope và source tương ứng.

### APK cuối và Android thực

| Mục | Giá trị |
|---|---|
| APK | `D:/Do_AN_Drone/FE_AppMobile/android/app/build/outputs/apk/release/app-release.apk` |
| Source SHA | `bd329a215614507adba4a902a7a3c5a28cafba6c`, `main`, tracked diff rỗng khi build |
| APK SHA-256 | `40fb73e0279e6e0eb9dcdadef9751fd4f0deb303c0505ef727e5793c385f3d07` |
| APK bytes | 77,628,831 |
| Embedded bundle SHA-256 | `33bd7c401266d976ce12818914984dd504bb015c632b1c2483d01b9010fbb800` |
| Bundle bytes | 5,707,376; asset trong ZIP trùng bundle generated |
| API host | `http://10.0.2.2:18181/api/v1` |
| Thiết bị | `emulator-5554`, mobile tool `Pixel_6_Pro`, Android 14, x86_64, 1440×3120 |
| Build loại | Embedded release JS, debuggable QA emulator; production native acceptance flag false |

Provenance: [group1-source-build-provenance.json](D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/group1-source-build-provenance.json).

Thao tác **đã chạy thật** trước STOP:

1. Device shell HTTP: API `10.0.2.2:18181/health` 200 và MinIO `192.168.1.211:19101/minio/health/live` 200 — [preflight](D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/group1-android-preflight.json). Đây là device connectivity, chưa là app upload.
2. `adb install -r` thành công, không uninstall/pm clear. SHA đọc từ installed `base.apk` trùng APK cuối. Có ADB disconnect tạm thời rồi phục hồi; không reset emulator.
3. Đăng nhập Crew QA trên APK cuối thành công, home hiện 46 việc chưa hoàn thành / 4 hoàn thành. Quan sát native tool trong phiên; không phải fixture HTTP giả lập UI.
4. Trước đó login FAIL trên APK nhúng host `127.0.0.1`; sửa bằng environment build host `10.0.2.2`, build/cài lại và login PASS. Không kết luận đây là BE gap.
5. Thao tác cuối gửi deep link tới task FIELD `cd648179-b25a-42a9-94d7-bf9184250d6a`; Android trả intent delivery Status ok. **Chưa xem màn đích trước STOP, không chứng minh detail mount/snapshot download.**

Chưa chạy trên APK cuối: tắt mạng thật, editor offline, capture/sign FIELD, admission upload/replay, ba signed REPAIR, VERIFIED file readback, durable per-origin business receipt, kill/reopen/resume, mixed batch/duplicate tap/session switch/fault matrix. Tất cả `NOT_RUN` cho Android acceptance.

Không có screenshot final home được lưu thành file; ảnh native tool chỉ nằm trong lịch sử hội thoại. [group1-before.png](D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/group1-before.png) là ảnh tham chiếu **trước APK source cuối**, không dùng làm ảnh acceptance mới. Không chụp mới sau STOP.

### HTTP fixture / receipt / BE readback

Project QA `72f84201-c001-4000-8000-000000000001`; Crew QA `72f84201-a001-4000-8000-000000000008`. Không đưa credentials/token vào báo cáo.

**FIELD fixture riêng:** tạo qua API thật, HTTP 201; task `cd648179-b25a-42a9-94d7-bf9184250d6a`, NewAssigned, MEASURE_ONLY, PreMeasurement; assignment `536fef60-3947-46bd-b922-2ecd99b0dd46`, version lần read `AAAAAAAFQgo=`. Chưa accept/start/sign trên Android. Evidence: [fixture journal](D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/group1-field-fixture-journal.json), [Crew readback](D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/group1-crew-fixture-readback.json).

**REPAIR fixture chuẩn bị qua HTTP thật:**

| Identity | Giá trị |
|---|---|
| Task | `a8ed2e80-0f94-4699-b5ed-f2684e45fe6f` |
| Package | `e45bb3c7-91c0-4697-a009-4050f81408c1` |
| Item | `ce855674-c849-40c3-b854-5cb22e32779e` |
| Binding | `efc4f0c3-005b-41f4-a9c5-991bd7df505e` |
| Assignment | `6b30d94f-636d-4e7d-a72e-d7575351afc2` |
| Readback task state/version | InProgress / `AAAAAAAFRlg=` |
| Item state/version | Assigned / `AAAAAAACfoI=` |
| Server firstStart | `a58ed9aa-4b77-4481-9ab9-f8df51af531c` |
| Client firstStart origin | `d02f1022-4b82-4393-a591-fd8b74cfcdd3` |
| firstStart contentHash | `c09bf7abb62b4a55e6a74cc16b0fc9b1209567fcdfbd6ded2651dbe02f0009b0` |

Đã POST task accept 201, POST task start 201, GET task 200 qua đúng actor và durable QA journal. **Đây là `HTTP_VERIFIED` chuẩn bị fixture; không phải `REPAIR_EXECUTION_START`, không phải signed Android acceptance.** Chưa mutation assessment/execution start/execution finish. Không gọi lại create/accept/start mù khi tiếp tục; đọc journal/readback và authority mới trước.

Evidence: [repair prepare journal](D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/group1-repair-prepare-journal.json), [prepared readback](D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/group1-repair-prepared-readback.json), [script tham chiếu](D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/group1-repair-prepare.py). Không chạy lại script để làm báo cáo.

Fixture thay thế đã discovery: task `4755fa5d-72d6-488e-8896-2c40e4ca1c59`, package `9f6684da-edf8-40a4-982d-65a9a285d7aa`, item `57145baa-69c9-4f40-9371-397110a183bb`; xem [discovery](D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/group1-repair-discovery.json). Không tự cho rằng version cũ còn current.

## 5. Phần chưa hoàn thành và hướng tiếp tục sau review

Danh sách này là bàn giao, **không tự chạy tiếp**.

| Phần còn thiếu | Trạng thái / nguyên nhân chính xác | Hướng tiếp tục khi owner cho phép |
|---|---|---|
| Warm FIELD Android E2E | NOT_RUN; dừng ngay sau login/deep link theo STOP | Mở fixture, tải authority/snapshot, chứng minh API unreachable khi offline, accept/start/capture/editor/sign, reconnect admission/upload/VERIFIED/exact replay, đọc receipt và business readback |
| Admission network fault matrix | NOT_RUN Android; mới logic harness | Mất sync response, mất create response, interrupt multipart, restart, VERIFIED chưa ACK, mất commit response, mixed pending/ACK; đối chiếu body/key/upload/file/origin không đổi |
| REPAIR_ASSESSMENT | NOT_RUN Android; fixture đã chuẩn bị, chưa assessment | Dùng snapshot/item/version đúng quyền, BEFORE local/VERIFIED và receipt/readback |
| REPAIR_EXECUTION_START | NOT_RUN Android; cần receipt/approved plan/firstStart hợp lệ theo workflow | Xác nhận guard thực sau assessment; không dùng task ETag thay item rowversion |
| REPAIR_EXECUTION_FINISH | NOT_RUN Android; phụ thuộc start receipt, AFTER | Tiếp tục workflow hợp lệ, kiểm durable receipt và readback; không tự báo PM accepted |
| UI/button/route/scroll/back/double tap | NOT_RUN trên các màn thay đổi của APK cuối | Audit native từng state/handler và lưu ảnh có đường dẫn thật |
| Cold signed creation | BLOCKED_POLICY; chưa owner-approved local unlock, TTL, revocation/session binding | Owner quyết định local authentication + bounded authority validity + reconnect revocation/ownership rules; network dispatch vẫn cần auth hiện hành. Đây là đề xuất, chưa duyệt/implement |
| Restart/session/env switch/persistence | NOT_RUN acceptance tại checkpoint cuối | Kiểm giữ journal/media/upload, reauth đúng actor/environment và không tự dispatch khác identity |
| Single final green regression | Chưa có sau sửa test cuối | Chỉ chạy sau khi owner cho phép tiếp tục; không chạy song song native build |
| Full CI exact BE SHA | NOT_VERIFIED do 504/prior 401 | Reviewer kiểm CI bằng quyền hợp lệ khi có điều kiện |
| Production native security acceptance | Chưa chứng minh; QA emulator software không là TEE/hardware proof | Giữ production gate false, cần proof native phù hợp theo authority hiện hành |

Không tái sử dụng blocker cũ “BE chưa có AdmissionId”: contract admission đã có và đã tích hợp. Chưa có bằng chứng để gọi các acceptance chưa chạy là `BE_CONTRACT_GAP` hoặc `BE_FIXTURE_BLOCKED`. FastTrack chỉ được bật với bootstrap/eligibility/policy thật; không ép fixture NORMAL thành FastTrack.

## 6. Build thất bại, cấu hình QA thành công và lệnh dùng lại

### Lịch sử build

Log ở `D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/`.

| Lượt / log | Kết quả / nguyên nhân |
|---|---|
| `group1-android-build.log` | FAIL: build chạy cùng regression, LLVM/clang OOM, Windows paging file too small; Node/Metro cũng bị áp lực RAM |
| `group1-android-build-serial.log` | FAIL: hạn chế worker nhưng đường dẫn C++ Reanimated quá dài, ninja mkdir lỗi |
| Hook QA trung gian | Có lỗi thời điểm lấy extension `react` trước plugin; sửa hook `plugins.withId('com.facebook.react')`. Không có log độc lập đầy đủ để gán duration riêng |
| `group1-android-build-path180.log` | FAIL ~5m13: object limit 180 quá thấp cho hash+basename; CMake cảnh báo/fallback, ninja mkdir path dài |
| `group1-android-build-path240.log` | FAIL ~8m31: library 240 build được, app vẫn 1024; gesturehandler/codegen path >260 |
| `group1-android-build-app240.log` | FAIL ~1m: app 240 thấp hơn minimal hashed object path; ninja Stat >260 |
| App 2600 gõ nhầm | Hủy sớm trước compilation, sửa QA script thành 260; không tính thành công |
| `group1-android-build-app260.log` | SUCCESS 19m15; 598 tasks, 45 executed/553 up-to-date; object path lỗi giảm từ 352 xuống 245 ký tự |
| APK success đầu | Cài được nhưng login FAIL vì bundle host 127.0.0.1 từ `.env.local`; đây là cấu hình QA sai host |
| `group1-android-bundle-host.log` | SUCCESS 4m30: override host 10.0.2.2, regenerate embedded bundle |
| `group1-android-package-host.log` | SUCCESS 1m44: package cuối, 598 tasks, 33 executed/565 up-to-date; APK hash mục 4 |

APK wrong-host bị supersede SHA `47de7c8d51f1e3107d2a7c6a7c258b57bc530c0895a1d5ade2b073779826cd51`; output đã được ghi đè bằng APK đúng host, không giữ thêm bản copy.

### Cấu hình QA cuối

- [crew-qa-debuggable.gradle](D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/crew-qa-debuggable.gradle): release debuggable chỉ QA; Metro `--max-workers 1` sau plugin React; library `CMAKE_OBJECT_PATH_MAX=240`; app `=260`; compile/link pools 1.
- [QA manifest](D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/qa-network/AndroidManifest.xml), [network policy](D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/qa-network/res/xml/qa_sandbox_network.xml): cleartext chỉ `10.0.2.2` và `192.168.1.211`, base cleartext false.
- x86_64 emulator; Gradle max-workers 1/no-parallel; `CMAKE_BUILD_PARALLEL_LEVEL=1`.
- Không thêm package, không đổi tracked native/app config hoặc hạ production gate.
- Không build song song full suite trên host 16 GiB. Reuse cache, không clean.
- Metro 8081 trong repo đã dừng để giảm khoảng 1 GB RAM; embedded release không cần Metro. Sau package đã `gradlew --stop`, dừng 1 daemon. Docker/emulator giữ chạy.

**Lệnh tham chiếu dùng lại khi được cho phép tiếp tục, không thực thi trong handoff:**

```powershell
Set-Location 'D:\Do_AN_Drone\FE_AppMobile\android'
$env:ANDROID_HOME='D:\Android\SDK'
$env:GRADLE_USER_HOME='D:\.gradle'
$env:JAVA_HOME='C:\Program Files\Java\jdk-24'
$env:EXPO_PUBLIC_API_HOST='10.0.2.2'
$env:EXPO_PUBLIC_API_PORT='18181'
$env:CMAKE_BUILD_PARALLEL_LEVEL='1'
.\gradlew.bat -I ..\.cache\offline-session-20261124\crew-qa-debuggable.gradle :app:assembleRelease -PreactNativeArchitectures=x86_64 --max-workers=1 --no-parallel
```

Nếu cần ép regenerate bundle do đổi host, lượt đã thành công dùng cùng env/init với task `:app:createBundleReleaseJsAndAssets --rerun-tasks --max-workers=1 --no-parallel`, rồi assemble ở trên. `--rerun-tasks` còn rerun Gradle plugin compilation; chỉ dùng khi cần. Kiểm disk/host/device trước native build tương lai.

ADB đã dùng `D:/Android/SDK/platform-tools/adb.exe`. Reverse 18181 và 8081 từ phiên trước còn tồn tại; APK cuối dùng `10.0.2.2`, không cần reverse để truy cập API. Không uninstall/clear app để resume.

## 7. Disk, APK, artifact và cache

Metadata dung lượng đọc khi viết handoff (có thể dao động do tiến trình nền):

| Ổ | Free bytes | Xấp xỉ GiB |
|---|---:|---:|
| C | 4,552,126,464 | 4.24 |
| D | 8,216,920,064 | 7.65 |

Lần đọc trước đó: C 3,840,737,280 bytes, D 8,216,985,600 bytes. Không xóa gì thêm sau STOP.

### Sáu APK đã xóa theo authorization trước STOP

Tất cả dưới `D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/`:

| File | Bytes |
|---|---:|
| `app-before-storage-probe.apk` | 66,854,120 |
| `app-media-vault-normal.apk` | 66,856,336 |
| `crew-vault.apk` | 66,873,352 |
| `operator-vault-68843a41.apk` | 66,864,448 |
| `reporter-vault.apk` | 66,868,756 |
| `storage-resume-probe.apk` | 63,065,092 |
| **Tổng** | **397,382,104 (~379 MiB)** |

Record: [group1-authorized-apk-cleanup.json](D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/group1-authorized-apk-cleanup.json). Không xóa source BE/FE, DB, journal, media hoặc pending uploads.

### Giữ lại

- APK mới nhất: [app-release.apk](D:/Do_AN_Drone/FE_AppMobile/android/app/build/outputs/apk/release/app-release.apk), 77,628,831 bytes, hash mục 4.
- Rollback đã xác minh trước đó: [storage-resume-normal.apk](D:/Do_AN_Drone/FE_AppMobile/.cache/offline-session-20261124/storage-resume-normal.apk), 66,873,956 bytes; không coi là source APK mới nhất.
- Backend rollback image `develop-b891e88` và toàn bộ volumes mục 2.
- `.cache/offline-session-20261124/group1-*`: deployment/migration/canonical/regression/upload/fixture/build/provenance logs và scripts tham chiếu.
- QA Gradle init/network files, latest generated bundle/resources/source map và Gradle/native outputs để reuse; không commit các artifact này.
- Các untracked khác ở mục 1 chưa được phân loại ownership; giữ nguyên, kể cả `mydatabase.db` và crash logs.

### Cache phát sinh / superseded diagnostics

Native CMake outputs/cache có các lượt retry: Reanimated `453c1oi6`, `454o2w1r` (180 thất bại), `716z1w53` (240); Worklets `sb73506e` (180), `433u6h5o` (240); app `2t453v14` (240 thất bại), `23342r69` (260 thành công). Có cache cũ khác từ trước; không quy hết cho phiên này. Module `modules/roadguard-offline-crypto/android/.cxx/` và `build/` vẫn giữ.

Các log fail/superseded (`group1-admission-regression.log`, `group1-source-final-regression.log`, các build retry logs) giữ để reviewer truy lỗi; không là PASS và chưa xóa. Không tạo clone/worktree/source backup; không thêm bản copy APK cho từng sửa nhỏ. Không đo recursive toàn repo chỉ để báo cáo dung lượng cache.

## 8. Chỉ dẫn cho người tiếp nhận và điểm dừng

- Báo cáo cũ [ROADGUARD-GROUP1-FINAL-20261125.md](D:/Do_AN_Drone/FE_AppMobile/docs/worklogs/ROADGUARD-GROUP1-FINAL-20261125.md) là checkpoint trung gian: các câu “source APK not installed”, “no repair business mutation yet”, “no deletion authorized” đã lỗi thời so với các bước sau trong báo cáo này. Không sửa lịch sử cũ để che thời điểm.
- Đọc source tại SHA và evidence tương ứng; không dùng một green log cũ để nghiệm thu source mới. Không gọi home/login PASS là Group1 Android E2E PASS.
- Không chạy lại deploy/fixture helper để “resume” mà không đọc journal và current state; không dùng helper SQL discovery để lấy mutation authority.
- Source và fixture đang có đủ để tiếp tục kiểm warm-session khi được owner cho phép; cold policy cần quyết định riêng, không cản toàn bộ nhóm.
- Không có independent review mới; owner/Senior Reviewer tiếp nhận. Không tự đánh dấu nhóm 1 DONE.

**Đã dừng hoàn toàn sau khi lưu báo cáo. Chờ owner và Senior Reviewer; không tự tiếp tục triển khai, test, build, push hoặc dọn dữ liệu.**
