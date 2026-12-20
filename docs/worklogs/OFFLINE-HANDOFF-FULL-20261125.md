# ROADGUARD MOBILE — BÀN GIAO ĐẦY ĐỦ SÁU PHẦN OFFLINE ĐANG DỞ

Ngày lập: 25/11/2026, múi giờ Việt Nam. Người lập: Codex.

Mục đích: chủ dự án gửi cho ChatGPT/người tiếp nhận để đánh giá tiến độ, chỉ ra thiếu sót và tổ chức hoàn thành. Đây là báo cáo hiện trạng, **không phải chứng nhận hoàn tất**.

## 1. Kết luận cần đọc trước

- **Chưa nhóm nào trong sáu nhóm được nghiệm thu đầy đủ theo toàn bộ phạm vi.** Đã có các checkpoint code và kiểm thử thực tế, không phải chỉ làm một commit; nhưng kết quả chưa đáp ứng yêu cầu khép kín từng phần của chủ dự án.
- Hiện FE ở `main`, HEAD `54218955e38fe8bb29e7cfe59c3589be8145068d`.
- `origin/main` sau lần fetch gần nhất: `71aeb0ab45fbc71bf75121e6c221acac108b4ad5`. Có **24 commit local chưa push**. Đây là số tại thời điểm lập báo cáo, không phải số lượng tính năng hoàn tất.
- Trước khi tạo file báo cáo này: không có tracked WIP; có untracked log/cache/build/database được giữ nguyên. File báo cáo này là thay đổi tài liệu mới; không sửa source, không chạy lại test, không commit/push trong bước lập báo cáo.
- Lần kiểm code gần nhất theo worklog: TypeScript exit 0, regression **2132/2132**. Kết quả này không chứng minh signed offline/42A đã chạy trọn luồng trên app.
- Android đang dùng app native riêng `com.hoanghai.roadguard`, không phải chỉ Expo Go. Native emulator có khóa **SOFTWARE**; cờ `NATIVE_ACCEPTANCE_VERIFIED` vẫn **false**.
- Ba role đã có một số kiểm thử offline, đóng/mở app và gửi tiếp **thủ công**. Chưa chứng minh tự động gửi lại, gián đoạn upload lớn, toàn bộ tình huống mất khóa/thu hồi quyền hoặc iOS.
- 42A có API BE và primitive mã hóa; thiếu phần tích hợp FE và cần xác định nguồn khóa đối tác/quyền bàn giao được xác thực. Không được kết luận BE không có API 42A.
- Bản SQLCipher và bản media mã hóa đã có; **vẫn giữ dữ liệu/ảnh/file gốc chưa mã hóa** để bảo toàn và phục hồi. Chưa đạt mã hóa toàn bộ dữ liệu lưu trên máy.

## 2. Yêu cầu và giới hạn của chủ dự án

Hoàn thành sáu nhóm offline, kiểm Android thật trên emulator hiện có và Docker sandbox, giữ UI/logic hiện tại, commit riêng từng checkpoint sau kiểm thử. Không dừng việc chỉ để báo chưa xong; nếu cần BE hỗ trợ phải báo bằng chứng và yêu cầu cụ thể.

Các giới hạn phải giữ khi tiếp nhận:

- Không reset/clean/stash/đổi nhánh; không xóa WIP, untracked, SQLite, journal, draft, media hoặc pending upload.
- Không restart/đóng emulator đang khỏe. Các lần kiểm trước chỉ đóng/mở riêng app; cài cập nhật bằng `adb install -r`, không uninstall hoặc `pm clear`.
- Không tự thêm dependency/provider/native config, không mở khóa capability bằng cách đổi cờ acceptance.
- Không sửa BE source. HTTP mutation chỉ trên fixture riêng đã được cho phép; không thao tác lại assignment/demo chung.
- Không dùng token Supervisor trong mobile, không giả grant/receipt/version/key, không đổi payload hoặc Idempotency-Key để né lỗi.
- Không push trong checkpoint hiện tại. Các quyền push cũ không thay thế giới hạn của phiên sáu phần này.
- Không đưa mật khẩu, token, khóa riêng hoặc signed URL vào báo cáo/log.

## 3. Môi trường và phiên bản

