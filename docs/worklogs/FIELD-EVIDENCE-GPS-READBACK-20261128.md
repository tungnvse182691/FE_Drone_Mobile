# Field evidence GPS và API-096 — 28–29/11/2026

Phạm vi `IMPLEMENT_AND_SELF_REVIEW`: đồng bộ BE/Docker sandbox và tích hợp GPS theo ảnh Crew, signed FIELD/REPAIR và hồ sơ theo revision. FE bắt đầu từ `b06d87a` trên `main`, tracking `origin/main` tại `f568a5d`. Contract đã đọc tại `d800e358afba00ed8db2be2975eda246af9c7b0f`, `deploy/fe-handoff/FIELD-EVIDENCE-GPS-READBACK.md`. Bằng chứng cục bộ nằm trong `.cache/field-gps-readback/`.

## BE và Docker

| Hạng mục | Trước | Sau |
|---|---|---|
| BE local `develop` | `447093d` | `a0494d9f73cff9c26d9848fb7eb9f45f9f63c84` |
| BE `origin/develop` | Contract pin `d800e35` | `b6d5694fec9c3e79da6a5cd69650487a1f761800` |
| BE `origin/deploy` | `dd64412` | `dd64412` |
| Docker API | `develop-447093d` | `develop-2c17e79` |
| Sandbox | `roadguard-crew-sandbox`, API `18181` | Cùng project, port và 15 Compose files |

Merge local `2c17e79` tích hợp upstream `628b24d` và là source của API đang chạy. Merge `a0494d9` tích hợp `b6d5694`. Delta sau rollout chỉ gồm `deploy/development/CI-API-IDENTITY-RECONCILIATION.md` và `tests/CI/api-lanes.json`, vì vậy tái dùng image đã nghiệm thu. Image digest `sha256:38212ac8e5920a8a30afcdfaf69b5d4ec5b9ddfae9b1572a46ab3fef3da75091`. Giữ ba operator seed artifacts untracked và AI gitlink `308f0dcb4e7e77aa17b1b09f911c72c48350f6e3`.

- `before.json` và `after.json` xác nhận volume, cấu hình và fixture được bảo toàn khi thay container API. SQL giữ 20 migrations, bản cuối `20261128023637_SurveyWarrantySchedule`. Không có migration mới trong delta rollout.
- `backup.json` ghi `RESTORE VERIFYONLY WITH CHECKSUM` đạt cho backup 118.620.160 bytes tại `/var/opt/mssql/backup/crew-before-2c17e79-20261128T161012Z.bak`. Khi cần rollback runtime, dùng đúng Compose chain và image `develop-447093d`, chỉ thay API. Schema ở cùng mức migration. Không thực hiện restore bằng backup trên dữ liệu đang chạy.
- Container API healthy, HTTP health và OpenAPI 200. `GET /ready` trên cổng API trả 404. SQL health đạt, MinIO live/ready và Mailpit readiness trả 200. Live OpenAPI có 278 paths, API-095 khai `evidence[].coordinates`, API-096 có `locationProof` và `evidenceReferences`. Auth và GET trên fixture hiện có đạt cho Crew, Operator và Reporter.
- Dev Client hiện có trên `emulator-5554`, Pixel 6 Pro, Android 14. Metro dùng 8081, ADB reverse 8081 và 18181. Giữ APK, app data và native acceptance gate.

## Mobile và API-096

- `04b9c40` — lấy GPS của từng ảnh, kiểm cặp WGS84, giữ số 0 và bỏ thuộc tính `coordinates` khi thiếu. GPS nằm trong declaration trước khi ký. Không thêm file ID cấp sau vào core đã ký. Ảnh chọn từ máy chỉ lấy GPS gốc nếu có. Khi dịch vụ vị trí tắt, camera Crew vẫn chụp được và lưu ảnh thiếu GPS. Kiểm xem ảnh với file đã xác minh và checksum đi cùng revision.
- `acd351e` — đọc đúng `submissionId`, nối reference bằng `captureOriginId` và đối chiếu checksum trước khi tải bằng route hiện hành. Bản đã gửi hiển thị nguồn GPS từng ảnh và trạng thái thiếu GPS. Lý trình hiển thị theo mét. HTTP 409 `field_submission_snapshot_inconsistent` báo cần đối soát và giữ lệnh đã lưu.

## Nghiệm thu GPS với nhiệm vụ QA mới

