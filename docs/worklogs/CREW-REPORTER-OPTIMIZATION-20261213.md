# Tối ưu ảnh, camera và hàng đợi Crew/Reporter — 13/12/2026

## Phạm vi và mốc đối chiếu

- FE Mobile `main`, mốc `0ee2bab0c855c284e7328e66b99c586d20525289`. Remote FE đã fetch tại `3b9b9692b70cbc0f422ac3c9562ba42447417da8`.
- `origin/develop` của BE đã fetch và ghim tại `d6bfe1626ce2ba1a934a32db5a8737c14b1506f0`. Đối chiếu controller, DTO và guard tại SHA này cùng hai báo cáo local trong `docs/worklogs/`, `CREW-CONTRACT-SCOPE-AUDIT-20261213.md` và `REPORTER-CONTRACT-SCOPE-AUDIT-20261213.md`.
- Reporter vẫn chụp bằng camera, một ảnh chính và tối đa một ảnh phụ cho phản ánh hoặc bổ sung. Giữ nguồn vị trí từng ảnh, các trạng thái upload/xác minh và bố cục hiện tại.
- Crew giữ NORMAL, Fast Track, Field Repair, Measure Only, quyền nộp, review và nghiệm thu. Giữ điều kiện BEFORE/AFTER, lineage, Normal Offline, Signed Offline và handover/reconciliation.

## Nhóm 1 — Lưu ảnh và kiểm tra toàn vẹn

- Ảnh Reporter mới lưu nguyên bytes trong `Paths.document/reporter-photos-v1`, theo policy `REPORTER_PRIVATE_PLAINTEXT_V1` trong nháp và ledger upload. Lượt nộp vẫn đối chiếu SHA-256 với bytes thực, kể cả khi ảnh thay đổi nhưng kích thước giữ nguyên. Nháp và ledger có ràng buộc actor, môi trường và phiên. Android manifest và data extraction rules hiện có loại trừ dữ liệu ứng dụng khỏi cloud backup và device transfer. Kiểm tra này dựa trên source Android.
- Crew chỉ bỏ bước tạo AES mới ở ảnh BEFORE của Field Discovery. `CREW_DISCOVERY_PHOTOS` là nháp riêng, gắn quyền chỉnh sửa evidence vào observation. Ảnh task có thể vào admission nên vẫn dùng vault ở cả ca online. Normal Offline, Signed Offline, admission, handover và các reference legacy tiếp tục dùng đường lưu hoặc đọc vault tương ứng.
- Vault cũ vẫn đọc và xác minh theo reference, actor, môi trường, kích thước, checksum và khóa đã có. Nháp, pending queue, journal, upload ID, ETag từng part và Idempotency-Key tiếp tục dùng dữ liệu đã ghi. Lỗi vault hoặc khóa vẫn chặn xử lý. Hàng đợi và journal tiếp tục kiểm session, đọc lại receipt và cho phép retry/resume theo trạng thái bền vững.
- Reuse kết quả checksum chỉ áp dụng cho cùng buffer đã được xác minh trong lần xử lý hiện tại. Legacy plaintext thiếu chứng cứ admission và lượt resume/poll đang `VERIFYING` của Crew vẫn kiểm tra bytes. Với readback `VERIFIED`, Crew đối chiếu session/file đã bind, version đã chốt nếu có, rồi xác nhận trạng thái, SHA-256, MIME và kích thước file. Trường hợp checkpoint admission cũ chưa đồng bộ phiên bản vẫn kiểm tra bytes. `Complete` là mốc gửi xong, `VERIFIED` cần readback từ BE.

### Số lượt đọc toàn ảnh và SHA-256 theo source

| Đường xử lý | Trước | Sau |
|---|---|---|
| Reporter lưu ảnh mới khi có native seal | 4 lượt đọc, 4 hash | 2 lượt đọc, 2 hash, kiểm nguồn và file cuối |
| Reporter nộp nháp có vault legacy | 2 lượt đọc xác thực, 4 hash | 1 lượt đọc xác thực, 1 hash |
| Crew Field Discovery lưu BEFORE từ camera khi có native seal | 1 lượt đọc JS và 1 lượt để seal, mỗi lượt có hash | 1 lượt đọc JS và 1 hash |
| Crew truyền ảnh từ vault | 1 lượt đọc xác thực, 2 hash | 1 lượt đọc xác thực, 1 hash |
| Crew chỉ readback khi BE đã `VERIFIED` và chứng cứ khớp | 1 lượt đọc toàn ảnh | 0 lượt đọc toàn ảnh |

Các số trên đếm đường xử lý của một ảnh theo mã nguồn, bỏ qua I/O nội bộ của thao tác copy và các lần retry. CPU, RAM, thời gian shutter và thời gian upload trên thiết bị chưa được đo.

## Nhóm 2 — GPS lúc chụp và preview

