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

## Checkpoint tạm dừng theo owner — 04/12, khoảng 18:10

- HEAD `a382e1c9c06e7a48bc6fb24f73d7f0d1c48b1aae`, main; phần sửa mới chưa stage/commit/push. Bốn tracked Login WIP không được chỉnh trong lượt này.
- Cleanup owner đã duyệt: xóa đúng 5 file cũ trong app-private `files/drone-sources-v1/`: `ac384c34-29ef-4e23-b0df-bf5ebc2f9e3c.partial`, `2bb30e9a-3fa1-47be-8928-0cc65157fc6d.mp4`, `211cdfac-2b11-48bd-bd7a-45c2eed4b669.mp4`, `8179d824-bf0f-432b-8e89-bf3fb13dcc65.mp4`, `e86dc3eb-4462-4a4a-ae61-8628e16f92d0.mp4`; tổng 1.597.210.247 B. Không xóa MediaVault/SQLite/journal hoặc nguồn public. Sau dọn available 1.941.932 KiB; lượt owner đang thử tiếp tục tiêu thụ dung lượng, lần đo sau còn 1.527.560 KiB.
- Lượt mới clip 837.890.547 B: CHECK 17:54:41, COPY 17:54:42; hơn 10 phút chưa thấy partial hoặc bước PUBLISH. `dumpsys activity providers` có kết nối RoadGuard → `com.google.android.apps.docs.storage`; owner xác nhận chọn từ Google Drive. Đây là bằng chứng chờ nguồn provider, chưa chứng minh lỗi nội bộ Drive hay raw exception của RoadGuard. Ảnh owner lúc dừng cho thấy ERROR chuẩn bị tệp; không khẳng định đã upload hoặc lỗi server. Không tiếp tục thử lại sau yêu cầu dừng.
- WIP mới: `droneLocalFiles.ts` quan sát dung lượng partial riêng mỗi 500 ms, không thay copy/hash/seal/journal; timer dọn khi kết thúc/lỗi/scope invalid. `VideoPreparationStatus.tsx` hiển thị bước thực, MiB và % riêng của COPY (giữ dưới 100% khi còn kiểm tra), không bịa % tổng/HASH/SEAL. Test trong `operator-preparation-ui.test.cjs` và `package6-drone-files.test.cjs`.
- Đã chạy RED → GREEN cho 5 ca mới; TypeScript exit 0. Focused command `node --max-old-space-size=384 --test --test-concurrency=1 tests/package6-drone-files.test.cjs tests/operator-preparation-ui.test.cjs tests/operator-local-files-ui.test.cjs`: **50 PASS, 0 FAIL**, khoảng 40,2 giây. `git diff --check` exit 0. Không chạy full regression/build.
- Fast Refresh đã tắt qua React Native Dev Menu (`hot_module_replacement=false`) trước sửa source để giữ nguyên lượt đọc Drive. Chưa reload/nạp source mới hoặc chụp Android sau sửa; **Android acceptance của WIP mới NOT_RUN**. Khi owner mở lại: xác minh môi trường/trạng thái dữ liệu, nạp source có kiểm soát và khôi phục Fast Refresh; kiểm lỗi cuối/tiến độ thực, không lặp benchmark toàn bộ.
- Host lượt này C 5,69 → 5,49 GiB, D khoảng 38,87 GiB (số đo trước khi owner yêu cầu dừng); không tạo artifact lớn. `PERFORMANCE_FIXED=false`, `NATIVE_ACCEPTANCE_VERIFIED=false`. Chờ owner tiếp tục, không tự chạy thêm.

## Tiếp tục theo owner — Drive, dung lượng và đơn vị KB/MB, 04/12

Baseline lượt tiếp tục: FE `a382e1c9c06e7a48bc6fb24f73d7f0d1c48b1aae`, `main`, fetch `origin/main` và ahead/behind **0/0**. Operator WIP của task được tiếp tục; giữ nguyên bốn tracked Login WIP cùng untracked ngoài phạm vi. Không stage/commit/push trong lượt này vì nghiệm thu clip Drive lớn còn thiếu điều kiện.

### Điều tra và sửa FE

