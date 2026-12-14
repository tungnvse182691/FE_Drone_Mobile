# Chỉ mục nguồn BE · 14/12/2026

**Bàn giao R4 (mới nhất · 14/12/2026 · B0–B5 & mock B6)** đặt tại `r4/` (nhánh BE `anh`, HEAD `add85b31`, nền R3 + B5 `BE_LOCAL_B5` + B6 `MOCK_ONLY_B6`). Mobile có **33 operations, 19 màn, 45 kịch bản** (`H-M01`–`H-M05`, 5 `designChecks`). Thay thế `b3-b4-r3/` cho dựng màn, mock, adapter và kiểm thử Mobile. Điểm mới nổi bật của R4:
- **Crew (`BE_LOCAL_B5` tại M05/M07/M08/M10):** mỗi bộ ảnh Crew (before/after/khảo sát/xác minh) đúng **3–5 ảnh** (dừng thêm ở 5, cho thay ảnh mờ trước nộp, chặn ảnh thứ 6 `photo_set_incomplete`); M07 tách rạch ròi xác minh `FIELD` (`outcome`) và `NORMAL` (`round` + `verificationTargetId` từ `pointId` M05, cấm trộn); M08 đọc cả `pendingDefectIds` & `pendingVerificationTargetIds`; M10 chỉ nộp `requiredResultIds` vòng hiện hành; thể tích ổ gà nhỏ tính bằng tích nguyên `lengthMm × widthMm × depthMm / 1_000_000_000` gửi đủ **9 chữ số thập phân** (`0.001800000` m³).
- **Reporter (`R3_BASELINE`):** M11 1 Report = 1 lỗi = 1 GPS tại `evidence[0]` (`CAPTURE`, `0–60 m`; `60.0001 m` trả `400`); M12 `routingStatus` chỉ gồm `UNASSIGNED | ASSIGNED`, tiến độ và yêu cầu bổ sung đọc từ M13 (chỉ cập nhật khi PM công bố qua W45); M14 trả lời W09 bằng ảnh đầu `CAPTURE` mới (`0–60 m`) + `If-Match` M12, chặn `409` sau W08.
- **Drone Operator (`MOCK_ONLY_B6` tại M15–M19, M32 · ca 9 km `H-M05`):** dùng `route.centerline`, `route.sections[]`, `route.geometryVersion` và `legs[]` từ M16; **vẽ hai mép đường mở** (đúng 2 `LineString`/`Polyline`, không fill, không đóng vòng, dịch mỗi bên `widthM / 2` gồm 1,5 m / 2 m / 2,5 m theo 3 đoạn 0–2.600 / 2.600–3.400 / 3.400–9.000 m, làm nổi đúng khoảng `fromM–toM` của chặng chọn); dẫn đường tới điểm tim tại `fromM` (chỉ UI, không có trường điểm tiếp cận); M18 gắn 1 clip hiện hành mỗi `legId` kèm `geometryVersion` + ETag nhiệm vụ.

**Nền RC4.1** có `x-contract-revision = RC4.1-PROPOSED`. Đọc [GET-RC4.1](rc4.1/GET-RC4.1.md) trước [00-READ-ME](rc4.1/00-READ-ME.md). Tên họ RG-1214-RC4 và version 4.0.0-rc.4 vẫn xuất hiện trong bản này. [OpenAPI tham chiếu tại 355e70da](rc4.1/REFERENCE/openapi.be-355e70da.yaml) là ảnh chụp lịch sử của BE.

**Bổ sung B3/B4 R3 (lưu truy vết)** có `x-contract-revision = B3-B4-20261214-R3` (`4.1.0-b4-draft.3`, ngày 14/12/2026) đặt tại `b3-b4-r3/` (và `b3-b4/` bản `DRAFT1`). Không coi thời gian sửa file hay operationId trùng là bằng chứng đã triển khai. Nếu nhiệm vụ yêu cầu riêng RC4.1, chỉ dùng hàng RC4.1 của đúng client.

