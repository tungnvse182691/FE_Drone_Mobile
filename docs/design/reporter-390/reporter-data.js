"use strict";

/* Synthetic Reporter fixtures aligned with RoadGuard B3/B4 R3 MOBILE OpenAPI (M11-M14, M20-M24).
   Enforces R3 TARGET_CONFIRMED rule: 1 Report = 1 Defect = 1 GPS point at evidence[0] (0-60 m). */

const dayMs = 86400000;
const vnOffset = 7 * 3600 * 1000;
const vnDay = t => Math.floor((t + vnOffset) / dayMs);
const vnTime = (day, h, m = 0) => day * dayMs - vnOffset + (h * 60 + m) * 60000;
const weekdayIdx = day => (new Date(day * dayMs).getUTCDay() + 6) % 7;

const fmtDate = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" });
const fmtTime = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const WEEKDAYS = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "CN"];
const asDate = day => fmtDate.format(vnTime(day, 12));
const shortDate = day => asDate(day).slice(0, 5);
const fmtTimed = ts => fmtTime.format(ts) + " · " + fmtDate.format(ts);
const TODAY = vnDay(Date.now());

const REPORT_STATUS = {
  NEEDS_SUPPLEMENT: { title: "Cần bổ sung",  tone: "warning", icon: "alert", group: "active" },
  IN_PROGRESS:      { title: "Đang xử lý",   tone: "info",    icon: "clock", group: "active" },
  RECEIVED:         { title: "Đã tiếp nhận", tone: "neutral", icon: "inbox", group: "active" },
  COMPLETED:        { title: "Đã hoàn tất",  tone: "success", icon: "check", group: "done" }
};

const PHOTO_SAMPLES = [
  { id: "p-road",   src: "../crew-390/road.jpg",   label: "Ổ gà mặt đường BTXM" },
  { id: "p-crack",  src: "../crew-390/crack.jpg",  label: "Vết nứt tấm BTXM" },
  { id: "p-repair", src: "../crew-390/repair.jpg", label: "Góc rộng mặt đường" }
];