- **VERIFIED từ source:** `expo-file-system` đang cài 58.0.13, `android/src/main/java/expo/modules/filesystem/unifiedfile/ContentProviderFile.kt:31–35,89–105`: `exists()` mở một input stream; `length()` query metadata nhưng có thể đọc hết stream nếu provider không trả kích thước. FE trước đó probe `source.size`/`source.exists` trước và sau copy. Đây là thao tác cloud dư có căn cứ; chưa chứng minh là nguyên nhân trực tiếp của lỗi Drive 800 MB trước đây. Không khẳng định mọi provider đi cùng adapter hoặc mọi probe luôn tải lại toàn video.
- `src/api/droneLocalFiles.ts:233–246`: dùng kích thước hợp lệ từ DocumentPicker cho `content://`, bỏ các probe FE dư trên nguồn cloud. Khi metadata thiếu, vẫn đọc size theo API hiện có. `:298–303` bắt buộc kiểm kích thước bản sao private thực trước publish, SHA-256 và seal; metadata picker không phải bằng chứng file hoàn chỉnh. Native `File.copy` vẫn có validation/mở provider nội bộ; không tuyên bố chỉ còn đúng một lần mở nguồn toàn pipeline.
- `src/api/droneLocalFiles.ts:23`: kiểm dung lượng trước mở nguồn có size metadata, sau đọc nhiệm vụ và trước seal. Dự trù cả bản sao, ciphertext theo định dạng chunk hiện hành và 64 MiB dự phòng. Thiếu chỗ trả lỗi có số dung lượng cần/còn trống, không tạo draft/copy; trường hợp dung lượng bị app khác chiếm sau copy vẫn giữ bản sao để recovery. Preflight không bảo đảm Drive sẽ không tạo thêm cache hoặc thiết bị không bị app khác dùng dung lượng sau đó.
- COPY theo dõi byte thực của partial riêng mỗi 500 ms; phần trăm chỉ thuộc sao lưu, cap 99 khi chưa kiểm xong. HASH/SEAL không có byte progress nên không dựng phần trăm tổng. Timer dọn trong `finally` và khi scope không còn hợp lệ. Diagnostic COPY development chỉ category STORAGE/ACCESS/IO, size/free/copyBytes/provider; không log URI, filename, token hoặc raw exception.
- `src/components/drone/fileDisplay.ts`: thống nhất decimal **KB/MB** (1.000/1.000.000 byte), dùng chung trong upload, local files, preparation và video đã nộp. `UploadTransferRate.tsx:19` hiển thị **KB/s/MB/s**, đổi cả phép chia; giữ nguyên phép đo throughput từ durable ACK. Không còn nhãn KiB/MiB trong UI Operator liên quan.
- Giữ nguyên native copy/hash/seal, bytes, security, task/session authority và upload journal. Số lượt đọc/ghi đầy đủ local vẫn **3/2**; không claim giảm số lượt này hoặc đã tối ưu native crypto.

### Android thực trên source mới

Pixel_6_Pro / `emulator-5554`, Android 14/API 34, 411dp/fontScale 1,0, Dev Client hiện có. Reload bằng cơ chế Dev Client; không build. Đã bật lại Fast Refresh bằng React Native Dev Menu và đọc lại preference `hot_module_replacement=true`.

1. **PASS — thiếu dung lượng với đúng clip owner trên Drive:** chọn `DJI_0162.MP4`, metadata **837.890.547 B**, từ Android Files → Drive/Starred. App hiển thị **837,9 MB**, cần **1743,2 MB**, hiện còn **783,5 MB**, kết thúc bằng lỗi cụ thể trước COPY; tệp đã lưu vẫn 0. Đây là low-storage acceptance, không phải successful preparation/upload của clip lớn. Không dùng độ trễ của tool/hierarchy làm benchmark.
2. **PASS — custody thành công qua DocumentPicker/content provider:** chọn fixture có sẵn `QA-operator-offline-20261125.mp4`, **7.915 B**, từ Downloads. App hiển thị **7,9 KB**, “Đã lưu trên thiết bị”, “Chưa tải lên máy chủ”, tệp đã lưu 1. Log nativeDigest=true/vault=true; tổng **982,509 ms** (COPY 112,962; HASH 85,954; SEAL 217,418; còn lại task/provenance/publish/persistence). Không dùng file nhỏ để kết luận tốc độ clip Drive lớn.
3. Lượt này chỉ kiểm preservation local trên nhiệm vụ của Operator B `5c34bd1f-a7e3-4eff-8fa6-ef1ea1de5958`, đã SUBMITTED; route mở được không cấp quyền submit mới. Không chọn máy bay, lưu dataset draft, POST dataset hoặc replay journal. Không sửa trạng thái nhiệm vụ để tạo fixture.

