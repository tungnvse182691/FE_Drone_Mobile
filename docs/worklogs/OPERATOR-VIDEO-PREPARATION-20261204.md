# Operator — chuẩn bị video và tốc độ tải lên

Ngày: 04/12/2026. Mode: `INVESTIGATE_FIX_AND_VERIFY` / implement và self-review trong phạm vi owner giao. Baseline FE `c71b7c69f66fa2b8604775fd0a1f0f5cbea1525e`, branch `main`; BE đối chiếu `3886427274263c0531af23291e01d7154faa08a8`. Source/test/worklog này thuộc checkpoint **OPERATOR-PREP-UX**. Chưa có checkpoint OPERATOR-PREP-PERF đủ bằng chứng.

`PERFORMANCE_FIXED=false`; `NATIVE_ACCEPTANCE_VERIFIED=false`.

## Kết luận và phạm vi triển khai

- Đã đo được bottleneck của video QA 49,1 MiB: bước MediaVault seal chiếm khoảng 83,2% thời gian chuẩn bị trong lượt trước. Đây là thời gian bao quanh lời gọi seal, chưa tách CPU AES-GCM, AndroidKeyStore, bridge, I/O, fsync hay publish bằng native profiler. Không suy nguyên nhân clip 799 MiB chỉ từ số đo này.
- Pipeline vẫn copy → kiểm size/publish → native SHA-256 → MediaVault seal → SQLite. Không bỏ đọc/hash độc lập hoặc đổi bytes, crypto, authority, retry, multipart, journal và contract BE.
- Shared observer chỉ báo các công đoạn thực, READY sau khi metadata đã durable; callback lỗi không được làm hỏng custody. Log development chỉ gồm timing/size/provider availability, không tên file, URI hoặc identity.
- Hai đường chọn video dùng chung card: màn upload và local recovery. Tên/dung lượng thực, thanh indeterminate khi provider chưa có byte progress; không phần trăm hoặc ETA giả. Giữ lựa chọn cũ sau cancel/error, chống chọn trùng và bỏ kết quả scope cũ. READY local khác VERIFIED phía server.
- Theo yêu cầu bổ sung của owner, thêm **Tốc độ tải TB**. Tính từ bytes của các part mới đã ACK và ghi journal, chia thời gian thực kể từ callback baseline; loại bytes resume khỏi tử số. Đây là throughput trung bình của luồng app, gồm thời gian đọc/giải mã/chờ giữa ACK; không phải tốc độ mạng tức thời. Timer nhỏ 1 giây nằm trong component riêng, dừng khi background/unmount; ẩn khi dừng tải, VERIFY hoặc hoàn thành.

## Source và đánh giá tối ưu

- `src/api/droneLocalFiles.ts:61`: `File.digest('SHA-256')` native hiện có; chỉ binary cũ không có method mới dùng bounded fallback. Lượt đo báo nativeDigest=true, vault=true.
- `src/api/droneLocalFiles.ts:220`: shared preserve; copy tại :253, publish :256, hash :259, seal :261, durable metadata :264, READY :265.
- `src/offline/mediaVaultAccess.ts:75`: seal xác minh size/checksum độc lập. Không tái sử dụng digest nội bộ để bỏ trust boundary này.
- `modules/roadguard-offline-crypto/android/src/main/java/roadguard/offline/LocalMediaVault.kt:113`: native vault call chain.
- `modules/roadguard-offline-crypto/android/src/main/java/roadguard/offline/LocalFileCrypto.java:20`: chunk 64 KiB; :95–101 tạo/init Cipher mỗi chunk; :109 sync. Đây là ứng viên cần profile, chưa chứng minh phần nào chiếm thời gian nhiều nhất.
- `src/api/droneLocalFiles.ts:108`: upload đọc bounded range; native `LocalFileCrypto.java:30–62` seek/decrypt chunk cần thiết, không giải mã toàn video cho mỗi range.
- `src/api/droneDatasetWorkflow.ts:218,235`: callback baseline resume và callback sau part ETag + durable journal là nguồn đo tốc độ. Không thay đổi workflow này.
- BE `UploadPersistenceService.cs:694–721` tại SHA trên: giữ authority xác minh checksum/metadata. Không sửa BE.