| Thành phần | Hiện trạng đã ghi nhận |
|---|---|
| FE Mobile | `D:\Do_AN_Drone\FE_AppMobile`, `main`, HEAD `5421895` |
| BE source local | `D:\Do_AN_Drone\RoadGuardSystem-develop`, HEAD `fb2761619cce11e05e439f322efbf41e00f8a7bf` theo checkpoint trước |
| BE remote/deployed | `b891e88ea20073bab7b110f301b7b37ebfa1c40c` theo kiểm tra đã thực hiện |
| Docker API | `roadguard-crew-sandbox-api:develop-b891e88`, sandbox hiện có |
| API host | `http://127.0.0.1:18181/api/v1` |
| MinIO QA | LAN `192.168.1.211:19101` theo evidence phiên trước; có thể đổi theo mạng máy |
| Android | `emulator-5554`, Pixel 6 Pro, Android 14, x86_64, 1440×3120 |
| App | `com.hoanghai.roadguard`, bản QA nhúng JavaScript để kiểm offline không phụ thuộc Metro |
| ADB | `D:\Android\Sdk\platform-tools\adb.exe` |
| Python dùng trong QA | `D:\Downloads\python.exe` |
| Evidence | `.cache/offline-session-20261124/` trong repo FE |

BE local HEAD khác deployed SHA. Worklog trước đã đối chiếu delta: hai commit remote liên quan Supervisor road-coverage, Survey tests và bàn giao tài liệu; không có delta controller/DTO/repository offline trong phần đã so sánh. Không được nói local HEAD bằng remote. Khi tiếp tục phải kiểm lại nếu remote đã thay đổi.

App bình thường đã được khôi phục sau native storage probe; màn cuối được kiểm là hồ sơ hiện trường đã gửi của task `064aa120…`, phiên Crew còn nguyên. Khi lập báo cáo không thao tác thêm trên emulator hoặc kiểm lại sức khỏe Docker.

## 4. Phần 1 — Crew ký/gửi và đối soát offline

### Đã có

- Helper đăng ký thiết bị, tải snapshot và thu hồi thiết bị.
- Chuẩn bị FIELD_ACCEPT / FIELD_START / FIELD_SUBMISSION, canonical payload, ký P-256, tự kiểm chữ ký.
- Nhật ký durable trước POST; giữ nguyên body và Idempotency-Key khi gửi lại.
- Khi timeout/lỗi không tự kết luận thất bại hay ACK; giữ trạng thái chưa xác định để đối soát.
- Kiểm biên nhận batch cùng origin và hiệu ứng từng mục; HTTP 200 không tự biến thành hoàn tất cả batch.
- Phân tách actor/environment/role/session, không tự nhận journal phiên cũ thành lệnh mới.

### Đã kiểm thật

Fixture HTTP riêng, dùng khóa SOFTWARE trong script: đăng ký thiết bị → snapshot → ký FIELD_ACCEPT → gửi → đọc batch/origin/task/history → replay nguyên body/key. Server trả cùng batch, có đúng một sự kiện ACCEPTED. Đây là **HTTP_VERIFIED cho fixture script**, không phải bằng chứng Android production ký/gửi.

Nguồn: `OFFLINE-CREW-HTTP-RESTART-20261125-review.md`.

### Chưa xong

1. Chưa nối đăng ký/snapshot/chuẩn bị/gửi/đối soát thành luồng thao tác sử dụng thật trên màn hình.
2. `prepareSignedFieldBatch` hiện GET thiết bị và snapshot qua mạng. Vì vậy chưa tạo được lệnh mới hoàn toàn offline chỉ từ bản đã tải.
3. Cần chính sách dùng snapshot đã RECONCILED trong journal: kiểm actor, môi trường, phiên, project, registration, installation, khóa, task, assignment, version và ý định thu hồi đã lưu. Không tự fallback sau lỗi HTTP.
4. Chưa nghiệm thu FIELD_START/SUBMISSION ký trên native app với server readback và các trường hợp gián đoạn/replay.
5. Production gate vẫn false; không được đổi cờ để coi emulator SOFTWARE đã đạt yêu cầu khóa phần cứng.

### Code cần đọc tiếp

- `src/offline/crewSignedSync.ts`
- `src/api/crewOfflineDevice.ts`
- `src/api/crewOfflineWorkflow.ts`
- `src/api/crewOfflineJournal.ts`
- `src/api/crewOfflineProtocol.ts`, `src/api/crewOfflineCrypto.ts`
- `src/offline/upload-queue.ts`
- `tests/c10bc-workflow.test.cjs`, `tests/final-crew-recovery.test.cjs`

