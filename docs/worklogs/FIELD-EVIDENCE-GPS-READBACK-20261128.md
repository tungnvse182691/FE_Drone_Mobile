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