function createInitialReports() {
  return [
    {
      id: "rpt-017-uuid",
      code: "RPT-017",
      title: "Ổ gà sâu gần giao lộ Vĩnh Lộc B",
      description: "Mặt đường BTXM bị bong tróc tạo hố sâu sát lề phải hướng về Cầu Bà Lát, xe máy dễ sụp bánh vào buổi tối.",
      locationLabel: "ĐH.05 · Gần giao lộ Vĩnh Lộc B",
      location: [106.567546, 10.739963],
      createdAt: vnTime(TODAY - 1, 9, 20),
      dueAt: vnTime(TODAY, 18, 0),
      version: "3",
      etag: '"v3-rpt017"',
      routingStatus: "NEEDS_SUPPLEMENT",
      dispatched: false,
      supplementRequest: {
        message: "Ảnh gốc chụp quá sát mặt đường, chưa thấy rõ mốc tuyến. Vui lòng chụp bổ sung 1 ảnh góc rộng có GPS (sai số ≤ 60 m) để đối chiếu vị trí trước khi điều phối.",
        requestedAt: vnTime(TODAY, 8, 10)
      },
      completed: 0,
      total: 1,
      complete: false,
      items: [
        { publicRef: "Mục #1 · Ổ gà mặt đường", status: "Chờ bổ sung bằng chứng" }
      ],
      evidence: [
        { fileId: "f-017-1", src: "../crew-390/road.jpg", capturedAt: vnTime(TODAY - 1, 9, 18), locationSource: "CAPTURE", accuracyMeters: 18, verified: true, note: "Ảnh gốc · GPS 18 m" }
      ],
      supplements: [],
      rating: null,
      feedbackNote: ""
    },
    {
      id: "rpt-019-uuid",
      code: "RPT-019",
      /* Duplicate title with RPT-022 to verify stable reportId lookup */
      title: "Nứt ngang tấm bê tông gần Cầu Bà Lát",
      description: "Tấm BTXM xuất hiện vết nứt ngang kéo dài từ tim đường ra mép lề, có nước đọng sau mưa.",
      locationLabel: "ĐH.05 · Cầu Bà Lát Km01+850",
      location: [106.570215, 10.742640],
      createdAt: vnTime(TODAY - 2, 15, 40),
      dueAt: null,
      version: "5",
      etag: '"v5-rpt019"',
      routingStatus: "IN_PROGRESS",
      dispatched: true,
      supplementRequest: null,
      completed: 1,
      total: 2,
      complete: false,
      items: [
        { publicRef: "Mục #1 · Khe nứt mép tấm", status: "Đã nghiệm thu" },
        { publicRef: "Mục #2 · Lún nhẹ góc tấm", status: "Đang sửa chữa tại hiện trường" }
      ],
      evidence: [
        { fileId: "f-019-1", src: "../crew-390/crack.jpg", capturedAt: vnTime(TODAY - 2, 15, 36), locationSource: "CAPTURE", accuracyMeters: 12, verified: true, note: "Ảnh đầu · GPS 12 m" },
        { fileId: "f-019-2", src: "../crew-390/repair.jpg", capturedAt: vnTime(TODAY - 2, 15, 37), locationSource: "UNKNOWN", accuracyMeters: null, verified: true, note: "Ảnh phụ bổ sung góc nhìn" }
      ],
      supplements: [],
      rating: null,
      feedbackNote: ""
    },
    {
      id: "rpt-022-uuid",
      code: "RPT-022",
      /* Duplicate title with RPT-019 */
      title: "Nứt ngang tấm bê tông gần Cầu Bà Lát",
      description: "Phản ánh lỗi riêng ở tấm bê tông cách Cầu Bà Lát khoảng 300 m về phía Tân Kiên, tạo phản ánh độc lập theo quy tắc 1 lỗi 1 điểm.",
      locationLabel: "ĐH.05 · Hướng về Tân Kiên",
      location: [106.572873, 10.746170],
      createdAt: vnTime(TODAY, 7, 50),
      dueAt: null,
      version: "1",
      etag: '"v1-rpt022"',
      routingStatus: "RECEIVED",
      dispatched: false,
      supplementRequest: null,
      completed: 0,
      total: 0,
      complete: false,
      items: [],
      evidence: [
        { fileId: "f-022-1", src: "../crew-390/crack.jpg", capturedAt: vnTime(TODAY, 7, 48), locationSource: "CAPTURE", accuracyMeters: 24, verified: true, note: "Ảnh đầu · GPS 24 m" }
      ],
      supplements: [],
      rating: null,
      feedbackNote: ""
    },
    {
      id: "rpt-015-uuid",
      code: "RPT-015",
      title: "Bong tróc mép khe co giãn đoạn Tân Kiên Km03+100 hướng đi Bình Chánh",
      description: "Mép khe co giãn bị mẻ rộng gây xóc mạnh cho xe hai bánh qua lại vào giờ cao điểm.",
      locationLabel: "ĐH.05 · Tân Kiên Km03+100",
      location: [106.574890, 10.748320],
      createdAt: vnTime(TODAY - 5, 11, 15),
      dueAt: null,
      version: "7",
      etag: '"v7-rpt015"',
      routingStatus: "COMPLETED",
      dispatched: true,
      supplementRequest: null,
      completed: 1,
      total: 1,
      complete: true,
      items: [
        { publicRef: "Mục #1 · Bong tróc khe co giãn", status: "Đã hoàn tất & nghiệm thu" }
      ],
      evidence: [
        { fileId: "f-015-1", src: "../crew-390/repair.jpg", capturedAt: vnTime(TODAY - 5, 11, 10), locationSource: "CAPTURE", accuracyMeters: 15, verified: true, note: "Ảnh đầu · GPS 15 m" }
      ],
      supplements: [],
      rating: null,
      feedbackNote: ""
    }
  ];
}

const REPORTER_PROFILE = {
  userId: "00000000-0000-4000-8000-000000000042",
  username: "reporter.042",
  fullName: "Nguyễn Thị Lan",
  shortName: "Lan",
  roleCode: "REPORTER",
  roleLabel: "Người phản ánh",
  status: "ACTIVE",
  email: "lan.nguyen@example.com",
  phone: null,
  phoneNumberConfirmed: false
};
