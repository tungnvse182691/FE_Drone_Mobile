# Thử nghiệm upload song song cho Drone Operator — 13/12/2026

FE `main` dựa trên `594e10e52e806d50657bc3deab976d3718fdb7bc`, `origin/main` trùng baseline lúc bắt đầu. BE đối chiếu theo `develop` tại `d6bfe1626ce2ba1a934a32db5a8737c14b1506f0`, trùng remote khi kiểm tra. Review theo chế độ `IMPLEMENT_AND_SELF_REVIEW`.

## Luồng triển khai

- Dev Client trên Android API 30 trở lên dùng tối đa **2 PUT đồng thời** cho `SURVEY_VIDEO` đọc từ tệp MP4 thường. Hai worker đọc đúng offset/length bằng hai file handle riêng. Release, Android 9, telemetry và video vault AES dùng **1 PUT**. Với part 8 MiB, hai buffer dữ liệu chính khoảng 16 MiB. Peak RAM gồm cả native transport chưa đo.
- Mỗi worker lấy một part chưa có ACK bền vững từ cùng một upload session và kiểm quyền nhiệm vụ bằng một lần đọc mới sát lượt PUT. Hàng đợi dùng chung gộp ACK vào kết quả journal gần nhất, giữ ETag nguyên bản, sắp theo số part và chỉ cập nhật tiến độ sau khi ghi thành công. Journal schema vẫn ở v1.
- Pause hoặc lỗi chặn part mới. Những PUT đang chạy được chờ đến kết quả hoặc timeout, và ACK hợp lệ được lưu khi actor, session và quyền vẫn phù hợp. Khóa của upload gắn với môi trường, actor và nhiệm vụ, giữ đến khi các worker và journal đã xử lý xong, kể cả khi actor đó đăng nhập lại. Khi mở lại, FE đọc trạng thái server, dùng cùng upload ID và khôi phục các part thiếu ACK theo luồng hiện hành.
- URL phát hành theo đúng số part và idempotency key đã lưu. Hai worker dùng chung hàng đợi gia hạn, kiểm lại hạn ở bên trong hàng đợi và chỉ tăng generation khi API-236 trả bằng chứng hết hạn kèm `renewalAllowed`. Lỗi hoặc timeout PUT được lưu theo luồng `part_transport_unknown`; lượt này không tự gửi lại PUT.
- Một coordinator đợi đủ ACK bền vững, kiểm số part và tổng byte, đọc version session rồi lưu `Complete` với danh sách đã sắp, SHA-256 và `If-Match`. Recovery từ `VERIFY_PENDING` hoặc `VERIFIED` chỉ đọc lại. App đợi `VERIFIED` và kiểm FileId, checksum, MIME, size và version metadata trước luồng nộp dataset. Multipart gửi range từ MP4 đã chọn, bảo toàn bytes và GPS nhúng trong clip.

[Điều phối và journal](../../src/api/droneDatasetWorkflow.ts) · [Đọc range](../../src/api/droneLocalFiles.ts) · [BE ký theo part](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/d6bfe1626ce2ba1a934a32db5a8737c14b1506f0/RoadGuardSystem.Repositories/Implementations/Storage/MinioUploadObjectStorage.cs#L143-L170) · [BE kiểm Complete](https://github.com/HoangAnhVu2207/RoadGuardSystem/blob/d6bfe1626ce2ba1a934a32db5a8737c14b1506f0/RoadGuardSystem.Repositories/Implementations/Files/UploadPersistenceService.cs#L455-L486)

## Kiểm chứng

- Windows x64, Node `v22.15.1`. Targeted `node --test tests/package6-drone-journal.test.cjs tests/package6-drone-files.test.cjs tests/package6-drone-recovery-ui.test.cjs tests/package6-drone-dataset-replay.test.cjs tests/master-drone-contract.test.cjs` đạt 180/180. Có kiểm liên tiếp hai ACK lệch thứ tự, một PUT lỗi trong khi lượt kia đang chạy, pause, journal write fail, hai worker gặp URL hết hạn, nguồn thay đổi, đổi session/actor, thu hồi phân công, mất phản hồi Complete, reopen SQLite với ACK rời và fallback AES/Android 9.
- Full regression `node --test --test-concurrency=4 tests/*.test.cjs` đạt 3150/3150, 0 fail, 0 skipped. `npm run typecheck` và `git diff --check` đạt. Fixture tạm dùng runner hiện có để dọn đúng thư mục theo từng lượt.
- Samsung Note20 `RF8N81002TD` được ADB nhận ở trạng thái `device`, Android API 33. Dev Client `com.hoanghai.roadguard.dev` đã cài, reverse `8081` hoạt động, Metro trả `packager-status:running` và cửa sổ scrcpy phản hồi.
- Android upload thực tế, băng thông A/B và peak RAM native: **NOT_RUN**, chờ Owner trực tiếp chọn clip và gửi. Kết quả Node xác minh logic và journal SQLite; kết nối ADB chỉ xác minh thiết bị sẵn sàng.

## Owner chạy thử trên Note20

1. Mở RoadGuard Dev Client đang kết nối Metro. Nếu cần lấy bundle mới, chọn **Reload** từ Dev Menu trước khi bắt đầu upload.
2. Mở PowerShell thu log, rồi chọn clip và gửi từ nhiệm vụ QA có quyền. Dùng phiên QA riêng cho từng lượt để đo PUT thực sự. Mốc tham chiếu của clip 38,3 MB là khoảng **95 giây truyền** và **25 giây từ Complete đến VERIFIED**. Mục tiêu của thử nghiệm là **76 giây truyền hoặc thấp hơn** ở mạng và clip tương đương. So riêng `uploadWallMs` giữa hai mode và giữ `completeToVerifiedMs` thành một số đo khác.
3. Để đối chứng mode `1`, đổi giá trị `DEV_OPERATOR_VIDEO_PART_WORKERS` trong `src/api/droneDatasetWorkflow.ts` từ `2` thành `1`, rồi reload từ Metro sau khi lượt trước đã kết thúc. Đổi lại `2` và reload để chạy mode song song. `concurrency` trong log cho biết mode của lượt đã chạy.

```powershell
& 'D:\tools\scrcpy\scrcpy-win64-v5.0.1\adb.exe' -s RF8N81002TD logcat -T 1 -s ReactNativeJS:I '*:S' |
  Select-String '\[OperatorTransfer\]'
```

Log dev có số part, bytes, thời gian đọc/PUT/lưu ACK và số PUT đồng thời tại lúc phát lệnh. Dòng tổng ghi `uploadWallMs`, `peakInFlightPuts`, `acknowledgedBytes`, `newAcknowledgedBytes`, `throughputMBps`, `putFailures`, `automaticPutRetries`, `urlRenewals` và cờ resume. Tốc độ lấy số byte mới có ACK bền vững chia cho thời gian thực của lượt, kể cả khi PUT chồng lấn. Không in ETag, signed URL, token, tọa độ hay nội dung video.

Số đo mạng đối chứng được lưu trong worklog local `OPERATOR-UPLOAD-NETWORK-BENCHMARK-20261213.md`.
