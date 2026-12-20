# RoadGuard B6 — BE Contract Clarification Handoff

- **Ngày:** 2026-12-20
- **Mục đích:** Xin BE xác nhận B6 còn thuộc contract hiện hành hay đã được thay thế hoàn toàn bởi Survey V2.
- **Mobile baseline:** `integration/r4` tại `caa5f18701f0e09b99095f1e93e1cb45e83ebf54`
- **BE candidate đang đối chiếu:** `develop` tại `4db6bad996e67854f971a5c4031c571eb88988ea`
- **Phạm vi:** Chỉ xác nhận contract và migration/deprecation. Không yêu cầu BE sửa code trong handoff này.

## 1. Lý do cần BE xác nhận

Mobile hiện còn một luồng Operator gọi là B6 với các khái niệm `missionId`, `legId`, `uploadTargetId`, clip MP4 và coverage theo mission/leg.

BE tại SHA `4db6bad9` hiện thể hiện rõ Survey V2 với các khái niệm `surveyTaskId`, `datasetId`, `SURVEY_VIDEO`, `TELEMETRY` và coverage theo dataset.

Mobile chưa được phép xóa B6 chỉ dựa trên việc không tìm thấy các endpoint cũ trong một SHA, vì B6 vẫn còn caller, journal, route và dữ liệu đang chờ đối soát trong app.

## 2. Bằng chứng hiện có từ Mobile

Các khu vực còn tham chiếu B6 trong Mobile:

- `app/(drone)/upload.tsx`
- `app/(drone)/request-detail.tsx`
- `app/(drone)/survey-map.tsx`
- `app/(drone)/sync.tsx`
- `src/api/droneB6Api.ts`
- `src/api/droneB6LegUpload.ts`
- `src/api/droneB6Journal.ts`
- `src/api/droneB6FileSource.ts`
- `src/api/droneStorageTransfer.ts`
- `tests/drone-b6-mobile-r4.test.cjs`
- `tests/drone-b6-ui.test.cjs`

Các thuật ngữ B6 đang được Mobile sử dụng:

- `missionId`
- `legId`
- `uploadTargetId`
- `M15`–`M19`
- `M25`–`M29`
- `DroneMissionCoverageM19`
- clip attach/replacement
- recovery journal và `UNKNOWN_OUTCOME`

## 3. Bằng chứng Survey V2 trong BE SHA 4db6bad9

BE có các nhóm operation sau:

- `GET /api/v1/me/survey-tasks`
- `GET /api/v1/survey-tasks/{taskId}`
- `GET /api/v1/survey-tasks/{taskId}/datasets`
- `POST /api/v1/survey-tasks/{taskId}/datasets`
- `GET /api/v1/datasets/{datasetId}/coverage`
- `POST /api/v1/survey-tasks/{taskId}/accept`
- `POST /api/v1/survey-tasks/{taskId}/decline`
- `POST /api/v1/survey-tasks/{taskId}/complete`

Upload purpose hiện thấy trong BE:

- `SURVEY_VIDEO`
- `TELEMETRY`

Dataset phải dùng file `VERIFIED` đúng task/project/purpose. Survey V2 sử dụng lineage theo `surveyTaskId` và `datasetId`.

## 4. Câu hỏi bắt buộc gửi BE

### A. Trạng thái tồn tại của B6

1. B6 còn là contract được hỗ trợ trong BE hiện hành không?
2. Nếu còn, endpoint/controller/DTO/service/repository chính xác là gì?
3. B6 còn được deploy trong môi trường demo/test hiện tại không?
4. B6 có SHA hoặc tag BE chính thức riêng không?
5. Các operation M15–M19 và M25–M29 còn được coi là authoritative không?

### B. Quan hệ B6 với Survey V2

6. Survey V2 có thay thế hoàn toàn B6 không?
7. `missionId`/`legId` có được phép chuyển thành `surveyTaskId` bằng adapter nào không?
8. `uploadTargetId` của B6 có tương đương `TargetId = surveyTaskId` trong Survey V2 không?
9. Có được dùng lại B6 multipart queue cho `SURVEY_VIDEO` và `TELEMETRY` không?
10. Coverage B6 theo mission/leg có còn cần giữ cho dữ liệu lịch sử không?

