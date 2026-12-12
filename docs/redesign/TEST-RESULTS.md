# Kết quả kiểm thử frontend V4

| Kiểm tra | Kết quả đã thực thi |
| --- | --- |
| Preflight tại FE `3b9b969` | 3.120/3.120 regression đã đối chiếu TAP cũ. Đây là baseline trước V4. |
| `npm run typecheck` | Exit 0 trong `typecheck-03.log`. |
| Shell/Auth và component | `node --test --test-concurrency=1 --test-reporter=tap` trên `login-ui01`, `auth-rate-limit`, `auth-cold-restore`, `cinematic-login`, `register-password-visibility`, `app-font-gate`, `bottom-nav-router-lifecycle`, `operator-tab-stack`, `button-loading-label`, `reporter-nav01`. Exit 0, 92/92 trong `shell-02.tap`. |
| Thiết bị thật và HTTP nghiệp vụ | NOT_RUN. |
| Web, lint, install peer | Giới hạn kế thừa từ Wave 0. Không cài lại dependency, đổi Expo hay sửa WASM. |

Log kiểm chứng trong `.cache/roadguard-v4-qa/`. Hình trong `.cache/v4-reference/` là ảnh của mẫu **HTML V4**, ở 320/360/390/430 px, có Dark và sheet. Hình thiết bị native còn chờ.


### Nhóm liên vai trò

Agent E chạy `node --test --test-concurrency=1 --test-reporter=spec` với các tệp `tests/<tên>.test.cjs` sau.

- Reporter: `reporter-modern-ux`, `reporter-terrain-ui`, `reporter-track-ux`, `reporter-upload-progress`, `reporter-photo-gps`, `reporter-evidence-binding`, `reporter-home-recovery`.
- Operator: `operator-header-polish`, `operator-ui05`, `operator-ui06-crew`, `operator-upload-draft`, `operator-upload-rate`, `operator-map`, `operator-detail-focus`, `operator-detail-technical`, `operator-log-tabs`.
- Crew: `crew-field-ux-01`, `crew-field-send-once`, `crew-field-task-recovery`, `crew-tasks-v2`, `crew-sync-presentation`, `crew-safety-check-ui`, `crew-safearea`, `crew-c2-home-layout`, `crew-field-dimensions`.

Lượt đầu exit 1, 273/295 ca đạt. 22 ca lỗi tập trung ở VM harness thiếu theme Crew và kỳ vọng Home cũ. Hai tệp `crew-c2-home-layout` và `crew-sync-presentation` chạy lại với cùng flags exit 0, 28/28. 23 tệp đã đạt được tái dùng làm evidence. Bộ 295 ca đạt theo hai lượt. Giữ các kiểm tra nghiệp vụ, quyền, điều hướng, replay và draft.

`operator-video-playback.test.cjs` trước tinh chỉnh cuối đạt 29/29. Harness DOM/bridge bản đồ kiểm source identity, callback mới và route thay đổi. Đây là kiểm logic JavaScript. Bằng chứng native vẫn `NOT_RUN`.

Reviewer F đọc diff độc lập và phát hiện ba điểm, đã sửa mã hóa nhãn dự phòng, tiêu đề Crew Tasks lặp và màu chữ/spinner trên lớp tải video tối. Thiết bị thật dùng checklist nghiệm thu riêng.


### Kiểm tra cuối trên code checkpoint

- `npm run typecheck`: exit 0 trong `typecheck-final.log`.
- `node --test --test-concurrency=1 --test-reporter=tap` với `tests/app-font-gate.test.cjs`, `tests/local-draft-view.test.cjs`, `tests/operator-local-detail.test.cjs`, `tests/operator-video-playback.test.cjs`, `tests/crew-tasks-v2.test.cjs`: exit 0, **53/53**, 0 lỗi/bỏ qua. Log `refinement-final.tap`.
- `npx --no-install expo export --platform android --max-workers 1 --output-dir .cache/roadguard-v4-qa/android`: exit 0. Hermes `entry-961691fd899e1314655e892e4a0a1ddf.hbc`, 7.881.870 byte. Log `android-export.log`.
- Kiểm diff đã stage đạt, không có diff trong API/store/offline, native module, plugin hoặc dependency manifest/lockfile. `app.json` bật chế độ giao diện tự động.
- Frontend regression sau V4 là các nhóm trên. Full suite 234 tệp là evidence baseline trước V4 đã kế thừa.
- Đo đĩa đầu/cuối V4, C khoảng 17,30/17,21 GiB, F khoảng 43,90/43,81 GiB. Máy không có D. Giữ một Android JS export, log, ảnh tham chiếu và browser profile tạm trong cache ignored. Terminal policy chặn xóa thư mục profile tạm.
