# Kiểm chứng frontend V4

- Kiểm `npm run typecheck`, `git diff --check` và `node --test --test-concurrency=1 <các tệp liên quan>` theo checkpoint. Chạy một tác vụ nặng một lúc. Sử dụng fixture test cục bộ đã có.
- Gates hành vi gồm Back/tab, guard phiên, hành động form/loading/disabled, draft, phân trang, thoát camera/map/video, replay và readback khi có liên quan. Dữ liệu kiểm thử không vào runtime ứng dụng.
- Lần tích hợp lớn dùng `npx --no-install expo export --platform android --max-workers 1 --output-dir <cache>`. Kết quả bundle thuộc trục JS. Web WASM, npm peer validation và lint là giới hạn đã ghi trong preflight.
- Native acceptance trên điện thoại do owner thực hiện. Ghi `NOT_RUN` cho kiểm camera, GPS, video, bộ nhớ, bàn phím và render khi chưa có bằng chứng thiết bị.