| Ca | Quan sát và evidence |
|---|---|
| Chụp trực tiếp và gửi FIELD | PM tạo nhiệm vụ `QA-GPS-20261128` qua HTTP 201 (`39113fa3-f426-437c-8b03-4bc0a61b1749`). Crew nhận, bắt đầu, chụp và gửi trên Android. API-096 GET 200 cho revision 1 `0ad1cda4-140f-4ec1-8dac-aab7e49bc509`. Hai ảnh có `CAPTURE`, độ chính xác 5 m và hai `acquiredAt` riêng. Ảnh thứ ba được chụp khi tắt Location, GET trả `coordinates: null` và modal báo thiếu GPS. Location được bật lại. Cả 3 references khớp capture ID và có file ID. Đã mở ảnh tải từ BE. `android-new-api096-readback.jsonl`, `android-new-camera-two-captures.png`, `android-new-server-photo-download.png`, `android-new-server-photo-no-gps.png`. |
| Bổ sung và xem lịch sử | PM gửi SUPPLEMENT HTTP 201. Crew chụp thêm một ảnh và gửi revision 2 `3e59449a-b93f-43b1-8b1d-917f745bbd2b` từ Android. GET 200 cho cả hai bản. Revision 1 có 3 ảnh và `POSITION_CHECKLIST` 50 m. Revision 2 trỏ revision 1, giữ nguyên GPS/thiếu GPS của 3 ảnh cũ, thêm ảnh có GPS và lưu 55 m. Android mở **Xem lần gửi trước** đúng bản 50 m. Back quay về bản 55 m. `android-new-supplement-readback.jsonl`, `android-new-supplement-revision1.png`, `android-new-supplement-revision2.png`. |
| Chụp và ký khi mất mạng | PM tạo nhiệm vụ `QA-GPS-OFFLINE-20261128` (`f0315c6c-8e74-437e-8548-9776cf47a62b`). Tải snapshot chính thức. Bật chế độ máy bay và ngắt ADB reverse API, nhận/bắt đầu offline, chụp ảnh GPS và lưu số đo, ký từ bản nháp. Sau khi phục hồi kết nối, gửi qua Đồng bộ, hàng đợi báo máy chủ đã xác nhận đầy đủ. GET revision `78ee52b8-acc7-42a3-a701-a77107f88eab` trả GPS của ảnh, reference có offline admission. GET evidence 200 `VERIFIED`, file ID và checksum khớp reference. GET origin của FIELD_START trả `COMMITTED`, `durableAcknowledgment: true`. Android hiển thị nguồn **Thiết bị ghi khi chụp** trên ảnh đã gửi. `android-new-offline-readback.jsonl`, `android-new-offline-file-receipt.json`, `android-new-offline-queue-confirmed.png`, `android-new-offline-photo-gps.png`. |
| Mất phản hồi sau khi BE lưu | PM tạo mới `QA-GPS-LOSS-20261129` (`edd20ee2-49d8-43f0-80d7-82e1e2649a11`) qua HTTP 201. Crew nhận và bắt đầu trên Android, chụp hai ảnh mới cho lần 1, rồi chụp ảnh thứ ba khi bổ sung. Relay cục bộ ngắt phản hồi `201` của API-095 sau khi BE lưu lần 2. Android giữ lệnh ở trạng thái chưa xác nhận. Bấm **Kiểm tra lần gửi → Xác nhận gửi lại** nhận `200` cho cùng submission `b04eb4c9-7573-43cc-9027-206ac27ab755`, revision 2. Hai lần gửi có cùng SHA-256 của body, origin, Idempotency-Key và If-Match. GET API-096 sau replay vẫn có đúng hai ảnh ở lần 1 (52 m), ba ảnh ở lần 2 (54 m), các reference khớp `captureOriginId`. Android hiển thị ảnh thứ ba có nguồn **Thiết bị ghi khi chụp**, sai số 5 m. Đã khôi phục ADB reverse trực tiếp `18181 → 18181`. Bằng chứng `android-loss-20261129-attempts.jsonl`, `android-loss-20261129-after-replay.jsonl`, `android-loss-20261129-camera.png`, `android-loss-20261129-pending.png` và `android-loss-20261129-replay-gps.png`. |

TypeScript exit 0. Targeted GPS/readback/UI 44/44 qua `node --test tests/crew-field-gps-readback.test.cjs tests/crew-photo-gps.test.cjs tests/crew-field-instrument-edit.test.cjs tests/crew-field-ux-01.test.cjs`. Full `node --test --test-concurrency=4 tests/*.test.cjs` đạt 2.484/2.484, 0 fail/skipped, log `full-regression-gps-camera-final.log`. Oracle .NET 8 đạt 24/24 cho các vector đã chạy, gồm byte/hash/signature của FIELD/REPAIR. `git diff --check` đạt. Quét diff theo từng nhóm theo tiêu chí private key, bearer, signed URL, credential literal và icon ngoài chuẩn.

Kiểm lại trước checkpoint test/evidence bằng `node --test tests/crew-field-gps-readback.test.cjs tests/crew-photo-gps.test.cjs tests/c10a.test.cjs` đạt 48/48, không skip. `tsc --noEmit` và `git diff --check` trả 0. Runtime FE vẫn tại `acd351e` khi chạy Android. Dung lượng khi kết thúc phép thử là C: 5,45 GiB và D: 4,80 GiB.

Sau replay, PM gọi GET `/field-inspection-tasks/{taskId}/history` nhận `200`. `details.submissions` có đúng hai dòng, revision 1 và revision 2, xác nhận lần gửi lại không tạo hồ sơ thứ ba. Evidence `android-loss-20261129-pm-history.json`.

### Giới hạn nghiệm thu

- Emulator đứng tại một vị trí. Hai ảnh thực có metadata và timestamp riêng nhưng cùng cặp tọa độ. Ca hai vị trí khác nhau đã có test logic, chưa chạy với ảnh thực. Không bơm vị trí giả để đạt ca.
- Giữ ảnh và GPS của revision cha đã đạt ở ca supplement. BEFORE reuse giữa nghiệp vụ nguồn và nhiệm vụ đích, NORMAL/FAST TRACK và signed REPAIR chưa nghiệm thu với ảnh GPS mới trên Android. Bằng chứng trước đây không được dùng để xác nhận phần GPS mới.
- Golden payload cũ đã được kiểm theo byte/hash/signature. Chưa replay payload legacy trên Android trong checkpoint này. Native gate production giữ `false`.