Evidence mới cần giữ, không commit:

- `.cache/operator-prep-20261204/drive-low-storage-mb.png`: đúng clip Drive, lỗi thiếu chỗ và đơn vị MB trên app.
- `.cache/operator-prep-20261204/ready-kb-provider.png`: custody file QA nhỏ thành công và đơn vị KB (507.875 B screenshot).

### Quality gates tái dùng và mới chạy

- Source UI/đơn vị/dung lượng: `node --max-old-space-size=384 --test --test-concurrency=1 tests/package6-drone-files.test.cjs tests/operator-upload-rate.test.cjs tests/operator-preparation-ui.test.cjs tests/operator-local-files-ui.test.cjs tests/package6-drone-recovery-ui.test.cjs`: **95 PASS / 0 FAIL**, khoảng 45,8 giây. Chạy trước chỉnh bỏ probe provider; không cộng với suite bên dưới thành số test unique. UI/rate không đổi sau lần này.
- Bỏ probe dư: thêm ba regression cases provider metadata với destination đúng/thiếu/thừa byte; RED **3 FAIL** trên code cũ → GREEN **3 PASS** sau sửa. Provider getters bị cấm trong case có size metadata; sai kích thước không được seal/READY. Chạy lại đúng file chịu ảnh hưởng: `node --max-old-space-size=384 --test --test-concurrency=1 tests/package6-drone-files.test.cjs`: **32 PASS / 0 FAIL**, 21,95 giây, source hiện hành.
- Source hiện hành: `node --max-old-space-size=640 node_modules/typescript/bin/tsc --noEmit`: **exit 0**. `git diff --check`: **exit 0** sau patch provider. Không chạy full regression/native build/Docker build hoặc Mailpit E2E.
- UI COPY có byte progress được logic-test; chưa có Android screenshot số phần trăm đang chạy với clip lớn. Numeric speed decimal được focused-test; lượt này không upload fixture mới nên chưa có ảnh numeric KB/s/MB/s mới. Không lấy evidence số KiB/s cũ làm nghiệm thu nhãn mới.

### Dung lượng, cleanup và phần phụ thuộc còn mở

- Host đầu resume: C **11,99 GiB**, D **38,87 GiB**, RAM **2,33 GiB**; cuối lượt C **11,39 GiB**, D **38,87 GiB**; RAM lần đo gần cuối **2,47 GiB**. Không gán dao động của host cho riêng task. Android trước/sau thử file nhỏ: `/data` available **765.612 → 765.592 KiB** (~784,0 MB decimal).
- **Không xóa thêm media/vault/pending trong lượt tiếp tục này.** Cleanup 5 file raw/partial tổng 1.597.210.247 B ở checkpoint trước vẫn là kết quả lịch sử, không báo thành cleanup mới. Tạo đúng một custody record/file QA nhỏ và ciphertext của nó; giữ để app readback, không tạo bản sao 800 MB hoặc chỉnh SQL để dọn.
- Chỗ lớn còn lại chủ yếu là app-private MediaVault (~998 MiB ở lần đo trước), không phải cache chắc chắn có thể bỏ. Chưa map đủ vault → hồ sơ pending/submitted của đúng actor để xóa. Đăng nhập sandbox Operator A đã trả 401; Operator B đăng nhập được nhưng 9 nhiệm vụ đều đã nộp. Đã hỏi owner đăng nhập lại đúng Operator đang dùng clip; chưa nhận phản hồi. Không đoán mật khẩu, reset tài khoản, export key, giải mã DB hoặc vượt guard để tiếp cận dữ liệu lịch sử.
- API Docker vẫn dùng BE `3886427274263c0531af23291e01d7154faa08a8`, Metro 8081/Dev Client hiện có; không đổi endpoint, Docker, APK hoặc OPPO. Chưa chứng minh raw exception của lần Drive thất bại cũ; bằng chứng ENOSPC và provider-wait được giữ tách biệt.
- **Chưa đủ điều kiện thử thành công clip Drive 837,9 MB:** cần thêm gần 960 MB trống cho preflight, còn có thể cần cache của Drive. Cần đúng actor để quyết định media cũ nào thực sự không còn dùng, cùng nhiệm vụ sandbox hợp lệ nếu kiểm server upload. Không retry clip lớn khi biết chắc thiếu chỗ; không claim upload/performance đã bình thường.