Số lượt đọc đầy đủ: **3 trước / 3 sau** (copy, checksum độc lập, seal); ghi đầy đủ: **2 trước / 2 sau** (bản copy và ciphertext), chưa tính metadata/journal. Giảm được **0**. Không đưa whole-file base64/ArrayBuffer qua JS.

Tối ưu native tiềm năng: profile và thử giảm chi phí khởi tạo Cipher trong định dạng authenticated chunk hiện hành, hoặc thiết kế native streaming được duyệt mà vẫn giữ xác minh độc lập. Cần approval phạm vi native, interoperability/recovery tests và một binary mới để benchmark. Task hiện cấm build; không sửa native rồi tuyên bố Metro đã xác minh hiệu năng. Không có thay đổi wire/security architecture trong checkpoint này.

## Benchmark đã chạy

Pixel 6 Pro emulator, Android 14/API 34, Dev Client `com.hoanghai.roadguard`, versionName 1 / versionCode 1, binary đã cài 02/12, có native digest/vault; không build trong task. Source là baseline cộng instrumentation/UX của checkpoint này. File tái dùng `QA-operator-interruption-20261115.mp4`, **51.449.564 B (49,1 MiB)**. Tiny QA **7.915 B**.

| Công đoạn | Tiny trước (ms) | 49,1 MiB trước (ms) | 49,1 MiB sau UX (ms) |
|---|---:|---:|---:|
| CHECK đầu | 1,370 | 0,282 | 3,081 |
| Kiểm nhiệm vụ | 310,098 | 387,768 | 816,526 |
| Provenance | 288,178 | 49,099 | 659,476 |
| COPY + size | 751,583 | 2.868,291 | 2.831,770 |
| Publish + size | 31,323 | 26,700 | 281,730 |
| HASH | 22,250 | 115,818 | 241,744 |
| SEAL | 118,533 | 17.273,993 | 15.672,825 |
| SQLite PERSIST | 64,955 | 38,376 | 227,321 |
| Tổng | 1.588,290 | **20.760,327** | **20.734,473** |

Chênh tổng khoảng 0,12%, không phải A/B kiểm soát tải máy, không chứng minh cải thiện. Seal lượt trước khoảng 2,84 MiB/s. Lượt lấy screenshot loading sau đó tổng 22.477,298 ms, seal 16.767,028 ms: tiếp tục cho thấy biến thiên. Không dùng “17 phút” owner báo làm benchmark đã xác minh. Không đo được peak RAM hoặc frame-time/JS responsiveness định lượng. Màn vẫn có thể cuộn ở lượt chuẩn bị đã quan sát; không suy thành performance PASS.

### Lượt 799,1 MiB owner thực hiện

File owner chọn `DJI_0162.MP4`, **837.890.547 B**, đã được owner chủ động dùng để kiểm. Observer tới COPY khoảng 17:08:43; không tới PUBLISH/HASH/SEAL/READY. UI cuối hiện lỗi, chưa upload mạng. Giữ partial `files/drone-sources-v1/ac384c34-29ef-4e23-b0df-bf5ebc2f9e3c.partial` **604.971.008 B**, provenance và video gốc. Bản đầy đủ có trước task `2bb30e9a-3fa1-47be-8928-0cc65157fc6d.mp4` cũng giữ nguyên.

Android GMS báo ENOSPC lúc 17:09:01 cùng thời điểm; đã xác minh có tình trạng hết dung lượng tạm thời trên emulator. **Chưa bắt được raw exception COPY của RoadGuard**, nên nguyên nhân trực tiếp của lần lỗi còn `NOT_VERIFIED`. Picker mở lại Drive có lỗi tải nội dung; URI provider gốc không được lưu trong evidence, chưa xác minh cloud-provider là nguyên nhân. Không thử lại clip lớn để tránh thêm bản sao. App PSS 622.758 KiB / RSS 731.768 KiB sau lỗi, không phải peak.

