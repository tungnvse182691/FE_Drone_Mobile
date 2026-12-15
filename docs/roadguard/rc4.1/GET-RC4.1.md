# RC4.1 · Đề xuất đồng bộ GET ngày 14/12/2026

Đọc trước tài liệu RC4 được giữ làm nền. Ưu tiên nội dung thay đổi tại đây, YAML và ca A01 đã cập nhật. Chưa triển khai BE. Không thay OpenAPI chính thức. Giữ mã họ RG-1214-RC4, phân biệt bằng x-contract-revision và contractRevision. Khi tích hợp, giữ riêng bản RC4.1 và cập nhật đúng khối AGENTS.md theo CODEX-START.md sau khi kiểm diff.

| Đầu vào | Nơi dùng | Quy tắc |
|---|---|---|
| W02 | W03–W05 | 200 kể cả chưa sẵn sàng. latestDraftId mở nháp gần nhất là đề xuất. headRevisionId làm nền. Khóa sửa độc lập với sẵn sàng giao. W06 theo ID trong hồ sơ |
| W03/W05 | A01 | 409 policy_in_use khi còn nhiệm vụ dùng V1. Không đổi phiên bản khi chuyển Crew. W05 kiểm catalog_mismatch |
| GET work-package | W14/W17/W39/W40 | routes[] là phần bổ sung đề xuất. BE phải cung cấp quan hệ tuyến và đoạn. Không suy từ ID đoạn |
| W14 | W35 | Gửi đúng cặp fileId và sourceId trong evidenceRefs theo dự án |
| W17/W18 | W29 | Dùng packageId của NORMAL. Khác NORMAL trả null |
| GET reports | M12/M13 | Chỉ báo cáo của mình. items null coi như rỗng. Theo nextCursor. Chọn id để mở chi tiết |
| M15 | M16 | Dùng projectId và missionId từ cùng nhiệm vụ |

Hai GET đọc trước có trong x-prerequisite-reads và prerequisiteReads. Đối chiếu operationId trong REFERENCE/openapi.be-355e70da.yaml. Trình sinh client có thể bỏ qua extension nên cần dùng hợp đồng tham chiếu để lấy hai GET này. Phần routes[] chưa có trong DTO tham chiếu. Không gọi bằng quyền khác khi bị từ chối. Không tự bật endpoint đề xuất.

38 GET theo vai trò, 36 đường dẫn riêng. Sáu đường dẫn trùng baseline gồm W01, M12, M23, M24, M28, M29. Trùng đường dẫn chưa chứng minh trùng payload. 30 đường dẫn còn lại dùng mock. Kiểm tra tĩnh bằng python -X utf8 verify.py trong bản đầy đủ. Kết quả không đại diện cho kiểm thử server.