`PERFORMANCE_FIXED=false`; `NATIVE_ACCEPTANCE_VERIFIED=false`. Checkpoint UX/guard/probe/units đã có focused và representative Android evidence như trên; task hiệu năng clip lớn vẫn mở, chưa commit hoặc tự push.

### Xác minh sau phản hồi owner về tài khoản

- Mở trực tiếp Hồ sơ trên Pixel: tên hiển thị **Synthetic operator-b**. Không cần owner đăng nhập lại; yêu cầu đăng nhập lặp trước đó không giúp giải quyết dung lượng. Đọc Đồng bộ của phiên này: không có hồ sơ tải lên cần xử lý, lịch sử tải lên 4 mục; không có yêu cầu cần đối soát, lịch sử yêu cầu 2 mục. Chỉ đọc và mở lịch sử, không replay hoặc gửi dữ liệu.
- `/data` available **766.348 KiB (784,7 MB)**; C **11,38 GiB**, D **38,87 GiB**. Clip Drive vẫn cần khoảng **1.743,2 MB** trước COPY, thiếu khoảng **958,5 MB**. Không thử lại một lượt biết chắc sẽ bị preflight chặn.
- Inventory read-only: app cache khoảng 3,8 MB, `drone-sources-v1` khoảng 51,5 MB, `roadguard-media-v1` khoảng 1.046 MB. Phần lớn media nằm trong partition khác partition vừa tạo file QA nhỏ lúc 20:06; trạng thái hàng đợi trống của Operator B không chứng minh media của actor/environment khác không còn dùng. Chưa đủ căn cứ xóa các ciphertext này mà vẫn bảo toàn nháp/recovery; không xóa thêm vault, DB, journal hoặc nguồn public.
- Giữ nguyên source và kết quả TypeScript/focused tests đã đạt; không chạy lại test hoặc tạo screenshot trùng chỉ để xác nhận tên tài khoản. **Đăng nhập không còn là yêu cầu gửi owner; dung lượng và quyền bỏ dữ liệu media chưa đối soát là bước phụ thuộc còn mở.**

### Cleanup MediaVault theo phê duyệt bổ sung của owner — 04/12, 20:19

Owner cho phép xóa đúng 6 tệp MediaVault cũ đã nêu để giải phóng chỗ kiểm thử, chấp nhận mất khả năng đọc/khôi phục media của hồ sơ cũ liên quan. Đã xác minh absolute root và từng file bằng `readlink -f`, xóa từng file, không recursive; kiểm lại `ls -la` xác nhận partition chỉ còn `.` và `..`.

Root: `/data/user/0/com.hoanghai.roadguard/files/roadguard-media-v1/bf87f5e33bec0f700aaa6c3b620a6981bfc5de715bf51dfce3a4864b95ad591f/`.

| File đã xóa | Byte |
|---|---:|
| `1a5cd5f2-7f88-4d1e-96fa-633b09c0daed.rgc` | 51.471.600 |
| `6aee6e1f-48c5-4f4d-8a0c-61bb29970ff3.rgc` | 51.471.600 |
| `6fcd1983-23cf-4c12-9c51-48174973b950.rgc` | 838.248.583 |
| `99c2f635-a3fc-4cbc-a5d9-d8341476a8c6.rgc` | 51.471.600 |
| `9b8d4c64-3632-4f2f-8831-ac2be60b13c3.rgc` | 51.471.600 |
| `ba52ce04-763d-4e5e-b2d1-f09e4988c592.rgc` | 7.971 |

Tổng **1.044.142.954 B**. Android `/data` available **766.356 → 1.786.068 KiB** ngay sau dọn; lần đọc lại **1.786.036 KiB (~1.828,9 MB)**. Đã qua mức preflight khoảng 1.743,2 MB của clip Drive 837,9 MB, nhưng không bảo đảm cache bổ sung của Drive. Không sửa DB, journal, keys, partition khác hoặc video Drive gốc. Số đo host đầu cleanup C **11,65 GiB**, D **38,87 GiB**; lần đo tiếp C **11,60 GiB**, D **38,87 GiB**. Không tạo artifact lớn.