**Điểm dừng chính xác:** mới phân tích cách dùng snapshot trong journal và đọc nguồn, **chưa sửa code/test** cho thay đổi này. Không có WIP implementation bị bỏ dở ở bước đó.

## 5. Phần 2 — Bàn giao mã hóa 42A

### Đã có

- Primitive native mã hóa/giải mã gói, ký/kiểm chữ ký, codec kiểm đầu vào.
- Kiểm tương thích protocol Java ↔ BE và kiểm Android QA roundtrip, gói bị sửa, sai khóa.
- Guard yêu cầu nguồn khóa người gửi được xác thực độc lập; không dùng khóa tự khai trong chính gói nhận làm nguồn tin cậy.

### BE thực sự có gì

`OfflineWorkflowController` có device registration/get/revocation, snapshot create/get, sync, package export/prepare/get, grant issue/get/revoke, import, batch/origin reads, start reconciliation và artifact register/get.

**Không được báo BE thiếu toàn bộ API 42A.**

### Điểm chưa giải quyết

- Chưa nối caller FE xuất/nhận/import gói, theo dõi grant và biên nhận vào luồng thật.
- Device GET dùng ID đã biết; controller đã đọc không có directory discovery.
- Repository hiện chặn Crew đọc device của actor khác. Đây là giới hạn quyền nguồn hiện hành, không tự ý nới guard.
- Grant/package có registration ID nhưng chưa cung cấp nguồn public-key của hai bên được xác thực độc lập theo luồng FE cần dùng.
- Cần kênh được duyệt để biết khóa đối tác, grant/package ID, revision, quyền hiện tại và thu hồi, kể cả sau restart.
- Chưa kiểm xuyên Mobile–Web–BE với fixture bàn giao hợp lệ.

### Yêu cầu cần làm rõ với BE/integration owner

`BE_DISCOVERY_GAP`: kênh nào cung cấp khóa công khai đăng ký hiện hành của actor khác, phục vụ chọn người nhận và xác minh người gửi? Kênh nào phân phối grant/package ID và trạng thái thu hồi?

Có thể là một kênh hiện có, được tài liệu hóa và xác thực; **chưa có căn cứ khẳng định bắt buộc phải thêm endpoint mới**. Nếu chọn API, cần bind project/actor/role/registration/installation/revision/public keys/fingerprint/quyền/thu hồi. Không truyền private key.

Chặn cross-actor được đọc từ source. Lần HTTP readonly gần nhất chỉ kiểm device của chính actor trả 200; **chưa có HTTP fixture cross-actor chứng minh 403**.

Nguồn chi tiết: `OFFLINE-42A-AUTHENTICATED-KEY-SOURCE-20261124.md`, `OFFLINE-HANDOVER-NATIVE-BRIDGE-20261124-review.md`.

## 6. Phần 3 — Mã hóa database, ảnh/file/cache/hàng đợi

### Đã triển khai

- Runtime SQLite dùng SQLCipher qua adapter, gồm kết nối transaction riêng của expo-sqlite.
- Kiểm candidate trước activate: schema, row multiset, header và integrity. Thiếu/sai khóa không tạo khóa mới hoặc tự fallback sang plaintext.
- Native media vault và adapter bind tài khoản/môi trường/role/hash/size; đọc chunk xác thực.
- Operator: seal nguồn media mới và upload từ vault.
- Reporter đã đăng nhập: giữ vault reference qua draft/upload ledger, upload từ vault.
- Crew: seal ảnh mới trước khi công bố reference draft, upload từ vault.
- Reference đã có vault mà lỗi giải mã thì không đọc lén lại bản gốc plaintext để gửi.
- Giữ guard phiên qua await, gồm trường hợp logout/login lại trong lúc thao tác.

### Lỗi mới nhất đã sửa — `5421895`

SecureStore lưu COPYING trước ATTACH tạo candidate. Nếu app chết giữa hai bước, lần mở lại trước đây bị chặn dù bản gốc và khóa vẫn còn. Nay chỉ export lại khi candidate chưa tồn tại, dùng đúng khóa đã lưu. Candidate có sẵn chỉ được verify, không ghi đè. COPYING thiếu bản gốc thì chặn trước khi SQLite có thể tạo DB rỗng.

