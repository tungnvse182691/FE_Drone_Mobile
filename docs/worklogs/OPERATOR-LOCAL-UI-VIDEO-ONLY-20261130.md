# Operator — nháp ngoại tuyến và video MP4

## Phạm vi và authority

- Mode: IMPLEMENT_AND_SELF_REVIEW; baseline `151a9da`, nhánh `main`.
- Owner yêu cầu chỉnh danh sách nhiệm vụ đã tải, nháp khảo sát, chọn ngày/giờ thay nhập tay và bỏ chọn/upload SRT ở form mới.
- Không sửa BE/Web, không tạo fixture hay nộp bộ dữ liệu thử. Không push.
- BE local/Docker đã đối chiếu: `57f5e284ce8b38fb036c92e909b99d10fdc4c376`. Remote `b969cf4` không đổi contract dataset liên quan.
- `SubmitDatasetRequestDto.cs` vẫn có `TelemetryFileIds` non-null nhưng cho phép danh sách rỗng; `DatasetPairDto.TelemetryFileId` nullable. BE hỗ trợ video không kèm telemetry; không kết luận BE đã xóa field khỏi contract.

## Thay đổi

- `src/components/OperatorLocalTasks.tsx`: loại khảo sát là tiêu đề; mã ngắn, phạm vi, thời gian tải và trạng thái có thứ bậc. Nháp chia gói công việc/tệp/thời gian, giữ safe area và dock lưu. Tái dùng `RecordingDateTimeField`.
- Nút cuối danh sách "Quay lại kết nối": nền xanh đậm, chữ trắng, icon Wi-Fi, cao tối thiểu 52 và bo góc theo token. Giữ nguyên `onClose`; Android đã bấm về đúng màn khôi phục kết nối, rồi "Thử lại" về Trang chủ Operator khi API được kết nối lại.
- `src/components/drone/OperatorLocalFiles.tsx`: chỉ chọn video MP4; không render SRT cũ, không xóa tệp hoặc tham chiếu đã lưu.
- `app/(drone)/upload.tsx`: yêu cầu mới chỉ upload video, `telemetryFileIds: []`, pair có `telemetryFileId: null`, offset 0. Giữ tham chiếu legacy trong draft; không viết lại body/ifMatch của lệnh PREPARED hoặc DATASET_UNKNOWN.
- Giữ guard account/session, lưu nháp trước upload, kiểm quyền hiện hành, upload VERIFIED và dataset readback. Không đổi journal/key/body của lệnh đã tạo.

## Kiểm chứng

### Logic/source

- `npx tsc --noEmit`: PASS trước native build; lượt chạy đồng thời build native sau đó bị process OOM, không phải diagnostic TypeScript. Kết quả chạy lại được ghi tại worklog font-scale.
- Targeted 6 module trước hai ca replay bổ sung: 56/56 PASS.
- Sau chỉnh nút cuối: `node --test tests/operator-local-detail.test.cjs`: 4/4 PASS; `node --max-old-space-size=4096 node_modules/typescript/bin/tsc --noEmit`: exit 0, không diagnostic. Diff check PASS.
- `node --test --test-concurrency=4 tests/*.test.cjs`: **2559/2559 PASS**, 0 fail/skip, 472470 ms; gồm hai ca retained PREPARED/DATASET_UNKNOWN và body/ifMatch gốc, không upload lại.
- Log thực thi: `.cache/operator-survey-type-20261130/full-regression-polish.log`.
- Ca bổ sung kiểm form mới không upload telemetry, giữ legacy draft reference, account đổi khi picker/save đang chờ và chọn thời gian không ghi về phiên cũ.
- Self-review diff/caller: không thêm quyền, API, package hoặc provider; không thay Root Stack. Diff check và scan icon/UD-06/secret trong phạm vi không có finding.

### Android thực — Pixel_6_Pro / Android 14, Dev Client + Metro

- Đã mở danh sách tải trên máy, nháp local và form upload online; kiểm safe area, back, cuộn, nút MP4 mở picker rồi hủy, bộ chọn ngày/giờ mở rồi hủy, giữ form.
- Kiểm font 1.0 và 1.15. Phát hiện lỗi Android tạo lại Activity khi đổi font scale; sửa/kiểm native ở checkpoint riêng, không che warning bằng JS.
- Task local đọc: `25324063-5559-4c70-9283-d0ec321e09d6`. Không lưu đè/nộp dữ liệu hay chụp/upload tệp mới. Điểm tiếp cận thiếu trong snapshot cũ được hiển thị đúng là "Chưa có trong bản lưu".
- Evidence trước polish: `.cache/operator-survey-type-20261130/after-offline-local-list.png`, `after-offline-local-work.png`.
- Evidence sau polish: cùng thư mục, `after-local-list-polish.png`, `after-local-draft-polish.png`, `after-video-only-upload.png`, `after-recording-time-wheel.png`.
- Sau cài Dev Client mới, đã kiểm lại danh sách/nháp/bộ chọn giờ; đổi font 1.0 → 1.15 → 1.0 giữ đúng task và thời gian đang chọn. Chỉ bỏ thay đổi giờ chưa lưu của ca kiểm thử, không xóa/ghi đè nháp đã lưu. Đã phục hồi API reverse 18181 và để app ở Trang chủ Operator.
- HTTP upload/dataset mutation: **NOT_RUN**; không lấy Node tests hoặc UI picker làm nghiệm thu upload thật. Owner kiểm nghiệm thu giao diện cuối cùng.

## Artifact và dữ liệu

- Tái dùng fixture, Dev Client, dependency/cache. Không sao chép source hoặc APK.
- Evidence nhỏ và log để trong `.cache/operator-survey-type-20261130/`, không stage artifact.
- Storage trước UI/full regression được đo C 3.65 GiB, D 38.65 GiB; trước native build C 0.48 GiB, D 42.50 GiB. Số đo sau cùng và cleanup của lượt build được ghi tại checkpoint native.
- Không xóa DB/media/journal/cache lịch sử hoặc dữ liệu owner. `NATIVE_ACCEPTANCE_VERIFIED=false` giữ nguyên; hardware security không thuộc nghiệm thu này.
