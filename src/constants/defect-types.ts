export const DEFECT_TYPE_CODES = {
  ALLIGATOR_CRACK: 'ALLIGATOR_CRACK',
  LONGITUDINAL_CRACK: 'LONGITUDINAL_CRACK',
  OBLIQUE_CRACK: 'OBLIQUE_CRACK',
  POTHOLE: 'POTHOLE',
  REPAIR_PATCH: 'REPAIR_PATCH',
  TRANSVERSE_CRACK: 'TRANSVERSE_CRACK',
} as const;

export type DefectTypeCode = (typeof DEFECT_TYPE_CODES)[keyof typeof DEFECT_TYPE_CODES];

export const DEFECT_TYPE_LABELS: Record<DefectTypeCode, string> = {
  [DEFECT_TYPE_CODES.ALLIGATOR_CRACK]: 'Nứt da cá sấu',
  [DEFECT_TYPE_CODES.LONGITUDINAL_CRACK]: 'Nứt dọc',
  [DEFECT_TYPE_CODES.OBLIQUE_CRACK]: 'Nứt xiên',
  [DEFECT_TYPE_CODES.POTHOLE]: 'Ổ gà',
  [DEFECT_TYPE_CODES.REPAIR_PATCH]: 'Vị trí đã vá sửa',
  [DEFECT_TYPE_CODES.TRANSVERSE_CRACK]: 'Nứt ngang',
};

// Release snapshot: GET /api/v1/catalog/defect-types, Ubuntu, 2026-12-09.
// The endpoint is PM-only; Crew must never fetch it with elevated credentials.
// Server active-catalog validation remains authoritative at submission time.
export const DEFECT_TYPE_OPTIONS = (
  Object.keys(DEFECT_TYPE_LABELS) as DefectTypeCode[]
).map((code) => ({ code, label: DEFECT_TYPE_LABELS[code] }));

// Read-only labels for historical records/drafts. Never offer these for NEW intents
// or translate their codes into a current code in stored or signed payloads.
const LEGACY_DEFECT_TYPE_LABELS: Record<string, string> = {
  POTH_DEEP: 'Ổ gà sâu',
  DEPR_POND: 'Lún võng nước đọng',
  EDGE_BRK: 'Vỡ mép tấm',
  SLAB_CRK: 'Nứt tấm bê tông',
  SHLD_EROS: 'Xói lở vai đường',
};

export function defectTypeLabel(code: string): string {
  return DEFECT_TYPE_LABELS[code as DefectTypeCode] ?? LEGACY_DEFECT_TYPE_LABELS[code] ?? code;
}