Inventory `.cache/operator-prep-20261204`: chỉ còn 10 ảnh evidence, tổng khoảng 5 MB; cần giữ trước/sau, responsive, lỗi Drive, READY và upload. Không có script/log/temp dư trong thư mục này. `cdp.cjs`, `inspect.js` và ảnh blank đã dọn ở checkpoint trước, không tính lại vào cleanup mới. Không xóa `.cache` toàn bộ, source/WIP, tài liệu hoặc artifact khác khi chưa xác định là file tạm của task.

Lượt cleanup không sửa source hoặc chạy lại tests/build. App vẫn ở phiên Operator B; đọc trực tiếp danh sách xác nhận 9 nhiệm vụ đã SUBMITTED. Chưa có kết quả chuẩn bị thành công clip Drive lớn sau cleanup; không suy PASS từ dung lượng đủ. Các kết quả typecheck/focused tests trước còn hiệu lực. `PERFORMANCE_FIXED=false`; `NATIVE_ACCEPTANCE_VERIFIED=false`; chưa commit/push checkpoint đang mở.

### Clip Drive lớn và rút gọn preparation UI — 04/12, 20:37–20:50

- **PASS preparation lần này:** Pixel API 34, 411dp/fontScale 1,0, cùng Dev Client; nhiệm vụ `5934aa3b`, `DJI_0162.MP4` **837.890.547 B** từ Drive. CHECK 20:37:48.848, COPY 20:37:49.095, PUBLISH 20:41:41.500, HASH 20:41:41.560, SEAL 20:41:49.260, PERSIST 20:43:40.354, READY 20:43:40.443. Tổng **351.596 ms (~5 phút 52 giây)**: COPY **232.405 ms**, HASH **7.700 ms**, SEAL **111.094 ms**. Đây là thời gian chuẩn bị local, không phải thời gian upload.
- Trong COPY, chưa thấy partial của RoadGuard và byte nhận mạng của UID Drive tăng khoảng 756 → 809 → 863 MB. Xác nhận công đoạn lấy nguồn Drive/copy chiếm phần lớn thời gian; không quy toàn bộ COPY cho mạng hoặc khẳng định raw root cause lỗi lượt cũ. Sau READY, private MP4 đúng **837.890.547 B** và vault có thật; không xóa các tệp đang dùng.
- Owner phản ánh chữ rải rác: presenter bỏ tiêu đề chung/dòng bước lặp; chỉ giữ tên tệp, trạng thái thực và thanh tiến độ; gom copied/total và phần trăm trong một hàng flex có wrap, không lặp tổng dung lượng. Rút hint chờ nguồn/READY; giữ actionable error, MaterialIcons, typography/tokens và toàn bộ lifecycle. Chỉ sửa sau READY, không reload/ngắt COPY/HASH/SEAL.
- RED → GREEN cho assertion presentation; `node --max-old-space-size=384 --test --test-concurrency=1 tests/operator-preparation-ui.test.cjs`: **22 PASS / 0 FAIL**, 11,87 giây. TypeScript `node --max-old-space-size=640 node_modules/typescript/bin/tsc --noEmit`: **exit 0**. `git diff --check` **exit 0**. Tái dùng API 32 PASS và các suites còn hiệu lực; không chạy full regression/build. COPY layout mới chưa có screenshot Android; READY mới đã chụp/xem thực.
- Evidence mới: `.cache/operator-prep-20261204/drive-838mb-ready.png`; `.cache/operator-prep-20261204/drive-838mb-upload-rate.png` (20:50, **9% / 753,2 KB/s**, screenshot đã xem). Không chứa OTP/password/token hoặc signed URL.
- Owner tự chọn metadata và bấm nộp. Android xác nhận bắt đầu upload; API create/read/part-urls và storage PUT có **HTTP 200**; UI tăng **0 → 3 → 9%**, nhãn decimal KB/s đúng. **Chưa kết luận file VERIFIED/dataset submitted** tại mốc này; tiếp tục quan sát lượt thật, không replay hoặc sửa nguồn đang gửi.
- Host trước lượt C **11,50 GiB**, D **38,87 GiB**; tại 20:49 C **11,37 GiB**, D **38,87 GiB**. Android available **966.868 KiB** sau READY. Không cleanup thêm, không tạo video/source copy; chỉ giữ hai ảnh nghiệm thu mới. Giữ nguyên Login WIP.