Đã kiểm targeted 10/10, full 2132/2132, tsc exit 0; native probe qua hai tiến trình mới. Sau đó cài lại app bình thường, session và hồ sơ ảnh vẫn còn.

### Chưa hoàn tất mã hóa toàn bộ

- Bản database plaintext gốc vẫn được giữ để bảo toàn/khôi phục.
- Ảnh/video gốc còn dùng cho preview/recovery; vault hiện là bản mã hóa bổ sung.
- Chưa chuyển đổi toàn bộ media lịch sử và mọi preview/cache sang vòng đời mã hóa.
- Expo Go/iOS không có provider hiện tại thì giữ đường cũ, không được gắn nhãn encrypted.
- Reporter guest chưa có bằng chứng mã hóa tương đương đường authenticated.
- Cần thiết kế chuyển đổi và đọc preview an toàn, xử lý lỗi/crash/dung lượng/khóa mất trước khi được phép loại bản gốc. Hiện **không có quyền tự xóa bản gốc**.

Code chính: `src/offline/encryptedDatabase.ts`, `src/offline/database.ts`, `modules/roadguard-offline-crypto/`; các adapter/caller Crew media, `droneLocalFiles.ts`, `reporterLocalMedia.ts`, `operatorVideoCache.ts` cần đọc theo import hiện hành.

## 7. Phần 4 — Dữ liệu offline cũ, khôi phục phiên và đối soát

### Đã có

- Màn kiểm kê chỉ đọc dữ liệu local khi khôi phục phiên thất bại, kiểm đúng ownership.
- Inventory draft Crew field/repair/receiving, Reporter và journal ký C10BC.
- Không coi legacy ACK là server receipt đã xác minh; không tự replay lệnh chưa được hỗ trợ.
- Đã giữ số đo/ảnh/draft qua một số lần đóng/mở app thật.
- Đã tìm được nguyên nhân transport của một lần khôi phục phiên: thiếu ADB reverse API. Host Docker khỏe không đồng nghĩa emulator gọi được API.

### Chưa xong

- Chưa kiểm kê hoàn chỉnh dữ liệu thực đang còn trong Expo Go và mọi command family lịch sử.
- Chưa có luồng chỉnh sửa/adoption/reconciliation an toàn cho toàn bộ pending phiên cũ.
- Chưa chứng minh task list/snapshot bền vững chỉ bằng TanStack runtime cache; SQLite draft tồn tại không chứng minh list tái dựng được offline.
- Chưa hoàn tất actor/session/environment switch và mọi crash point trên dữ liệu cũ thực.
- Phải giữ dữ liệu không rõ kết quả để đối soát, không tự cấp lại quyền mutation từ user object đã lưu.

Nguồn: `OFFLINE-LOCAL-DRAFT-INSPECTION-20261124-review.md`, `OFFLINE-LEGACY-INVENTORY-20261125-review.md`, `OFFLINE-JOURNAL-RECOVERY-20261125-review.md`, `OFFLINE-SESSION-NETWORK-20261125-review.md`.

## 8. Phần 5 — Native build và giới hạn thiết bị

- Đã build/cài app Android riêng cạnh Expo Go, nhúng JS để chạy offline không phụ thuộc Metro.
- Đã kiểm native khóa/ký/mã hóa/media vault/SQLCipher và restart trong các phạm vi worklog ghi rõ.
- Emulator trả mức bảo vệ khóa SOFTWARE. **Không thể biến thành bằng chứng TEE/StrongBox bằng phần mềm hay chạy thêm test.**
- `modules/roadguard-offline-crypto/index.ts` vẫn có `NATIVE_ACCEPTANCE_VERIFIED = false`.
- Native implementation/evidence Android không chứng minh iOS hoạt động. iPhone trước đây chạy Expo Go không chứng minh custom module 42A chạy được.
- Các flag build QA loopback/storage host/minify là phục vụ sandbox; không được coi APK QA là bản production đã nghiệm thu.

Việc còn lại: Android thật có USB để kiểm custody/key lifecycle theo yêu cầu; xác định khả năng và công việc native iOS nếu iPhone nằm trong mục tiêu phát hành; kiểm mất khóa, nâng cấp app và các failure path. Không tự hạ chính sách bảo vệ khóa để vượt gate.

