"use strict";

/* Synthetic Drone Operator fixtures aligned with RoadGuard B3/B4 MOBILE OpenAPI (M15-M19, M25-M29, M32).
   All IDs, coordinates, clips, and timestamps are simulated for 390px browser preview only. */

const dayMs = 86400000;
const vnOffset = 7 * 3600 * 1000;
const vnDay = t => Math.floor((t + vnOffset) / dayMs);
const vnTime = (day, h, m = 0) => day * dayMs - vnOffset + (h * 60 + m) * 60000;
const weekdayIdx = day => (new Date(day * dayMs).getUTCDay() + 6) % 7;
const weekStartOf = day => day - weekdayIdx(day);

const fmtDate = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" });
const fmtTime = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const WEEKDAYS = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "CN"];
const asDate = day => fmtDate.format(vnTime(day, 12));
const shortDate = day => asDate(day).slice(0, 5);
const fmtTimed = ts => fmtTime.format(ts) + " · " + fmtDate.format(ts);
const fmtKm = m => {
  const km = Math.floor(m / 1000);
  const rem = Math.round(m % 1000);
  return rem === 0 ? `Km${km}` : `Km${km}+${String(rem).padStart(3, "0")}`;
};

const TODAY = vnDay(Date.now());

const ICONS = {
  home: "M3 10.5 12 3l9 7.5M5 9v11h5v-6h4v6h5V9",
  drone: "M4 8h4m8 0h4M6 6v4m12-4v4M9 12h6l2 4H7l2-4Zm-2 0L5 8m12 4 2-4M9 16l-2 3m8-3 2 3",
  sync: "M20 7v4h-4m4 0a8 8 0 0 0-14-4L4 10m0 7v-4h4m-4 0a8 8 0 0 0 14 4l2-3",
  person: "M15.5 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM5 21v-2a7 7 0 0 1 14 0v2Z",
  bell: "M10 20a2 2 0 0 0 4 0M6 9a6 6 0 1 1 12 0v4l2 3H4l2-3V9Z",
  grid: "M4 4h6v6H4V4Zm10 0h6v6h-6V4ZM4 14h6v6H4v-6Zm10 0h6v6h-6v-6Z",
  back: "M15 6l-6 6 6 6",
  left: "m15 6-6 6 6 6",
  right: "m9 6 6 6-6 6",
  close: "m6 6 12 12M18 6 6 18",
  search: "m16 16 4 4m-2-9a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z",
  refresh: "M20 5v5h-5m5 0a8 8 0 1 0 0 5",
  filter: "M4 7h16m-16 5h16m-16 5h16M8 5v4m8 1v4m-6 1v4",
  inbox: "M4 15 6 5h12l2 10v5H4v-5Zm0 0h5l1 2h4l1-2h5",
  video: "M3 7h12v10H3V7Zm12 3 6-3v10l-6-3v-4Z",
  upload: "M12 16V4m0 0-4 4m4-4 4 4M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2",
  check: "m5 12 4 4L19 6",
  clock: "M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  calendar: "M4 6h16v14H4V6Zm4-3v5m8-5v5M4 10h16",
  alert: "m12 4 9 16H3l9-16Zm0 6v4m0 3v.1",
  info: "M12 11v5m0-8v.1m9 3.9a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  pin: "M19 10c0 5-7 10-7 10s-7-5-7-10a7 7 0 1 1 14 0Zm-5 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  map: "M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20V6.5Zm6-2.5v13.5m6-11V20",
  expand: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  wifiOff: "M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 12.5a10 10 0 0 1 5.2-2.6M15.8 10.4a10 10 0 0 1 3.2 2.1M12 20h.01",
  wifi: "M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 20h.01",
  chevronDown: "m6 9 6 6 6-6",
  file: "M6 3h8l4 4v14H6V3Zm8 0v5h4m-9 4h6m-6 4h6",
  lock: "M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5V11Z",
  cloudUp: "M6 17a5 5 0 0 1-.5-9.97 7 7 0 0 1 13.45 1.5A4.5 4.5 0 0 1 19 17h-1M12 21V10m-4 4 4-4 4 4",
  cloudDone: "M7 18H6a5 5 0 0 1-.5-9.97 7 7 0 0 1 13.45 1.5A4.5 4.5 0 0 1 19 18h-1m-9-3 2.5 2.5 5-5",
  offline: "M2 2l20 20M3 8a16 16 0 0 1 2-1m4-2a16 16 0 0 1 12 3M6 12a10 10 0 0 1 3-1.5M15 10a9 9 0 0 1 3 2m-9 4a5 5 0 0 1 6 0m-3 4h.01",
  pencil: "m15 5 4 4M4 20l5-1L21 7l-4-4L5 15zM14 20h7",
  saved: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14M5 9h4m-4 4h4m6-4h4m-4 4h4",
  mail: "M3 5h18v14H3zM3 6l9 7 9-7",
  phone: "M7 3H4a1 1 0 0 0-1 1 17 17 0 0 0 17 17 1 1 0 0 0 1-1v-4l-5-2-2 2a15 15 0 0 1-6-6l2-2-2-5z",
  portrait: "M3 4h18v16H3zM3 16l6-6 6 6 3-3 3 3M17 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z",
  plus: "M12 5v14M5 12h14",
  checkCircle: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-13 0 3 3 5-6",
  flask: "M9 3h6m-5 0v6l-5 8a2 2 0 0 0 2 4h10a2 2 0 0 0 2-4l-5-8V3M8 14h8",
  moon: "M20.8 15.4A9 9 0 0 1 8.6 3.2a9 9 0 1 0 12.2 12.2Z",
  camera: "M4 7h4l2-2h4l2 2h4v13H4V7Zm11 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  arrow: "m3 10 18-7-7 18-3-8-8-3Z"
};

