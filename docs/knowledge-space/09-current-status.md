# 09. Trạng thái hiện tại và việc còn mở

> Cập nhật 14/12/2026 theo [baseline](00-README.md#1-baseline-và-authority). [08](08-testing-and-acceptance.md) là nguồn tập trung kết quả kiểm chứng; bảng dưới không nâng implementation thành acceptance. **NATIVE_ACCEPTANCE_VERIFIED=false**, **PERFORMANCE_FIXED=false**.

## 1. Source đã chốt cho main

| Hạng mục | Trạng thái đúng phạm vi |
| --- | --- |
| Auth/Reporter OTP và recovery | Source 96bc819/b7a3000 đã có authoritative expiry/cooldown, status/code và đăng ký lại expired Pending, phân vai reset Reporter/internal. Local HTTP/Mailpit/Pixel đã kiểm các ca tại 08; Gmail Ubuntu chưa xác minh. Không còn backlog “BE chưa có expiry”. |
| Cinematic Login 930097f | Đã commit đầy đủ source, components, ảnh nền/scrim và focused tests; không còn Login WIP. Giữ concept owner duyệt và nghiệp vụ Auth. Có emulator evidence chức năng, keyboard, responsive và lifecycle tại 08; không đồng nghĩa APK owner đang dùng đã cập nhật. |
| FastTrack unit closeout ff7458f | Giữ ngưỡng/unit gốc PM/API-146, số đo mới ưu tiên policy, không đổi nháp cũ âm thầm; Area/DepressionDepth. Không mở lại như thiếu implementation. |
| Terrain Reporter/Crew/Operator | Source các nhóm UI đã xuất bản, giữ logic/API và Android 9 fixes; e67d081 là follow-up hai CTA Operator. Acceptance theo từng màn/cấu hình ở 08, chưa phải toàn thiết bị. |
| Reporter logo e211b9b | Shared header đã đồng bộ nền kem, 44dp/compact40dp/padding3/radius.lg theo Crew/Operator, giữ official logo/contain/màu gốc. Home và inner header có ảnh đối chiếu emulator hai cấu hình; không thay hero hoặc nghiệp vụ. |
| Hồ sơ hiện trường Crew | Số đo, vị trí và ảnh được trình bày theo lần nộp. Kết quả sửa chữa hiển thị cùng trạng thái nhiệm vụ; thông báo chờ đánh giá hoặc cần bổ sung dựa trên liên kết hồ sơ mà máy chủ trả về. |
| Cảnh báo ngoại tuyến Crew | Phân biệt chưa thể ký ngoại tuyến, cần tải bản lưu mới, lỗi đồng bộ và nháp cần khôi phục. Các thao tác vẫn kiểm tra theo trạng thái hiện hành. |
| Crew Field Discovery (HT06) | Lưu nháp và ảnh theo phân công; gửi ghi nhận, bổ sung và đọc quyết định PM qua API dự án. Nhiệm vụ sửa nhanh được máy chủ tạo; nhận việc, đánh giá và bắt đầu thi công cần online. Phạm vi kiểm chứng logic và runtime được báo riêng. |
| Crew signed offline | NORMAL closeout/Time Anchor và MeasureOnly d8bfaf5 có ca HTTP/Android giới hạn QA. Ba FIELD origin COMMITTED/durable ACK không phải PM acceptance. LOCATION_UNKNOWN vẫn là thiếu proof, không phải sync failure. |
| Vị trí quan sát 022c3d4 | Đã bỏ “Chưa xác định” khỏi lựa chọn. Dữ liệu UNKNOWN/null lịch sử vẫn được xử lý; không xóa hồ sơ cũ hoặc tự chọn thay người dùng. |
| Operator video-only/offline | Có eligible drones, cancel/retry/readback, nháp/cached task/manual resume và ca synthetic nhỏ; không dùng signed Crew API-130 hoặc claim background auto-sync. |
| OPPO pre-Terrain ARM64 | Đã có standalone và smoke font/icon, login ba role, session/local SQLCipher, reconnect. Ghi “chưa có ARM64/chưa kiểm SQLCipher trên OPPO” đã lỗi thời; Terrain và production signer vẫn cần nghiệm thu riêng. |

Đây là tóm tắt capability và checkpoint, không thay kết quả full regression hoặc mở gate native. Actor Web PM/Supervisor vẫn ngoài Mobile; mọi mutation theo server authority, assignment và phiên hiện hành.

Chín commit local được owner cấp quyền trong đợt đồng bộ main (remote trước push `a382e1c`):

| SHA | Thay đổi |
| --- | --- |
| f009467 | Operator: preparation, đơn vị KB/MB, thiếu dung lượng và xác minh upload/recovery rõ trạng thái. |
| 3fd2793 | Crew: số đo dễ đọc, keyboard không che form. |
| 0d81f0f | Crew: tải ảnh đã chụp bằng một thao tác nhóm, giữ upload/verify theo từng ảnh. |
| cee5ef0 | Crew: vuốt ngang tắt notice. |
| ffdf218 | Crew: gom thông tin tiến độ trước sửa. |
| 62cc523 | Crew: tách Ảnh bằng chứng khỏi hồ sơ. |
| e842b79 | Crew: tóm tắt evidence closeout rõ hơn. |
| 63ada4d | Crew: nhóm BEFORE/AFTER và khôi phục CTA tải ảnh sau sửa theo precondition. |
| 67e5eaa | Crew: đơn giản hóa điều khiển tải nhiệm vụ ở Home. |

Ba checkpoint mới: Login `930097f`, test/hygiene `552bb9c`, Reporter logo `e211b9b`; tiếp theo là commit cập nhật năm tài liệu Knowledge Space hiện có. Đợt push gồm các commit hoàn chỉnh này và chín commit trên; kiểm fetch/ls-remote mới xác nhận được trạng thái xuất bản, không lấy số commit làm acceptance.

## 2. WIP và artifacts được bảo toàn

| WIP tại thời điểm cập nhật | Phạm vi và cách xử lý |
| --- | --- |
| **Login** | Không còn WIP tại checkpoint `930097f`; cả hai assets, hai components và suite Cinematic đã được commit. |
| **Artifacts ngoài phạm vi** | Hai worklog handoff untracked, cache/evidence/media/build/rollback được bảo toàn, không stage. Hai crash log cũ và các ứng viên DELETE ở 08 vẫn còn vì lệnh xóa bị automatic approval review chặn; thu hồi thực tế 0B. Không có source Operator WIP bị đưa vào đợt commit này. |

Kiểm tra ngày 04/12/2026: `modules/roadguard-offline-crypto/ios/` là thư mục rỗng, không có file tracked, untracked hoặc ignored; không có căn cứ ghi nhận iOS WIP từ đường dẫn này. Thư mục và source native được giữ nguyên; nhận định này không chứng minh iOS implementation/acceptance.

Danh sách này là snapshot, không phải lệnh sửa/xóa. Không đưa RF-03 hoặc Android 9 host probe cũ trở lại WIP hiện hành khi source/evidence đã đi tiếp. Không lưu credentials hoặc serial thiết bị trong inventory.

## 3. Backlog và gate thực sự còn mở

| Hạng mục | Trạng thái/điều còn thiếu | Bước tiếp theo khi được giao |
| --- | --- | --- |
| **Giới hạn full regression** | Full mới nhất 2699 tests / 2690 PASS / 9 FAIL; cả chín failure harness/assertion đã sửa và bốn affected suites 63/63 PASS. Năm failure Crew/Login lịch sử cũng đóng bằng focused 161/161 PASS. TypeScript exit 0. | Không còn failure chưa xử lý được xác minh trong các suite đó; chưa có full run sau sửa assertions, không báo full xanh hoặc chạy full lần hai chỉ để commit. Chi tiết tại 08. |
| **Terrain OPPO/iPhone** | Pixel 411dp/fontScale 1.0 và 360dp/fontScale 1.15, 320dp/fontScale 1.3 chỉ là emulator Android 14 evidence. Physical Android 9/iPhone mới `NOT_RUN`. | So cùng role/màn/trạng thái trên native build phù hợp, đo font/display/safe-area thật khi owner cấp quyền. Giữ Roboto/MaterialIcons, 48dp touch và font scaling. |
| **Native signed offline production** | `NATIVE_ACCEPTANCE_VERIFIED=false`; QA/software signer không thay hardware/key custody/BE interop/restart trên target thật. API 28 hiện fail closed gửi signed offline. | Nghiệm thu riêng production key lifecycle/custody, interop và recovery; không hạ gate hoặc tự đổi provider/native config trong task UI/docs. |
| **Operator video lớn và gián đoạn upload** | Đã có lượt Drive 837.890.547 byte, POST dataset 201/GET readback 200 và UI “Đã gửi dữ liệu”; không còn chỉ có fixture nhỏ. Vẫn thiếu toàn bộ mid-part/cold-start/background recovery và một số trạng thái ảnh demo/LocalTasks runtime. | Giữ phạm vi evidence tại 08; dùng fixture riêng khi nghiệm thu phần còn thiếu, bảo toàn body/key/version/actor/session/hash/Vault. Không suy mọi video lớn/recovery đã PASS. |
| **Video preparation/performance** | Có timing COPY 232405ms/HASH 7700ms/SEAL 111094ms, tổng 351596ms. Nguồn Drive và Vault chiếm phần lớn lượt đo; `f009467` đã sửa presentation/precondition/pending verify. Chưa benchmark trước/sau cùng điều kiện, **PERFORMANCE_FIXED=false**; lỗi Drive cũ chưa phục hồi đủ để kết luận nguyên nhân chung. | Khi được giao, đo đối chứng cùng file/thiết bị/nguồn và tách chuẩn bị local khỏi throughput upload. Không bỏ checksum/encryption hoặc gọi thay đổi UI là tăng tốc đã chứng minh. |
| **Ảnh Reporter xử lý chậm** | Owner phản ánh, root cause `NOT_VERIFIED`; không quy ngay cho GPS, hash hoặc BE. | Thu timing theo capture/processing/storage/upload/verify và quyền/thiết bị thật khi được giao; bảo toàn lifecycle và MediaVault. |
| **BE delta chưa tích hợp/đủ evidence** | Crew `visitObservation` ở develop chưa vào FE FIELD; `originalName` metadata additive chưa được FE dùng/kiểm đầy đủ; preview/review Web/PM cần phân loại scope. [Contract delta](04-screen-api-mapping.md#8-contract-tích-hợp-và-delta-backend). | Pin SHA runtime/guard/DTO, đối chiếu Mobile actor và owner decision trước sửa. Không đưa eligible drones, cancel upload hoặc OTP expiry đã có trở lại missing API. Supervisor drone registry không thuộc quản lý Operator. |
| **Gmail Ubuntu/runtime contract** | Mailpit local PASS không chứng minh provider thật. Ubuntu handoff SHA chưa live verify; ref deploy hiện thiếu expiresAt, không được coi mặc định là bản server đang chạy. | Khi có quyền: BE xác nhận image/deployment SHA, Swagger/API-010/011/012, status/code/correlation, log gửi mail và SMTP/provider config đã che secret, sender/quota/delivery/spam. Không hardcode lifetime hoặc giả mail thành công; FE chưa tự chuyển endpoint. |
| **Development linking** | Cảnh báo multiple NavigationContainers sau density recreation đã tái hiện; root cause `NOT_VERIFIED`. | Điều tra riêng theo lifecycle/configChanges/dev linking khi được giao; ảnh sạch không chứng minh production hết lỗi. Không sửa routing ngoài scope để che cảnh báo. |
| **APK Terrain/final acceptance** | Standalone UI mới chưa có evidence build; Dev Client nhận Metro khác APK pre-redesign. | Owner duyệt build/đích/signing rồi kiểm package/version/ABI/hash/rollback, smoke các role và gate còn thiếu. Không coi Git push là cập nhật APK tự động. |
| **Tài nguyên Windows/Docker** | C/RAM/pagefile/Temp/WSL có biến động theo thời điểm, số lịch sử không phải hiện tại. | Đo mới C/D/RAM trước tác vụ nặng, build tuần tự/tái dùng cache; cleanup chỉ theo phạm vi owner duyệt. Không tạo R, chỉnh pagefile hoặc prune/xóa DB/media/journal. [Môi trường](07-development-environment.md#7-tài-nguyên-số-đo-và-bài-học-theo-thời-điểm). |

Đăng ký OTP còn giới hạn replay sau process death vì context nhạy cảm chỉ ở RAM và chưa có GET intent recovery. Đây là giới hạn contract/recovery tại 03/08, không phải lý do persist password hoặc tự tạo intent/key mới khi chưa rõ kết quả cũ.

## 4. Phần đã hủy hoặc ngoài phạm vi

- **Operator UX upload WIP cũ đã hủy:** không khôi phục hoặc tự triển khai tiếp. Các chức năng upload/hash/offline/recovery đã commit trước đó vẫn giữ nguyên.
- **Handover 42A:** `OUT_OF_SCOPE` từ 28/11; reader lịch sử không cấp lại quyền export/import hoặc yêu cầu nghiệm thu 42A.
- **PM/Supervisor:** Mobile không quản trị drone registry, định tuyến/phê duyệt/AI hoặc nghiệm thu cuối thay Web.
- Không đưa lỗi đã đóng có evidence thành backlog mới chỉ vì tài liệu lịch sử chưa cập nhật. Không nâng ca QA thành authority production.

## 5. Thứ tự công việc đề xuất

1. Cinematic Login và logo Reporter đã chốt; giữ evidence và xác minh GitHub main sau đợt push được cấp quyền. Không mở lại các màn đã nghiệm thu hoặc chạy full regression lặp lại chỉ để đổi số tổng.
2. Đánh giá BE delta theo actor/runtime contract; tách điều tra Gmail/deploy, benchmark video và ảnh Reporter chưa có root cause. Chỉ thực thi trong phạm vi được duyệt.
3. Khi có build/phần cứng và tài nguyên phù hợp, nghiệm thu Terrain đa thiết bị, upload lớn/recovery và gate native riêng; bổ sung evidence đúng SHA/môi trường.

Thứ tự tiếp theo để owner quyết định, không tự mở task/build. Task Login closeout hiện hành đã cấp quyền commit/push FE Mobile; không mở rộng quyền đó sang BE/Web, APK, OPPO, Docker/Metro hoặc xóa dữ liệu chưa được xác minh. Cleanup còn bị chặn phải báo đúng 0B, không coi ignore cache là đã giải phóng dung lượng.

## Cập nhật checkpoint hiện hành 14/12/2026

- FE `main` và `origin/main` cùng ở `5c8bcbeabc0e47dbb5041ee2f6113b204f8b63a9`, ahead 0 / behind 0 tại thời điểm cập nhật.
- BE upstream contract là `355e70daf2a347d752fe239c65403ea6c8379d02`. BE local `be3e32238db585e400add56a31eda472438b738f` đang phân kỳ, chỉ dùng để tham khảo lịch sử khi cần.
- Crew task-opening optimization đã commit qua `181fcb7`. Source đã giữ API-080 direct detail, retain/focus lifecycle, offline preparation và bounded safety reads. Runtime Samsung performance là `NOT_MEASURED`.
- Operator multipart đã commit qua `c85bc99` và các checkpoint liên quan. Feature flag worker chỉ áp dụng thử nghiệm Dev Client. Android 9/release mode 1, mode 3 chưa nghiệm thu Android. Auto-resume sau pause còn `NOT_VERIFIED`.
- Reporter binary/cache/UI đã commit qua `7e9a17a`, `589fd8f`, `3301467`, `bef6c70`, `5c8bcbe`. API/guard/privacy giữ nguyên. Binary timing còn biến thiên, BottomNav Android regression `NOT_RUN`.
- Auth OTP/session/recovery hiện hành tiếp tục được giữ, với giới hạn process-death exact replay đã ghi trong nghiệp vụ và bảo mật.

### Checkpoint và backlog

| Trục | Trạng thái | Việc còn mở |
| --- | --- | --- |
| FE source/docs | `SOURCE_VERIFIED` | Tài liệu này được cập nhật theo HEAD hiện hành |
| Crew Android/HTTP performance | `NOT_MEASURED` | Cần trace cùng fixture, build và thiết bị nếu owner giao |
| Operator Android mode 2/3 | `NOT_VERIFIED` | Mode 3, peak RAM, Internet A/B và release acceptance |
| Reporter binary performance | `NOT_MEASURED` | Timing ổn định cùng mạng/thiết bị và RAM trước/sau |
| Reporter BottomNav/pinch | `NOT_RUN` | Owner kiểm tra trực tiếp trên Samsung |
| Samsung unknown object id | `NOT_VERIFIED` | Root cause chưa xác định |
| Native production/offline | `NOT_VERIFIED` | Native proof và acceptance riêng |

Các file untracked/WIP hiện có được bảo toàn. Không thêm link giả tới artifact cục bộ, không xóa worklog lịch sử và không coi source hoặc host test là Android PASS.

G10/G11/G12, RP3/RP4, Handover và BEFORE online trên Pixel cũ được giữ như evidence lịch sử/đối chiếu theo đúng checkpoint của chúng. Chúng không được nâng thành PASS cho FE HEAD `5c8bcbe` hoặc Android acceptance hiện hành.