## Kiểm chứng

Tái dùng các lệnh đã chạy trên source tương ứng, không chạy lại full regression:

- `node --max-old-space-size=768 node_modules/typescript/bin/tsc --noEmit`: exit 0 sau source tốc độ mới nhất.
- `node --max-old-space-size=384 --test --test-concurrency=1 tests/operator-upload-rate.test.cjs tests/operator-preparation-ui.test.cjs tests/package6-drone-recovery-ui.test.cjs`: **60 PASS, 0 FAIL**, 18,08 giây. Count có test được đăng ký từ helper package45, không cộng thành số test unique lớn hơn.
- Pipeline/local-file focused tests: ban đầu 21 PASS / 1 FAIL do assertion object khác VM realm; sửa assertion normalize JSON, chạy lại đúng ca observer/copy failure PASS. Không sửa production để né assertion.
- Bao phủ bằng focused tests: observer/READY durable, observer exception, copy failure/provenance, native error/fail closed và bounded range, cancel/double pick, scope/logout/unmount, retained selection, resume baseline, rate invalid/stale, timer cleanup, VERIFY/completion ẩn tốc độ. Đây là logic tests, không thay Android/force-stop evidence.
- `git diff --check`: exit 0. Self-review theo allowlist; không thêm package/native/app config, không sửa Reporter/Crew/Login.

### Android/HTTP thực

- Loading và READY chạy trực tiếp trên Pixel 411dp/fontScale 1,0; READY có ảnh 360dp/1,15 và 320dp/1,3. Đã khôi phục density 560/fontScale 1,0.
- Ảnh loading 360dp bị blank sau activity recreation, không được dùng làm PASS; đã loại khỏi evidence. **Loading 360dp/1,15 và cold/offline picker runtime chưa nghiệm thu đầy đủ**; logic shared component đã được focused test. Không tạo thêm một bản copy lớn chỉ để lấy ảnh.
- Không thao tác OPPO, không claim Android 9 physical PASS. Reduced motion đã test logic, chưa nghiệm thu animation/reduced-motion trên máy thật.
- Một lượt upload QA 49,1 MiB trên fixture sandbox `6473d02f-0be2-46b3-8ac3-444edc4c8a58`, synthetic operator-a, chọn server-eligible RG-DRONE-0001. Thời gian ghi hình nhập bằng UI cho fixture là 04/12/2026 17:32 local, không claim metadata camera thật.
- Upload session `e92d1e3f-8da7-4e43-95e8-d497aca9c8b8`. Runtime quan sát **32% / 171,0 KiB/s**; số này có evidence hierarchy trong phiên tool, chưa có screenshot numeric. Ảnh tốc độ lưu được là trạng thái chờ ACK 0%, không gắn nhãn là ảnh numeric.
- Network inspection: POST `/api/v1/survey-tasks/6473d02f-0be2-46b3-8ac3-444edc4c8a58/datasets` **201**; GET `/api/v1/datasets/fb4c5d2c-cf4c-468e-bd63-d70e2241f1ef` **200**, coverage **200**. Response body không còn trong debugger cache, không suy thêm nội dung chưa đọc.
- Mở lại màn upload: **Đã gửi dữ liệu** từ retained intent; bấm **Đọc lại kết quả nộp** thực và thấy “Máy chủ đã nhận bộ dữ liệu. Phạm vi phủ được đánh giá riêng.” Không còn dòng tốc độ/progress khi hoàn thành. Không đồng nhất với coverage đạt, processing xong hoặc PM accepted.
- Không thực hiện vòng force-stop/recovery mới trong task; không replay dữ liệu lịch sử. Chưa nghiệm thu mọi error/recovery path trên Android; focused tests không thay gate này.

## Evidence cần giữ

Thư mục local, không commit: `D:/Do_AN_Drone/FE_AppMobile/.cache/operator-prep-20261204/`.