`PERFORMANCE_FIXED=false`; `NATIVE_ACCEPTANCE_VERIFIED=false`. Thành công một lần chuẩn bị Drive lớn không chứng minh mức cải thiện tốc độ có đối chứng hoặc nghiệm thu Android 9 thật.

### Kết quả nộp clip Drive và checkpoint UI cuối — 04/12, 21:08–21:22

Mode **IMPLEMENT_AND_SELF_REVIEW**, baseline FE `a382e1c9c06e7a48bc6fb24f73d7f0d1c48b1aae`; BE pin `3886427274263c0531af23291e01d7154faa08a8`. Đây là cập nhật tiếp checkpoint đang làm, không phải independent review.

**HTTP / Android của lượt owner gửi: PASS trong phạm vi sau.** Clip Drive `DJI_0162.MP4`, 837.890.547 B, nhiệm vụ `5934aa3b-b2bb-4d20-8ce8-3c1828d52587`; upload `f9cc9b6f-c8c8-41f4-9099-109fda15dbee`, file `eeac3a7c-f0b4-4a6c-8abf-d7f4339e1778`. Tiến độ thực tăng đến 98%, tốc độ trung bình ACK quan sát khoảng 462 KB/s đến 1,01 MB/s; không phải phép đo riêng băng thông đường truyền. Sau chờ xác minh, tiếp tục đúng upload hiện có: GET upload **200**, GET file metadata **200**, không PUT/tải lại video trong lượt tiếp tục; POST `/api/v1/survey-tasks/5934aa3b-b2bb-4d20-8ce8-3c1828d52587/datasets` **201**, GET `/api/v1/datasets/d26f4860-9545-475f-82e8-251b845441c0` **200**. App hiển thị **Đã gửi dữ liệu**, máy chủ đã nhận và nút đọc lại kết quả. Không suy thành nhiệm vụ hoàn thành hoặc PM đã nghiệm thu. Có GET nhiệm vụ 401 → refresh 200 → GET lại 200 trong phiên; không có bằng chứng lỗi Auth mới.

**Root cause thông báo chờ xác minh:** FE `app/(drone)/upload.tsx` giới hạn 20 lượt chờ 1 giây; BE `RoadGuardSystem.API/Workers/UploadVerificationWorker.cs:7,23` tick 30 giây, mỗi tick xử lý một candidate. `UploadVerificationRound`, `UploadPersistenceService` và `MinioUploadObjectStorage` còn đọc/kiểm size, SHA-256 và MIME của object. Vì vậy vượt vòng chờ FE không có nghĩa tải tệp thất bại. Sửa presentation thành **Chờ máy chủ xác minh**, không alert đỏ khi chỉ pending, CTA **Kiểm tra và tiếp tục nộp** dùng handler cũ có guard/reconcile. Pending chỉ nhận upload khớp task/project/file/size/checksum/purpose và không có yêu cầu hủy; không đổi polling bound, BE, eligibility, journal hay security. Không reset pending về upload 0%, không lặp card journal và không ghi “Chưa tải lên” cho tệp đang chờ xác minh. Lỗi thực khác vẫn hiển thị lỗi.

**Yêu cầu “Tệp đã lưu”:** bỏ nút refresh riêng, dùng một hàng bấm toàn chiều ngang với MaterialIcons folder, số tệp và **Mở / Thu gọn**. Mở đọc lại danh sách bằng hàm hiện có; thu gọn giữ lựa chọn và nháp. Vùng chạm tối thiểu 48dp, heading co giãn, không khóa fontScale. Regression kiểm có tệp, mở/thu gọn và giữ lựa chọn; Android trực tiếp kiểm empty disclosure trên task `5c34bd1f` ở phiên hiện tại. Task này trả eligible 403 nên chỉ là evidence UI, không dùng nó để chứng minh quyền nộp, không mutation.

Evidence đã chụp và xem, giữ ngoài Git:

