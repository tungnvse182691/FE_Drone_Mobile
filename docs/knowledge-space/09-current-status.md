# 09. Trạng thái hiện tại và việc còn mở

> Cập nhật 04/12/2026 theo [baseline](00-README.md#1-baseline-và-authority). [08](08-testing-and-acceptance.md) là nguồn tập trung kết quả kiểm chứng; bảng dưới không nâng implementation thành acceptance. **NATIVE_ACCEPTANCE_VERIFIED=false**.

## 1. Phần đã có trên main

| Hạng mục | Trạng thái đúng phạm vi |
| --- | --- |
| Auth/Reporter OTP và recovery | Source 96bc819/b7a3000 đã có authoritative expiry/cooldown, status/code và đăng ký lại expired Pending, phân vai reset Reporter/internal. Local HTTP/Mailpit/Pixel đã kiểm các ca tại 08; Gmail Ubuntu chưa xác minh. Không còn backlog “BE chưa có expiry”. |
| FastTrack unit closeout ff7458f | Giữ ngưỡng/unit gốc PM/API-146, số đo mới ưu tiên policy, không đổi nháp cũ âm thầm; Area/DepressionDepth. Không mở lại như thiếu implementation. |
| Terrain Reporter/Crew/Operator | Source các nhóm UI đã xuất bản, giữ logic/API và Android 9 fixes; e67d081 là follow-up hai CTA Operator. Acceptance theo từng màn/cấu hình ở 08, chưa phải toàn thiết bị. |
| Crew signed offline | NORMAL closeout/Time Anchor và MeasureOnly d8bfaf5 có ca HTTP/Android giới hạn QA. Ba FIELD origin COMMITTED/durable ACK không phải PM acceptance. LOCATION_UNKNOWN vẫn là thiếu proof, không phải sync failure. |
| Vị trí quan sát 022c3d4 | Đã bỏ “Chưa xác định” khỏi lựa chọn. Dữ liệu UNKNOWN/null lịch sử vẫn được xử lý; không xóa hồ sơ cũ hoặc tự chọn thay người dùng. |
| Operator video-only/offline | Có eligible drones, cancel/retry/readback, nháp/cached task/manual resume và ca synthetic nhỏ; không dùng signed Crew API-130 hoặc claim background auto-sync. |
| OPPO pre-Terrain ARM64 | Đã có standalone và smoke font/icon, login ba role, session/local SQLCipher, reconnect. Ghi “chưa có ARM64/chưa kiểm SQLCipher trên OPPO” đã lỗi thời; Terrain và production signer vẫn cần nghiệm thu riêng. |

Đây là tóm tắt capability và checkpoint, không thay kết quả full regression hoặc mở gate native. Actor Web PM/Supervisor vẫn ngoài Mobile; mọi mutation theo server authority, assignment và phiên hiện hành.

## 2. WIP được bảo toàn, chưa xuất bản

| WIP tại thời điểm cập nhật | Phạm vi và cách xử lý |
| --- | --- |
| **Cinematic Login** | Tracked `app/(auth)/index.tsx`, `tests/helpers/roadfe-screen.cjs`, `tests/login-ui01.test.cjs`, `tests/package45-auth.test.cjs`; untracked `assets/login/`, `src/components/login/`, `tests/cinematic-login.test.cjs`. Không gộp vào commit docs hoặc coi preview Metro là source đã publish. Hoàn thiện/kiểm/commit riêng khi được owner giao. |
| **Artifacts ngoài phạm vi** | Cache, media/build/rollback, crash logs và worklog handoff untracked được bảo toàn. Không stage, đổi tên hoặc cleanup trong task docs; không suy ownership từ trạng thái Git. |

Kiểm tra ngày 04/12/2026: `modules/roadguard-offline-crypto/ios/` là thư mục rỗng, không có file tracked, untracked hoặc ignored; không có căn cứ ghi nhận iOS WIP từ đường dẫn này. Thư mục và source native được giữ nguyên; nhận định này không chứng minh iOS implementation/acceptance.

Danh sách này là snapshot, không phải lệnh sửa/xóa. Không đưa RF-03 hoặc Android 9 host probe cũ trở lại WIP hiện hành khi source/evidence đã đi tiếp. Không lưu credentials hoặc serial thiết bị trong inventory.

## 3. Backlog và gate thực sự còn mở

| Hạng mục | Trạng thái/điều còn thiếu | Bước tiếp theo khi được giao |
| --- | --- | --- |
| **Regression chưa xanh** | Full gần nhất 2638 tests / 2605 PASS / 33 FAIL; 28 lỗi Operator được focused 100/100 xác nhận sau sửa test. Năm failure Crew/Login còn biết đến; không có full run mới. | Xử lý assertion Crew, logo Login và ba ca resolver cùng checkpoint có liên quan. Giữ assertions nghiệp vụ; không chạy lại full chỉ để tạo commit. Chi tiết file/line ở 08. |
| **Terrain OPPO/iPhone** | Pixel 411dp/fontScale 1.0 và 360dp/fontScale 1.15, 320dp/fontScale 1.3 chỉ là emulator Android 14 evidence. Physical Android 9/iPhone mới `NOT_RUN`. | So cùng role/màn/trạng thái trên native build phù hợp, đo font/display/safe-area thật khi owner cấp quyền. Giữ Roboto/MaterialIcons, 48dp touch và font scaling. |
| **Native signed offline production** | `NATIVE_ACCEPTANCE_VERIFIED=false`; QA/software signer không thay hardware/key custody/BE interop/restart trên target thật. API 28 hiện fail closed gửi signed offline. | Nghiệm thu riêng production key lifecycle/custody, interop và recovery; không hạ gate hoặc tự đổi provider/native config trong task UI/docs. |
| **Operator video lớn và gián đoạn upload** | Synthetic 7.915 byte và playback 2 giây không chứng minh video DJI 4K lớn, ngắt giữa part, mọi cold-start state hoặc background auto-sync. Terrain demo 08/15/16/17 và LocalTasks runtime còn thiếu. | Dùng fixture riêng được duyệt và đọc upload/dataset receipt; giữ body/key/version, actor/session/environment, hashing/encryption và recovery. Không tạo trạng thái giả để chụp ảnh. |
| **Video chuẩn bị local 17 phút** | Owner phản ánh, root cause `NOT_VERIFIED`; chưa có đo từng giai đoạn copy/hash/Vault/metadata. | Đo trên file/thiết bị được cấp, phân biệt preparation và network upload trước kết luận. Không bỏ checksum/encryption/security để làm nhanh bề ngoài. |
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

1. Owner chọn checkpoint tiếp theo: hoàn tất Cinematic Login WIP và các regression liên quan, hoặc ưu tiên lỗi có tác động thực tế được xác minh. Commit theo đơn vị hoàn chỉnh, không lẫn docs/WIP.
2. Đánh giá BE delta theo actor/runtime contract; tách điều tra Gmail/deploy và hai vấn đề hiệu năng chưa có root cause. Chỉ thực thi trong phạm vi được duyệt.
3. Khi có build/phần cứng và tài nguyên phù hợp, nghiệm thu Terrain đa thiết bị, upload lớn/recovery và gate native riêng; bổ sung evidence đúng SHA/môi trường.

Thứ tự này để owner quyết định, không tự mở task/build/push. Task Knowledge Space chỉ cập nhật 10 tài liệu và tạo một commit local để senior review; không sửa app, tests, BE/Web, Docker/Metro hoặc thao tác thiết bị.