| Nhóm | Cách đọc |
| --- | --- |
| **R4 Mobile (mới nhất · B0–B5 + mock B6)** | [README](r4/README.md) · [SHARED-RULES](r4/SHARED-RULES.md) · [CODEX-START](r4/MOBILE/CODEX-START.md) → [MOBILE.md](r4/MOBILE/MOBILE.md) → [API index](r4/MOBILE/API-INDEX.md) → [OpenAPI](r4/MOBILE/openapi.yaml) → [Luồng](r4/MOBILE/ui-flow.yaml) → [Ca thử](r4/MOBILE/test-cases.json) · [Capture v3](r4/MOBILE/crew-task-capture-v3.json) · [VERIFICATION](r4/VERIFICATION.md) |
| RC4.1 Mobile | [Bắt đầu](rc4.1/MOBILE/CODEX-START.md) · [OpenAPI](rc4.1/MOBILE/openapi.yaml) · [Luồng](rc4.1/MOBILE/ui-flow.yaml) · [Ca thử](rc4.1/MOBILE/test-cases.json) |
| B3/B4 R3 Mobile (lưu truy vết) | [MOBILE.md](b3-b4-r3/MOBILE/MOBILE.md) → [API index](b3-b4-r3/MOBILE/API-INDEX.md) → [OpenAPI](b3-b4-r3/MOBILE/openapi.yaml) → [Luồng](b3-b4-r3/MOBILE/ui-flow.yaml) → [Ca thử](b3-b4-r3/MOBILE/test-cases.json) · [Fixture capture v3](b3-b4-r3/MOBILE/crew-task-capture-v3.json) |
| B3/B4 DRAFT1 Mobile (lưu truy vết) | [MOBILE.md](b3-b4/MOBILE/MOBILE.md) → [API index](b3-b4/MOBILE/API-INDEX.md) → [OpenAPI](b3-b4/MOBILE/openapi.yaml) → [Luồng](b3-b4/MOBILE/ui-flow.yaml) → [Ca thử](b3-b4/MOBILE/test-cases.json) |
| RC4.1 Web | [Bắt đầu](rc4.1/WEB/CODEX-START.md) · [OpenAPI](rc4.1/WEB/openapi.yaml) · [Luồng](rc4.1/WEB/ui-flow.yaml) · [Ca thử](rc4.1/WEB/test-cases.json) |
| B3/B4 R3 Web (mới nhất) | [WEB.md](b3-b4-r3/WEB/WEB.md) → [API index](b3-b4-r3/WEB/API-INDEX.md) → [OpenAPI](b3-b4-r3/WEB/openapi.yaml) → [Luồng](b3-b4-r3/WEB/ui-flow.yaml) → [Ca thử](b3-b4-r3/WEB/test-cases.json) |
| B3/B4 DRAFT1 Web (lưu truy vết) | [WEB.md](b3-b4/WEB/WEB.md) → [API index](b3-b4/WEB/API-INDEX.md) → [OpenAPI](b3-b4/WEB/openapi.yaml) → [Luồng](b3-b4/WEB/ui-flow.yaml) → [Ca thử](b3-b4/WEB/test-cases.json) |
| BE và QA | [Đặc tả](rc4.1/01-BE-SPEC.md) · [B1](rc4.1/RC4-BE-B1.md) · [Đối chiếu](rc4.1/06-REVIEW.md) · [Acceptance](rc4.1/05-ACCEPTANCE.json) |
| Docs | [RC4.1](rc4.1/04-DOCS.md) → [Thay đổi B3/B4 R3](b3-b4-r3/DOCS.md) · [Rà soát HD14622](review/RoadGuard-HD14622-RC4.1-20261214.md) |

## Khi BE bổ sung phiên bản

1. Đặt nguyên thư mục mới bên cạnh `rc4.1/` và `b3-b4/`. Giữ nguyên cấu trúc nội bộ và tách Web với Mobile. Cập nhật chỉ mục này bằng đường dẫn tương đối, ngày, revision, SHA nếu có, client và phần được thay thế.
2. So từng operationId theo method, path, vai trò, trường bắt buộc, quyền, ETag, replay, lỗi, đọc lại và ca thử. Ghi màn bị ảnh hưởng. Dùng OpenAPI, ui-flow và test cùng bản. Không ghép hai file cùng tên bằng ghi đè.
3. Khi triển khai thật, kiểm source BE tại SHA được giao, xác nhận môi trường và phạm vi đã bật. Có xung đột thì ghi rõ hai nguồn, khóa riêng thao tác chưa rõ và tiếp tục phần độc lập. Không tự biến đề xuất hoặc kết quả mock thành xác nhận API thật.