- `.cache/operator-prep-20261204/drive-838mb-dataset-received.png`: kết quả bộ dữ liệu thực đã nhận, 411dp/fontScale 1,0.
- `.cache/operator-prep-20261204/saved-files-open-411.png`: nút mới mở danh sách, không refresh bên cạnh.
- `.cache/operator-prep-20261204/saved-files-open-360-font115.png`: cùng disclosure ở 360dp/fontScale 1,15. Ghi đè ảnh chụp nhầm home cùng đường dẫn; không giữ bản trùng.

Pixel Android 14/API 34 / `emulator-5554` được khôi phục **1440×3120, 560dpi, fontScale 1,0** sau kiểm. Khi đổi kích thước Android tái tạo Activity, Dev Client xuất hiện warning nhiều navigation/linking containers; reload bundle bằng Dev Client, không sửa root navigation ngoài scope. Không coi responsive trên Pixel là Android 9/OPPO physical PASS. Presentation pending mới có logic test; chưa có lượt Android pending sau bản sửa cuối vì clip đã nộp, không tạo/reupload 838 MB chỉ để chụp trạng thái đó. COPY numeric mới vẫn chưa có screenshot runtime giữa lúc byte đang tăng; không dùng unit test thay evidence này.

**Quality gates cuối:**

- `node --max-old-space-size=640 node_modules/typescript/bin/tsc --noEmit`: **exit 0** sau thay đổi production cuối.
- `node --max-old-space-size=384 --test --test-concurrency=1 tests/operator-preparation-ui.test.cjs tests/package6-drone-recovery-ui.test.cjs tests/operator-upload-rate.test.cjs tests/operator-local-files-ui.test.cjs`: **67 PASS / 1 FAIL**; lỗi duy nhất ở test pending mới do harness chưa chờ vòng async kết thúc. Sửa đúng cách đợi test (không sửa production hoặc bỏ assertion), chạy riêng case **1 PASS**, rồi chạy lại `node --max-old-space-size=384 --test --test-concurrency=1 tests/package6-drone-recovery-ui.test.cjs`: **38 PASS / 0 FAIL**, 15,765 giây. Ba suites còn lại trong lệnh gộp đã PASS, source/test không đổi sau kết quả đó. Không báo lệnh gộp là toàn bộ PASS, không cộng test trùng từ import.
- Tái dùng `tests/package6-drone-files.test.cjs` **32 PASS / 0 FAIL**, source API không đổi. Không chạy full regression hoặc build theo ràng buộc owner.
- Review diff, diagnostic chỉ aggregate không URI/raw exception; không thêm secret/PII. Scan runtime `app/`, `src/` không match bộ icon khác hoặc cụm UD-06 đã kiểm. `git diff --check` exit 0; stage đúng source/test/worklog cùng đơn vị công việc, không stage cache/Login WIP.

Host đầu lượt chốt C **3,59 GiB**, D **38,37 GiB**; đo sau kiểm responsive C **3,56 GiB**, D **38,37 GiB**. Android `/data` còn **966.480 KiB (~989,7 MB)**. Không tạo artifact lớn hoặc xóa media mới; giữ video/vault đang dùng và receipts. Cleanup 6 vault cũ **1.044.142.954 B** ở 20:19 là kết quả đã ghi, không tính thành dọn thêm lần này. Chỉ thêm ảnh cần thiết; không tạo script/log/report mới. Bốn Login WIP vẫn đúng SHA-256 đã ghi nhận, untracked ngoài scope giữ nguyên. Docker/Metro tiếp tục dùng môi trường local, không rebuild, không gắn Ubuntu, không thao tác OPPO.

Checkpoint sửa guard/provider-probe/đơn vị/progress/recovery presentation/disclosure đủ để commit local theo scope; không tuyên bố toàn bộ hiệu năng/native acceptance hoàn tất. **`PERFORMANCE_FIXED=false`; `NATIVE_ACCEPTANCE_VERIFIED=false`**. Lỗi Drive cũ chưa có raw exception để kết luận toàn bộ nguyên nhân; thiếu chỗ, provider wait và chi phí seal đã có bằng chứng tách riêng. Native profiling/benchmark đối chứng và các runtime states còn thiếu ở trên vẫn chưa nghiệm thu. Không push.