- Trước đây thao tác chụp có thể chờ tối đa khoảng 12 giây để lấy GPS. Reporter chụp ảnh chính và các caller Crew đã chọn dùng mẫu vị trí trong thời gian camera mở. Khi bấm chụp, camera chạy ngay. Mẫu phải có trước hoặc đúng lúc shutter, thuộc preview và phiên hiện tại, tối đa 5 giây tuổi. Mốc 5 giây là quyết định FE trong phạm vi tối ưu. Bán kính sai số do thiết bị trả về hoặc `null`.
- Reporter dùng `UNKNOWN` khi ảnh chính thiếu mẫu hợp lệ và cho ảnh phụ. Crew giữ yêu cầu proof định vị theo từng nghiệp vụ và giữ capture time, source, origin và lineage. Callback GPS sau shutter, khi mất focus, app vào nền hoặc đổi phiên không được gắn vào ảnh đang chụp.
- `reporterApi.ts` dùng file URI JPEG/PNG trong `Paths.cache` thay Base64 cho preview ảnh đã gửi. Chứng cứ riêng theo API-218 (`ReportsController.cs:61`) và nội dung công bố theo API-210 (`ReporterEvidenceController.cs:156`) vẫn dùng Axios Bearer, quyền recipient/ownership và tín hiệu hủy. Preview dùng một file private, giới hạn 20 MiB, giải phóng khi retry, rời màn hoặc kết quả trả về sau khi màn đã đóng. Preview nháp, pending và đường truy cập ảnh legacy tiếp tục dùng cơ chế sẵn có.
- Axios vẫn nhận toàn bộ phản hồi vào một buffer cho mỗi preview. App bị kết thúc đột ngột có thể để lại tệp trong vùng cache riêng do hệ điều hành quản lý.

## Nhóm 3 — Watcher Reporter

- Rà production caller, route/deep link, Zustand, AppState, auth lifecycle, test và hàng đợi. Xóa `startWatch`, `stopWatch`, `watchTick`, timer, attempt, subscription và `watching` vì không có caller khởi động. Xóa các lượt `stopWatch` chỉ phục vụ watcher đó.
- Giữ hydration, vận hành hàng đợi, retry, resume, cancellation, auth partition/reset và phục hồi pending journal. Giữ luồng đọc `VERIFIED` tại `reporterVerification` và AppState guard còn dùng tại `reporter`.
- Giữ `submitProgress`, `PhotoUploadStatus`, `photoPercentages`, `uploadPercent` và progress callback cho cả gửi phản ánh và gửi bổ sung. Người dùng vẫn thấy phần trăm từng ảnh, phần trăm tổng và trạng thái đang xác minh.

## Cơ chế bảo toàn

SHA-256, multipart, strong If-Match, storage ETag, Idempotency-Key, upload session recovery và readback `VERIFIED` tiếp tục áp dụng. Giữ SQLCipher, SecureStore, device enrollment, ECDSA, ECDH, AES-GCM handover, signed envelope, time anchor, offline admission, Signed Offline, key custody và conflict/reconciliation. Không thực hiện migration hoặc giải mã hàng loạt. Native crypto dùng chung giữ nguyên.

## Kiểm chứng và bàn giao

| Checkpoint | Kiểm thử và commit |
|---|---|
| Nhóm 1 | Targeted 132/132, typecheck và diff check đạt. `5df481ab3f68c481780abfd68441f32966b21a9b`. |
| Nhóm 2 | Targeted 211/211, typecheck và diff check đạt. `c5eb39a053d9adcf28d8fb0893d593d5d5fbadcc`. |
| Nhóm 3 | Targeted 101/101 và typecheck đạt. SHA của commit chứa worklog tra bằng `git log -1 --format=%H -- docs/worklogs/CREW-REPORTER-OPTIMIZATION-20261213.md`. |

Lượt full đầu phát hiện fixture restart admission chưa truyền callback xác minh bytes và fixture GPS dùng cách lấy mẫu cũ. Kiểm lại 99/99 ca trong suite restart admission, vault và phản hồi GPS, cùng 2/2 ca khôi phục tọa độ của bổ sung. Các ca này kiểm tra bytes trước dispatch, receipt đã nhận, vault lỗi khi `VERIFYING`, hiển thị tọa độ native và restore tọa độ khi camera đóng. Các chỉnh sửa theo kết quả regression thuộc commit chứa worklog này.

- Targeted và full regression kiểm tra logic cùng fixture Node, gồm quota camera và upload progress, ảnh/nháp legacy, gửi và bổ sung, phòng sai actor/phiên, checksum sai, file đổi nội dung, lỗi copy/đọc, multipart và recovery khi response bị mất. Lượt cuối `node --test --test-concurrency=4 tests/*.test.cjs` đạt **3.135/3.135**, 0 fail, 0 skip. `npm run typecheck`, `git diff --check` và kiểm cú pháp harness HTTP đạt.
- Android thực, native runtime, HTTP live, benchmark Android 9 và APK đều `NOT_RUN`. Do đó chưa có bằng chứng trên thiết bị về backup exclusion, độ trễ shutter, bộ nhớ hoặc tốc độ tải.
- Dung lượng trống đầu task là C `26.780.434.432` bytes và D `35.094.605.824` bytes. Sau kiểm thử là C `26.694.811.648` bytes và D `35.092.717.568` bytes. Dùng fixture, dependency và harness có sẵn. Artifact bàn giao là worklog này.
- Mốc bàn giao dự kiến là `main` ahead 7 / behind 0 so với ref FE đã fetch, index và tracked worktree sạch, giữ đủ chín mục untracked từ đầu. Đối chiếu trạng thái thực tế ở báo cáo bàn giao.