- `before.png`: UI trước checkpoint.
- `loading-411.png`: COPY thật, card mới.
- `ready-411.png`, `ready-360.png`, `ready-320.png`: READY local và responsive.
- `error-799mib.png`: lỗi chuẩn bị file lớn thực.
- `upload-rate-411.png`: dòng tốc độ ở trạng thái chờ ACK.
- `submitted-411.png`: mở lại retained dataset đã nộp; hierarchy/readback sau đó xác nhận thêm thông báo kết quả.

Không thêm video, ZIP, APK hoặc bản source backup.

## Storage hygiene và dịch vụ

Host trước task: C **8,98 GiB**, D **38,85 GiB**, RAM khả dụng **1,02 GiB**. Sau kiểm: C **6,73 GiB**, D **38,84 GiB**, RAM khả dụng **805.859.328 B (~0,75 GiB)**. Đây là số đo thời điểm khác nhau, không gán toàn bộ dao động C cho artifact của task. Android cuối còn **835.204 KiB (~815,6 MiB)** trên /data, 86% đã dùng.

Theo owner cho phép dọn file cũ, đã xác minh và xóa đúng **7 bản giải mã QA trùng**, mỗi file 2.097.199 B, tổng **14.680.393 B (~14 MiB)**, trong `/data/user/0/com.hoanghai.roadguard/files/qa-native-probe-20261124/`. Nguồn test-only: `tests/native-probe/README.md:20` và NativeProbe; không có app/src caller hoặc instrumentation đang dùng. Giữ bản `file-source-chunked-v1`; SHA-256 các bản trùng `6baff1ced44c3526f1623b88f099408d9c34b954c4ee4e85d8598e5f6980886a`.

Basename đã xóa:

```text
file-opened-4311ce70-4278-4d9d-a692-68000e8409b3
file-opened-4742e28d-e87e-4518-8b9c-59a2edd918a4
file-opened-c9ce0ce0-cd4d-4f25-8e0c-355b9e42da1f
file-opened-db8a7ff4-4032-48dd-b40d-7d4a3ae9ced1
file-opened-df17905b-a533-48de-9c5e-4408ba25c308
file-opened-e509dfc7-842d-47d8-b475-362e9f9b1637
file-opened-f3ac7cde-928e-4e32-a71b-83c7a52b530f
```

`du` QA probe 30.980 → 16.588 KiB; available ngay sau dọn 929.080 → 943.432 KiB. Không xóa public Downloads, video gốc, vault, DB, journal, partial và lịch sử. Một lượt lấy loading evidence thêm copy QA 49,1 MiB + vault; giữ record để không phá custody/dataset. File task-owned không còn dùng `cdp.cjs`, `inspect.js`, ảnh blank `loading-360.png` được dọn bằng exact path trong thư mục evidence này. Không xóa cache/build cache hệ thống.

API/SQL/Mailpit Docker healthy, MinIO running; không rebuild hoặc dừng. Metro 8081 tiếp tục phục vụ Dev Client. Không chỉnh endpoint Ubuntu. Không mở thêm emulator, thao tác OPPO, tạo ổ R hoặc đổi pagefile.

## Git và phần còn mở

Checkpoint commit chỉ gồm 6 source, 6 tests liên quan và worklog này. Không stage `.cache`, media, secrets, build output hoặc Login WIP. Bốn tracked Login WIP kiểm SHA-256 giữ nguyên: `app/(auth)/index.tsx`, `tests/helpers/roadfe-screen.cjs`, `tests/login-ui01.test.cjs`, `tests/package45-auth.test.cjs`; các untracked ngoài phạm vi vẫn giữ.

Không tạo commit PERF hoặc tuyên bố task hiệu năng hoàn tất. Còn cần native profiling/benchmark được kiểm soát, xác minh nguyên nhân COPY clip lớn, loading compact runtime và recovery/native/OPPO acceptance đã nêu. UX/source có focused và representative Android/HTTP evidence; các gate thiếu được ghi riêng. Không push.
