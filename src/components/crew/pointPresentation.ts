import type { DiscoveryForm, DiscoveryGrant } from '../../api/crewFieldDiscovery';

export function selectPointGrant(form: DiscoveryForm, grant?: DiscoveryGrant): DiscoveryForm {
  const grantId = grant?.id ?? null, grantVersion = grant?.version ?? null;
  if (form.grantId === grantId && form.grantVersion === grantVersion) return form;
  return { ...form, grantId, grantVersion, segmentConfirmed: false,
    defectTypeCode: grant?.defectTypeCode ?? form.defectTypeCode,
    scope: { fromMeters: '', toMeters: '', offsetFromMeters: '', offsetToMeters: '' },
    chainage: '', measurements: {}, stopConditions: {} };
}

export function pointStep(state: string, sourceEditable: boolean, published: boolean,
  sourceOnly: boolean, canEdit: boolean) {
  if (sourceOnly) return 0;
  if (sourceEditable) return 1;
  if (state === 'IN_PROGRESS') return 4;
  if (['FINISHED', 'SUPPLEMENT_REQUIRED'].includes(state)) return 5;
  // A rejected/supplement-required NORMAL referral returns to the assessment
  // step. The server still requires a fresh assessment before another referral.
  if (!published || !['RECORDED', 'ASSESSED', 'NORMAL_REFERRED'].includes(state)) return 0;
  return canEdit ? 2 : 3;
}

export function pointMileage(raw: string) {
  if (!/^\d+(?:[.,]\d+)?$/.test(raw.trim())) return null;
  const meters = Number(raw.replace(',', '.'));
  if (!Number.isFinite(meters)) return null;
  const [whole, fraction] = String(meters).split('.');
  return `Km${String(Math.floor(meters / 1000)).padStart(2, '0')}+${whole.slice(-3).padStart(3, '0')}${fraction ? ',' + fraction : ''}`;
}
export function selectedPointPhotos<T extends { id: string; purpose: string }>(photos: T[], excluded: readonly string[]) {
  const selected = photos.filter(photo => !excluded.includes(photo.id));
  const before = selected.filter(photo => photo.purpose === 'BEFORE');
  const measurements = selected.filter(photo => photo.purpose === 'MEASUREMENT');
  // Local selection enables upload. Only the upload service can return verified evidence.
  const ready = [before, measurements].every(group => group.length >= 3 && group.length <= 5);
  return { before, measurements, ready };
}