### C. Dữ liệu và recovery

11. Nếu B6 đã bỏ, các upload session, clip, journal và `UNKNOWN_OUTCOME` cũ phải được xử lý thế nào?
12. Mobile có được xóa B6 journal hoặc media history không?
13. Có endpoint readback hoặc migration cho clip B6 đang pending không?
14. `REPLACE_VIDEO` và bay bù có còn được hỗ trợ không?
15. B6 data có còn được dùng trong export, báo cáo hoặc audit không?

### D. Quyền và luồng Operator

16. Operator hiện tại chỉ dùng Survey V2 hay vẫn có hai loại nhiệm vụ?
17. Nếu vẫn có hai loại, BE trả trường nào để Mobile phân biệt B6 và Survey V2?
18. Nếu chỉ còn Survey V2, route Mobile nào cần chuyển hoặc đóng?
19. PM/Supervisor có còn đọc coverage B6 cũ không?
20. Có ảnh hưởng dữ liệu demo hoặc dữ liệu nghiệm thu nếu Mobile ngừng hiển thị B6 không?

## 5. BE cần trả lời theo mẫu

| Câu hỏi | Trả lời BE | Source/controller/DTO | SHA/deploy | Ghi chú migration |
|---|---|---|---|---|
| B6 còn authoritative? |  |  |  |  |
| Survey V2 thay thế B6? |  |  |  |  |
| B6 upload endpoint |  |  |  |  |
| B6 coverage endpoint |  |  |  |  |
| B6 pending data |  |  |  |  |
| Có được xóa Mobile B6? |  |  |  |  |

## 6. Tiêu chí quyết định phía Mobile

### Giữ B6

Áp dụng khi BE xác nhận B6 vẫn là luồng được hỗ trợ hoặc còn dữ liệu/runtime cần dùng.

- Giữ route và helper B6.
- Không dùng B6 cho Survey V2 nếu lineage không tương thích.
- Tách rõ B6 và Survey V2.
- Giữ journal/history và recovery.

### Deprecate có kiểm soát

Áp dụng khi BE xác nhận B6 không còn tạo nhiệm vụ mới nhưng còn dữ liệu lịch sử hoặc pending.

- Ngừng tạo route mới cho B6.
- Giữ readback/recovery tối thiểu cho dữ liệu cũ.
- Không xóa journal/media/history.
- Có thông báo deprecation và test route.

### Xóa sau migration

Chỉ áp dụng khi BE xác nhận bằng văn bản rằng:

- B6 không còn endpoint/runtime/deploy.
- Không còn dữ liệu pending cần readback.
- Không còn export/report/audit phụ thuộc B6.
- Có phương án migration hoặc retention cho dữ liệu cũ.
- Owner duyệt allowlist file được xóa.

## 7. Ràng buộc an toàn

- Không xóa B6 trước khi BE xác nhận.
- Không đổi `missionId`/`legId` thành `surveyTaskId` bằng suy đoán.
- Không xóa SQLite journal, MediaVault, upload history hoặc pending data.
- Không sửa BE từ phía Mobile.
- Không gọi mutation thật hoặc tạo dữ liệu Web trong bước xác minh này.
- Mọi kết luận phải ghi `EXPECTED` hoặc `ACTUAL` kèm source, SHA và môi trường.

## 8. Kết luận tạm thời của Mobile

Tại thời điểm tạo handoff:

- B6 chưa được chứng minh là contract BE hiện hành.
- B6 vẫn còn caller và dữ liệu liên quan trong Mobile.
- Chưa đủ bằng chứng để xóa B6.
- Survey V2 đang được tích hợp riêng theo `surveyTaskId`/`datasetId`.
- Quyết định giữ, deprecate hoặc xóa chờ BE xác nhận và đối chiếu với audit của Culi.