const icon = name =>
  `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONS[name] || ICONS.info}"/></svg>`;

const MISSION_STATUS = {
  ASSIGNED:     { title: "Chờ nhận",       tone: "warning", icon: "inbox",  group: "active" },
  REASSIGNED:   { title: "Giao lại · Nhận", tone: "warning", icon: "inbox",  group: "active" },
  ACCEPTED:     { title: "Đã nhận",        tone: "info",    icon: "check",  group: "active" },
  COVERAGE_GAP: { title: "Cần nộp bù",     tone: "danger",  icon: "alert",  group: "active" },
  CHECKING:     { title: "Đang kiểm tra",  tone: "info",    icon: "clock",  group: "active" },
  COMPLETED:    { title: "Đạt độ phủ",     tone: "success", icon: "check",  group: "done" },
  DECLINED:     { title: "Đã từ chối",     tone: "neutral", icon: "close",  group: "other" },
  CANCELLED:    { title: "Đã hủy",         tone: "danger",  icon: "close",  group: "other" }
};

const LEG_STATUS = {
  VERIFIED:         { title: "Đạt độ phủ",      tone: "success", icon: "check" },
  NEEDS_SUPPLEMENT: { title: "Cần bổ sung",     tone: "danger",  icon: "alert" },
  CHECKING:         { title: "Đang kiểm tra clip", tone: "info", icon: "clock" },
  LOCAL_DRAFT:      { title: "Đã lưu trên máy", tone: "warning", icon: "file" },
  UNKNOWN_OUTCOME:  { title: "Chưa xác nhận",   tone: "warning", icon: "alert" },
  PENDING:          { title: "Chưa nộp clip",   tone: "neutral", icon: "video" }
};

const ELIGIBLE_DRONES = [
  { droneId: "d-m350-01", displayName: "DJI Matrice 350 RTK · HH-DRN-01", camera: "4K RGB Zenmuse P1", rtk: true },
  { droneId: "d-m3e-02",  displayName: "DJI Mavic 3 Enterprise · HH-DRN-02", camera: "4K RGB Cơ học", rtk: true },
  { droneId: "d-m300-03", displayName: "DJI Matrice 300 RTK · HH-DRN-03", camera: "4K RGB Zenmuse H20", rtk: true }
];

const SAMPLE_CLIPS = [
  {
    id: "sample-ok-1",
    fileName: "DJI_20261214_1420_4K_RGB_Leg3_Fix.MP4",
    sizeMb: 412,
    duration: "04:18",
    embeddedGps: true,
    telemetryName: null,
    note: "4K RGB · GPS nhúng đạt yêu cầu (RTK)"
  },
  {
    id: "sample-ok-2",
    fileName: "DJI_20261214_1435_4K_RGB_FullStrip.MP4",
    sizeMb: 538,
    duration: "05:42",
    embeddedGps: false,
    telemetryName: "DJI_20261214_1435_FullStrip.SRT",
    note: "4K RGB · Kèm tệp telemetry .SRT riêng"
  }
];