## 9. Phần 6 — Kết quả Android và HTTP ba role

### Crew

- Fixture task `064aa120-8d11-4765-897f-44f30cd089bf`.
- Tắt WiFi/data và bỏ reverse API → chụp một ảnh → đóng/mở riêng app offline → inventory còn ảnh/số đo → nối mạng/khôi phục cùng phiên → mở draft và gửi thủ công.
- Submission `401e6261-75bc-47ff-a7f7-7965edda4442`, revision 1, một evidence; readback có đúng một sự kiện SUBMITTED.
- File `e1f52907-7e47-4b9b-9950-fe1308b04bfc`, VERIFIED, 30409 bytes.
- BE trả INCOMPLETE / LOCATION_UNKNOWN. Đây **không phải PM chấp nhận hoặc hoàn thành sửa chữa**.
- GPS emulator `37.421998,-122.084000` là tọa độ giả lập, không phải vị trí thật của người dùng.

### Operator

- Fixture task `39281596-df73-4c98-8aaf-7c2c5f30b0be`.
- Offline chọn MP4 tổng hợp 7915 bytes, lưu draft → app restart → video/time còn → nối mạng → gửi thủ công.
- Có lần VERIFY_PENDING do server xử lý bất đồng bộ; dùng Continue đọc lại cùng upload, không tạo upload lại.
- Dataset `e4d79fdb-4170-4b02-b78e-547e627da3ae`, version 1, integrity PASSED; readback chỉ có một dataset.
- Không chứng minh upload 4K thực hoặc mất mạng giữa part lớn.

### Reporter

- Offline chụp ảnh và bấm gửi → storage không truy cập được → app restart → mở command từ Home recovery → ảnh/nội dung còn → nối mạng và gửi thủ công.
- Report `6deb93e9-7e12-4102-acde-fe68e799c769`, đúng một kết quả; file `4c8cf2f6-e90d-4781-8831-9d75e7a79212`.
- ADB loopback API vẫn truy cập được trong lần kiểm đó. Đây là storage failure khi tắt radio, **không phải test API hoàn toàn không thể truy cập**.
- Ảnh `reporter-vault-offline-restored.png` đặt tên gây hiểu nhầm, không dùng làm proof phục hồi. Proof đúng là `reporter-vault-command-restored.png` sau khi thực sự bấm Send và mở lại command.

### Còn phải kiểm

Tự gửi lại khi nối mạng (nếu thuộc thiết kế được duyệt); kill giữa POST/upload; response lost; double tap; mạng chập chờn; file lớn/chunk boundary; session hết hạn; đổi actor/env; mất khóa; thu hồi quyền; grant hết hạn; gói bị sửa; readback không trùng trên từng loại command. Không gọi ba tình huống thủ công nêu trên là nghiệm thu mọi luồng offline của ba role.

## 10. Evidence và cách đọc kết quả

Các worklog là **Codex IMPLEMENT_AND_SELF_REVIEW**, không phải review độc lập. Kết quả dưới đây được trích từ lệnh đã chạy trước khi lập tài liệu, không chạy lại trong bước viết báo cáo.

| Checkpoint | TypeScript | Full regression | Android/HTTP |
|---|---|---|---|
| Operator vault `48db447` | exit 0 | 2123/2123 | Offline save/restart/manual send + readback |
| Reporter vault `07ec866` | exit 0 | 2127/2127 | Storage failure/restart/manual send + readback |
| Crew vault `5bf0c9d` | exit 0 | 2130/2130 | Offline capture/restart/manual send + readback |
| SQLCipher recovery `5421895` | exit 0 | 2132/2132 | Probe hai tiến trình, khôi phục app bình thường |

Không cộng các tổng regression để tạo số test độc lập. Các lần chạy sau bao gồm nhiều test của lần trước. Không suy `NATIVE_VERIFIED` hoặc `ANDROID_E2E_VERIFIED` từ Node/.NET.

