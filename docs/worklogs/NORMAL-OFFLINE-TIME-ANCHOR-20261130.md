# NORMAL Offline và Server Time Anchor — 30/11/2026

## Đồng bộ Backend và Docker

- BE `develop` từ `050318b` merge lên `784390b5c526af3d11bd73d83755374217ec0137`, chứa upstream `204180b01ad75e7d63de86071c08f9f201c16a2c`. Chỉ thay API sandbox bằng image `roadguard-crew-sandbox-api:develop-784390b`.
- Health, Swagger, MinIO và Mailpit HTTP 200, SQL probe PASS. Có 20 migration trước và sau, không pending, migration cuối `20261128023637_SurveyWarrantySchedule`. Fingerprint 11 bảng khớp. SQL, MinIO, Mailpit giữ container và mount.
- Backup hiện có `crew-before-050318b-20261130T064432Z.bak` đã qua `RESTORE VERIFYONLY WITH CHECKSUM`. Restore drill `NOT_RUN`. Giữ image rollback `develop-050318b`.
- Evidence nằm trong `.cache/normal-offline-time-anchor-20261130/`. Docker đang dùng `compose.api.yaml` tại đây.

## Hồ sơ NORMAL Offline cũ

- Task `38547d1f-178d-488f-b475-aea80cd24365`, attempt `605d48c7-fc4d-40f7-b524-88c25e07077c`, submission `805e2812-73c2-483d-9d44-39287264f8c7` revision 1. PM GET item/history và submission đều HTTP 200. Preflight `eligible=true`, `missingReasons=[]`. START và FINISH gốc đều `COMMITTED` có durable ACK, giờ gốc `UNCERTAIN/null`, assessment `METADATA_MISSING`.
- PM tải cả hai JPEG qua API chính thức, HTTP 200, SHA-256 khớp file VERIFIED và submission. AFTER `ce466557-398d-4080-94e0-6a693306add3` có 27.482 byte, GPS CAPTURE sai số 5 m. Hồ sơ có độ sâu 5 cm và lý trình 90 m.
- PM ACCEPT HTTP 201 với `NORMAL_OFFLINE_EVIDENCE_V1`, review `00c7596b-36e2-496d-98b7-ddb1c45df3c7`. Item `Reviewed`, quyết định trỏ đúng attempt/submission; `originalTimeVerified=false`. Nghĩa vụ còn mở ở bước này.
- Supervisor final HTTP 201, decision `00d8e5d9-18a6-453c-8a3d-c2137b20356f`. Item `Confirmed`, nghĩa vụ `3990cb98-730d-48ea-877f-af682e31bfae` được resolve theo quyết định này. GET item giữ đúng một attempt, thời gian và nguồn START/FINISH giữ nguyên. Không gửi lại signed operation, submission hoặc upload.
- Android API 34 với Dev Client hiện hành và Docker thật hiển thị lần lượt “Đã gửi hồ sơ”, “Hồ sơ đã được chấp nhận”, rồi “Đã nghiệm thu” sau force-stop, kết nối lại Metro và mở hồ sơ. Thời gian khai báo và giờ tiếp nhận tách riêng, giờ gốc vẫn chưa xác minh. Evidence `normal-submitted.png`, `normal-reviewed.png`, `normal-confirmed.png`. Màn closeout không hiển thị hành động START/FINISH hoặc retry cho hồ sơ đã nghiệm thu.
- TypeScript PASS, targeted Crew 20/20 PASS sau khi bổ sung component boundary vào screen harness, `git diff --check` PASS.