function createInitialMissions() {
  return [
    {
      missionId: "70000000-0000-4000-8000-000000009040",
      projectId: "proj-dh05",
      code: "DRN-905",
      title: "Khảo sát tuyến dài 9 km · Ca B6 (H-M05)",
      routeId: "route-b6-9km",
      routeLabel: "Tuyến ĐH.05 mở rộng · 9 km (3 m / 4 m / 5 m)",
      lengthKm: 9,
      state: "ACCEPTED",
      etag: '"v1-b6-905"',
      geometryVersion: "geom-b6-9km-v1",
      uploadTargetId: "ut-b6-905-video",
      assignedAt: vnTime(TODAY, 7, 30),
      dueDay: TODAY,
      dueAt: vnTime(TODAY, 16, 0),
      droneId: "d-m350-01",
      droneName: "DJI Matrice 350 RTK · HH-DRN-01",
      reassigned: false,
      complete: false,
      sections: [
        { fromM: 0, toM: 2600, widthM: 3 },
        { fromM: 2600, toM: 3400, widthM: 4 },
        { fromM: 3400, toM: 9000, widthM: 5 }
      ],
      legs: [
        {
          legId: "70000000-0000-4000-8000-000000009041", order: 1, fromM: 0, toM: 3000, stripId: "S1",
          state: "PENDING", reason: null, clip: null
        },
        {
          legId: "70000000-0000-4000-8000-000000009042", order: 2, fromM: 3000, toM: 6000, stripId: "S1",
          state: "PENDING", reason: null, clip: null
        },
        {
          legId: "70000000-0000-4000-8000-000000009043", order: 3, fromM: 6000, toM: 9000, stripId: "S1",
          state: "PENDING", reason: null, clip: null
        }
      ],
      missingIntervals: []
    },
    {
      missionId: "m-021-uuid",
      projectId: "proj-dh05",
      code: "DRN-021",
      title: "Khảo sát tuyến ĐH.05 · Vĩnh Lộc B",
      routeId: "route-dh05-vlb",
      routeLabel: "Tuyến ĐH.05 · Vĩnh Lộc B (10 km)",
      lengthKm: 10,
      sections: [
        { fromM: 0, toM: 3000, widthM: 3.5 },
        { fromM: 3000, toM: 7000, widthM: 4 },
        { fromM: 7000, toM: 10000, widthM: 5 }
      ],
      state: "COVERAGE_GAP",
      etag: '"v4-m021"',
      geometryVersion: "geom-2026-12-v3",
      uploadTargetId: "ut-m021-video",
      assignedAt: vnTime(TODAY - 1, 8, 15),
      dueDay: TODAY,
      dueAt: vnTime(TODAY, 17, 30),
      droneId: "d-m350-01",
      droneName: "DJI Matrice 350 RTK · HH-DRN-01",
      reassigned: false,
      complete: false,
      legs: [
        {
          legId: "leg-021-1", order: 1, fromM: 0, toM: 3000, stripId: "S1-L",
          state: "VERIFIED", reason: null,
          clip: { clipId: "clip-021-1-v1", fileName: "DJI_DH05_Leg1_4K.MP4", sizeMb: 380, duration: "04:02", uploadedAt: vnTime(TODAY - 1, 14, 10), gpsMode: "GPS nhúng đạt", version: "1" }
        },
        {
          legId: "leg-021-2", order: 2, fromM: 3000, toM: 6000, stripId: "S1-L",
          state: "VERIFIED", reason: null,
          clip: { clipId: "clip-021-2-v1", fileName: "DJI_DH05_Leg2_4K.MP4", sizeMb: 394, duration: "04:15", uploadedAt: vnTime(TODAY - 1, 14, 48), gpsMode: "GPS nhúng đạt", version: "1" }
        },
        {
          legId: "leg-021-3", order: 3, fromM: 6000, toM: 9000, stripId: "S1-R",
          state: "NEEDS_SUPPLEMENT",
          reason: "Thiếu độ phủ 250 m do bóng mây và mất khung hình đoạn Km7+200 – Km7+450.",
          clip: { clipId: "clip-021-3-v1", fileName: "DJI_DH05_Leg3_4K.MP4", sizeMb: 362, duration: "03:54", uploadedAt: vnTime(TODAY - 1, 15, 22), gpsMode: "GPS nhúng đạt", version: "1" }
        },
        {
          legId: "leg-021-4", order: 4, fromM: 9000, toM: 10000, stripId: "S1-R",
          state: "VERIFIED", reason: null,
          clip: { clipId: "clip-021-4-v1", fileName: "DJI_DH05_Leg4_4K.MP4", sizeMb: 218, duration: "02:14", uploadedAt: vnTime(TODAY - 1, 16, 5), gpsMode: "GPS nhúng đạt", version: "1" }
        }
      ],
      missingIntervals: [
        { legId: "leg-021-3", stripId: "S1-R", fromM: 7200, toM: 7450 }
      ]
    },
    {
      missionId: "m-025-uuid",
      projectId: "proj-dh05",
      code: "DRN-025",
      /* Intentionally same route title as DRN-021 to verify stable ID selection */
      title: "Khảo sát tuyến ĐH.05 · Vĩnh Lộc B",
      routeId: "route-dh05-vlb-b",
      routeLabel: "Tuyến ĐH.05 · Nhánh B Vĩnh Lộc B (5 km)",
      lengthKm: 5,
      state: "ASSIGNED",
      etag: '"v1-m025"',
      geometryVersion: "geom-2026-12-v3",
      uploadTargetId: "ut-m025-video",
      assignedAt: vnTime(TODAY, 7, 45),
      dueDay: TODAY + 1,
      dueAt: vnTime(TODAY + 1, 11, 0),
      droneId: null,
      droneName: null,
      reassigned: false,
      complete: false,
      legs: [
        { legId: "leg-025-1", order: 1, fromM: 0, toM: 2500, stripId: "S2-L", state: "PENDING", reason: null, clip: null },
        { legId: "leg-025-2", order: 2, fromM: 2500, toM: 5000, stripId: "S2-R", state: "PENDING", reason: null, clip: null }
      ],
      missingIntervals: []
    },
    {
      missionId: "m-028-uuid",
      projectId: "proj-dh05",
      code: "DRN-028",
      title: "Khảo sát mặt đường BTXM tuyến liên xã Tân Kiên – Cầu Bà Lát mở rộng giai đoạn 2",
      routeId: "route-tk-cbl",
      routeLabel: "Tuyến Tân Kiên – Cầu Bà Lát Km01+850 → Km09+850 (8 km)",
      lengthKm: 8,
      state: "REASSIGNED",
      etag: '"v2-m028"',
      geometryVersion: "geom-2026-12-v4",
      uploadTargetId: "ut-m028-video",
      assignedAt: vnTime(TODAY, 9, 10),
      dueDay: TODAY,
      dueAt: vnTime(TODAY, 21, 0),
      droneId: null,
      droneName: null,
      reassigned: true,
      complete: false,
      legs: [
        { legId: "leg-028-1", order: 1, fromM: 1850, toM: 4500, stripId: "S3-L", state: "PENDING", reason: null, clip: null },
        { legId: "leg-028-2", order: 2, fromM: 4500, toM: 7200, stripId: "S3-L", state: "PENDING", reason: null, clip: null },
        { legId: "leg-028-3", order: 3, fromM: 7200, toM: 9850, stripId: "S3-R", state: "PENDING", reason: null, clip: null }
      ],
      missingIntervals: []
    },
    {
      missionId: "m-019-uuid",
      projectId: "proj-dh05",
      code: "DRN-019",
      title: "Khảo sát định kỳ Cầu Bà Lát · Km01+850",
      routeId: "route-cbl",
      routeLabel: "Đoạn Cầu Bà Lát – Tân Kiên (6 km)",
      lengthKm: 6,
      state: "ACCEPTED",
      etag: '"v3-m019"',
      geometryVersion: "geom-2026-12-v2",
      uploadTargetId: "ut-m019-video",
      assignedAt: vnTime(TODAY - 2, 10, 0),
      dueDay: null,
      dueAt: null,
      droneId: "d-m3e-02",
      droneName: "DJI Mavic 3 Enterprise · HH-DRN-02",
      reassigned: false,
      complete: false,
      legs: [
        {
          legId: "leg-019-1", order: 1, fromM: 0, toM: 2000, stripId: "S4-L",
          state: "VERIFIED", reason: null,
          clip: { clipId: "clip-019-1-v1", fileName: "DJI_CBL_Leg1_4K.MP4", sizeMb: 310, duration: "03:18", uploadedAt: vnTime(TODAY - 1, 9, 40), gpsMode: "GPS nhúng đạt", version: "1" }
        },
        { legId: "leg-019-2", order: 2, fromM: 2000, toM: 4000, stripId: "S4-L", state: "PENDING", reason: null, clip: null },
        { legId: "leg-019-3", order: 3, fromM: 4000, toM: 6000, stripId: "S4-R", state: "PENDING", reason: null, clip: null }
      ],
      missingIntervals: []
    },
    {
      missionId: "m-014-uuid",
      projectId: "proj-dh05",
      code: "DRN-014",
      title: "Khảo sát nghiệm thu Tân Kiên · Km03+100",
      routeId: "route-tk",
      routeLabel: "Đoạn Tân Kiên Km03+100 → Km07+100 (4 km)",
      lengthKm: 4,
      state: "COMPLETED",
      etag: '"v5-m014"',
      geometryVersion: "geom-2026-12-v1",
      uploadTargetId: "ut-m014-video",
      assignedAt: vnTime(TODAY - 3, 8, 0),
      dueDay: TODAY,
      dueAt: vnTime(TODAY, 12, 0),
      droneId: "d-m350-01",
      droneName: "DJI Matrice 350 RTK · HH-DRN-01",
      reassigned: false,
      complete: true,
      legs: [
        {
          legId: "leg-014-1", order: 1, fromM: 3100, toM: 5100, stripId: "S5-L",
          state: "VERIFIED", reason: null,
          clip: { clipId: "clip-014-1-v1", fileName: "DJI_TK_Leg1_4K.MP4", sizeMb: 344, duration: "03:35", uploadedAt: vnTime(TODAY - 1, 11, 20), gpsMode: "GPS nhúng đạt", version: "1" }
        },
        {
          legId: "leg-014-2", order: 2, fromM: 5100, toM: 7100, stripId: "S5-R",
          state: "VERIFIED", reason: null,
          clip: { clipId: "clip-014-2-v1", fileName: "DJI_TK_Leg2_4K.MP4", sizeMb: 356, duration: "03:42", uploadedAt: vnTime(TODAY - 1, 11, 55), gpsMode: "GPS nhúng đạt", version: "1" }
        }
      ],
      missingIntervals: []
    },
    {
      missionId: "m-011-uuid",
      projectId: "proj-dh05",
      code: "DRN-011",
      title: "Khảo sát tuyến nhánh Bình Chánh · Gói B2",
      routeId: "route-bc-b2",
      routeLabel: "Tuyến nhánh Bình Chánh (3,5 km)",
      lengthKm: 3.5,
      state: "DECLINED",
      etag: '"v2-m011"',
      geometryVersion: "geom-2026-12-v1",
      uploadTargetId: "ut-m011-video",
      assignedAt: vnTime(TODAY - 4, 9, 30),
      dueDay: TODAY - 2,
      dueAt: vnTime(TODAY - 2, 16, 0),
      droneId: null,
      droneName: null,
      reassigned: false,
      complete: false,
      declineReason: "Thời tiết mưa lớn kéo dài, gió giật vượt ngưỡng an toàn bay.",
      legs: [
        { legId: "leg-011-1", order: 1, fromM: 0, toM: 1800, stripId: "S6-L", state: "PENDING", reason: null, clip: null },
        { legId: "leg-011-2", order: 2, fromM: 1800, toM: 3500, stripId: "S6-R", state: "PENDING", reason: null, clip: null }
      ],
      missingIntervals: []
    }
  ];
}

const DRONE_PROFILE = {
  userId: "00000000-0000-4000-8000-000000000009",
  username: "drone.009",
  fullName: "Trần Quang Huy",
  shortName: "Huy",
  roleCode: "DRONE_OPERATOR",
  roleLabel: "Điều khiển Drone",
  status: "ACTIVE",
  email: "huy.tran@hoanghai.vn",
  phone: null,
  phoneNumberConfirmed: false,
  team: "Tổ Bay Khảo Sát 4K RGB · Bình Chánh"
};