Evidence root: `D:\Do_AN_Drone\FE_AppMobile\.cache\offline-session-20261124\`.

Các ảnh/log quan trọng:

- `crew-vault-offline-capture.png`, `crew-vault-offline-restart.png`, `crew-vault-gps-restored.png`, `crew-vault-server-submission.png`.
- `operator-vault-offline-saved.png`, `operator-vault-restart-restored.png`, `operator-vault-submitted.png`, `operator-vault-readback.json`.
- `reporter-vault-command-restored.png`, `reporter-vault-submitted.png`, `reporter-vault-http-readback.json`.
- `storage-resume-native-first.png`, `storage-resume-native-second.png`, `storage-resume-vietnamese-details.png`, `storage-resume-normal-dossier.png`.
- `storage-resume-precommit-regression.log`, `storage-resume-native.log`, `storage-resume-normal-build.log`.

APK app bình thường mới nhất được ghi: `storage-resume-normal.apk`, SHA256 `D858930DBFF51C1130B279CFD3829FAFE063CD4CD5956785373A5EC917113659`.

Ảnh owner `Screenshot_1795578316.png` có tiếng Anh là **FE native QA probe**, không phải BE. Đã Việt hóa qua `8045027`; app bình thường đã được cài lại sau probe. Việc đổi chữ không giải quyết các gate offline còn thiếu.

Một số worklog lịch sử mô tả phần chưa làm tại thời điểm cũ, ví dụ bảng tổng hợp `OFFLINE-SIX-WORKSTREAMS-STATUS-20261124.md` còn nói runtime media plaintext/chưa test photo submission. Đọc cùng worklog mới hơn; báo cáo này tổng hợp delta, không xóa giới hạn plaintext originals còn giữ.

## 11. Danh sách 24 commit chưa push

Theo `git log --oneline origin/main..HEAD`, mới nhất trước:

```text
5421895 fix(offline): recover SQLCipher export interrupted before attachment
5bf0c9d feat(offline): retain authenticated Crew media vault references
07ec866 feat(offline): retain authenticated Reporter media vault references
48db447 feat(offline): seal Operator media and upload authenticated vault ranges
7b14170 docs(offline): record Operator Android restart and submission verification
a690a0b feat(offline): guard encrypted media access by account and live session
8045027 style(qa): align storage verification screen with RoadGuard
138fa84 feat(offline): verify account-bound native media vault primitives
e8d3e58 fix(qa): allow explicit sandbox storage host for offline upload checks
2871fc5 fix(navigation): bind mounted actions to their current Expo root
2f53bbb refine(crew): group profile identity and compact scoped progress
6991ed0 fix(offline): inventory owned signed journals during session recovery
745e0c9 docs(offline): record Crew HTTP receipts and Android draft restart
e1e9652 fix(offline): protect runtime SQLite with keyed transactions
37e7156 fix(offline): inventory owned repair and receiving drafts safely
1050854 fix(auth): diagnose restore transport without exposing credentials
dfa18eb refactor(ui): group local saved draft recovery content
311fd50 docs(offline): record current six-workstream gates and trusted key boundary
275bf52 feat(offline): inspect owned saved drafts during failed session restore
00f2df0 test(offline): verify embedded Android cold start and reconnect
f86afa6 feat(offline): expose strict native handover package codec
dfa7667 feat(offline): verify authenticated local file primitives on Android
d943806 fix(offline): fail closed on durable storage errors
a0f6e08 feat(offline): verify Android dev client and sealed package primitives
```

Tracked source sạch trước báo cáo. Untracked đang giữ: `.cache/`, các file regression log, `modules/roadguard-offline-crypto/android/.cxx/`, `modules/roadguard-offline-crypto/android/build/`, `mydatabase.db`. Không stage toàn bộ hoặc dọn các đường dẫn đó. Báo cáo này chưa được commit.

## 12. Phần nào máy ảo làm được, phần nào không

| Phạm vi | Emulator + Docker làm được | Giới hạn |
|---|---|---|
| Crew signed offline | Hoàn thiện code/fixture và kiểm luồng Android với SOFTWARE trong phạm vi QA được tách rõ | Không chứng minh hardware custody; production gate không tự mở |
| 42A | Kiểm protocol, UI/caller, quyền và readback khi có nguồn khóa/grant được duyệt | Thiếu discovery cần giải quyết contract; không giải bằng khóa tự khai |
| Storage/legacy | Chuyển đổi/khôi phục và kiểm crash/restart trên dữ liệu emulator | Không chứng minh dữ liệu thực trên Expo Go/iPhone đã chuyển |
| Ba role E2E | Mất mạng, app restart, upload/replay/readback Android | Không thay thế iOS, GPS thật và kiểm điều kiện nền trên điện thoại |
| Native key | SOFTWARE signing/encryption/key lifecycle | TEE/StrongBox cần Android thật; iOS cần triển khai/build/kiểm riêng |

**Đính chính cách báo trước:** nói “máy ảo hoàn thành được 5 nhóm” là quá rộng nếu hiểu là nghiệm thu đầy đủ. Máy ảo hoàn thành được phần kỹ thuật Android/QA của nhiều nhóm; không tự đủ để chốt các nhóm có ràng buộc hardware, iOS hoặc discovery BE chưa rõ.

## 13. Kế hoạch tiếp nhận đề xuất — chưa thực hiện

1. Đọc AGENTS.md, governance, current BE source/DTO/guard và các worklog nêu trên; xác nhận phiên bản/fixture trước mutation. Không chạy lại seed script tùy tiện.
2. Chốt định nghĩa nghiệm thu từng nhóm; tách phần Android SOFTWARE QA với production/hardware/iOS. Không dùng số commit/test thay tiến độ nghiệp vụ.
3. Khép kín Crew trước: TDD cho nguồn snapshot local đã đối soát, giữ identity/receipt/version; nối producer/caller/journal/UI phù hợp; kiểm real Android và HTTP readback. Chỉ gửi trên fixture riêng, gate QA phải tách production và được duyệt nếu cần thay đổi.
4. Song song về mặt lập kế hoạch, chốt kênh khóa/grant/package 42A với owner BE. Không cần chờ điểm này để xử lý các việc storage độc lập.
5. Hoàn thiện inventory và chuyển đổi storage/legacy an toàn; kiểm preview/upload/caches và mọi dữ liệu pending. Không xóa plaintext originals khi chưa có quyền và bằng chứng phục hồi.
6. Chạy ma trận offline ba role có gián đoạn thật, phân biệt API unreachable với radio-off nhưng loopback vẫn sống. Đối soát effect/receipt mỗi command, không chỉ nhìn toast UI.
7. Android thật cho TEE/StrongBox; chốt phạm vi iOS và công việc native tương ứng. Nếu không có thiết bị thì ghi đúng gate còn thiếu, tiếp tục phần độc lập.
8. Mỗi checkpoint: targeted, tsc, regression theo rủi ro, diff check/privacy và bằng chứng native/HTTP đúng phạm vi; commit đường dẫn cụ thể; không push khi chưa có yêu cầu mới.

## 14. Những việc không nên lặp lại

- Không build lại APK lớn chỉ để đổi báo cáo hoặc xác nhận lại kết quả không có delta source; gom thay đổi có liên quan và kiểm đúng rủi ro.
- Không tiếp tục mở nhiều nhánh công việc mà không khép kín luồng đầu tiên.
- Không xem primitive codec, HTTP script SOFTWARE, số test hoặc một lần manual resume là nghiệm thu signed offline/42A/auto resend.
- Không quy mọi việc còn dở cho BE. FE còn thiếu producer/UI/caller/migration/recovery/testing; SOFTWARE và iOS cũng không phải lỗi BE.
- Không nói “không mất dữ liệu” trên mọi thiết bị: chỉ có bằng chứng bảo toàn các fixture và dữ liệu được kiểm ở emulator.
- Không tự chạy `.cache/offline-session-20261124/signed-http.py` hoặc `signed-reconcile.py`: có seed/replay/mutation; cần đọc journal và phạm vi fixture trước.

## 15. Đề nghị ChatGPT/người review phản biện

Xin đánh giá: (1) định nghĩa DONE từng nhóm; (2) những thay đổi đang giữ plaintext có đáp ứng mục tiêu hay mới bảo toàn; (3) thiết kế nguồn snapshot local và session ownership; (4) trusted discovery 42A; (5) cách kiểm QA SOFTWARE mà không mở production; (6) ma trận E2E tối thiểu để khép kín từng role. Yêu cầu review dựa trên code/evidence hiện có, không giả định các API hoặc quyền chưa được xác nhận.

**Trạng thái bàn giao: công việc implementation đã dừng theo yêu cầu chủ dự án. Chỉ tạo tài liệu này. Không có tuyên bố sáu nhóm đã DONE.**
