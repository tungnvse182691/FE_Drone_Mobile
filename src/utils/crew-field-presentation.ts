import type { FieldDraft } from '../api/crewFieldDraft';
import type { CrewRepairContext, FieldSubmissionViewFact } from '../api/crewApi';
import type { FastTrackP1MeasurementProblem, FastTrackP1MeasurementRule } from '../api/crewFastTrackP1Contract';

export function formatMeasurementPolicyRange(rule: { minimum: number; maximum: number; unit: string }): string {
  const format = (value: number) => String(value).replace('.', ',');
  return `${format(rule.minimum)}–${format(rule.maximum)} ${rule.unit}`;
}

export function fastTrackP1MeasurementMessage(rule: FastTrackP1MeasurementRule, problem: FastTrackP1MeasurementProblem) {
  const title = fieldMeasurementTitle(rule.code);
  const range = formatMeasurementPolicyRange(rule);
  switch (problem) {
    case 'missing':
    case 'unknown': return `${title}: Nhập giá trị đo thực tế. Ngưỡng sửa nhanh: ${range}.`;
    case 'duplicate': return `${title}: Chỉ giữ một số đo cho mục này.`;
    case 'unit': return `${title}: Tiêu chí yêu cầu đơn vị ${rule.unit}. Kiểm tra và nhập lại số đo thực tế theo đơn vị này.`;
    case 'range': return `${title}: Giá trị đo nằm ngoài ngưỡng sửa nhanh (${range}). Kiểm tra lại số đo thực tế.`;
  }
}

export function fieldNoticeModel(notice: string, result?: FieldDraft['result'], detail='') {
  if(result&&(!notice||notice.startsWith('Đã đọc'))) {
    const missing=fieldSubmissionMissingReasonLabels(result);
    if (!result.currentRepair && fieldAwaitingRepairLink(result.readiness, result.missingReasons)) return {
      title:'Đã gửi hồ sơ',tone:'pending' as const,
      summary:'Ảnh đã lưu · chờ liên kết lượt sửa chữa',
      detail:'Máy chủ đã lưu ảnh trong hồ sơ hiện trường. Việc tiếp nhận vào lượt sửa chữa được xác nhận riêng.',
    };
    return {title:'Đã gửi hồ sơ',tone:result.readiness==='INCOMPLETE'?'pending' as const:'success' as const,
      summary:result.readiness==='INCOMPLETE'?(missing[0]??'Cần bổ sung thông tin'):'Máy chủ đã nhận hồ sơ',
      detail:[...missing,...(result.missingReasons?.includes('POSITION_CHECKLIST_INSUFFICIENT')?['Máy chủ chưa đối chiếu được tấm, phân đoạn hoặc lý trình với nguồn của nhiệm vụ. Cần kiểm tra đúng dấu mốc và phạm vi tuyến; không dùng số ví dụ cho mọi nhiệm vụ.']:[]),'Hồ sơ đã được đọc lại từ máy chủ; chưa phải xác nhận nghiệm thu.'].join('\n')};
  }
  const success=notice.includes('Ảnh đã')||notice.startsWith('Đã lưu');
  const pending=notice.includes('đối soát')||notice.includes('chờ');
  return {title:success?'Đã cập nhật':pending?'Cần đối soát':'Chưa hoàn tất',tone:success?'success' as const:pending?'pending' as const:'error' as const,
    summary:success?notice:'Mở chi tiết để xem hướng xử lý',detail:success?'':[notice,detail].filter(Boolean).join('\n')};
}

/** Display only: stored instrument and backend free text are never rewritten. */
export function crewInstrumentLabel(value: string): string {
  if (value === 'RULER') return 'Thước đo';
  if (value === 'MANUAL') return 'Thủ công';
  return value || 'Chưa có thông tin';
}

export function fieldTaskStatusLabel(status: string | null | undefined): string {
  const labels: Record<string, string> = {
    NewAssigned: 'Mới phân công', Accepted: 'Đã nhận', InProgress: 'Đang thực hiện',
    Submitted: 'Đã nộp', SupplementRequired: 'Cần bổ sung', Completed: 'Đã hoàn tất',
    Rejected: 'Đã từ chối', Cancelled: 'Đã hủy',
  };
  return labels[status ?? ''] ?? 'Chưa xác định trạng thái';
}

/** Standard Vietnam display time (GMT+7): HH:mm · dd/MM/yyyy (GMT+7). */
export function formatVietnamDateTime(value: string | null | undefined): string {
  if (!value) return 'Chưa có thông tin';
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return 'Chưa có thông tin';
  const vn = new Date(parsed + 7 * 60 * 60 * 1000);
  const hh = String(vn.getUTCHours()).padStart(2, '0');
  const mm = String(vn.getUTCMinutes()).padStart(2, '0');
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  const mo = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = vn.getUTCFullYear();
  return `${hh}:${mm} · ${dd}/${mo}/${yyyy} (GMT+7)`;
}

export function fieldMissingReasonLabel(reason: string): string {
  const labels: Record<string, string> = {
    DEFECT_NOT_OBSERVED: 'Ghi nhận không thấy lỗi tại hiện trường',
    SITE_INACCESSIBLE: 'Ghi nhận không tiếp cận được vị trí',
    MEASUREMENT_MISSING: 'Chưa có số đo hiện trường',
    REQUIRED_MEASUREMENT_MISSING: 'Thiếu loại số đo bắt buộc',
    MEASUREMENT_VALUE_UNKNOWN: 'Giá trị số đo chưa xác định',
    LOCATION_UNKNOWN: 'Chưa có bằng chứng vị trí',
    GPS_SOURCE_BINDING_UNAVAILABLE: 'Nguồn GPS chưa liên kết được với nhiệm vụ',
    LOCATION_PROOF_CONTRADICTORY: 'Bằng chứng vị trí không nhất quán',
    POSITION_CHECKLIST_INSUFFICIENT: 'Đối chiếu vị trí chưa đủ',
    EVIDENCE_MISSING: 'Chưa có ảnh bằng chứng',
    EVIDENCE_UPLOAD_NOT_CREATED: 'Ảnh chưa có lượt tải lên',
    EVIDENCE_PENDING: 'Ảnh đang chờ máy chủ xác minh',
    AFTER_CAPTURE_PROVENANCE_INSUFFICIENT: 'Ảnh sau sửa chưa đủ nguồn gốc chụp',
    AFTER_EVIDENCE_MISSING: 'Chưa có ảnh sau sửa',
    AFTER_ATTEMPT_BINDING_UNAVAILABLE: 'Ảnh sau sửa chưa liên kết được lượt sửa chữa',
    CURRENT_REVIEW_MISSING: 'Hồ sơ đã liên kết lượt sửa chữa và đang chờ PM đánh giá',
    CURRENT_REVIEW_NOT_ACCEPTED: 'Lượt sửa chữa chưa được PM chấp nhận',
    FINAL_CONFIRMATION_NOT_EFFECTIVE: 'Chưa có xác nhận hoàn tất có hiệu lực',
    REPAIR_ITEM_NOT_CURRENT: 'Lượt sửa chữa hiện tại đã thay đổi',
    CURRENT_BINDING_UNAVAILABLE: 'Chưa có liên kết lượt sửa chữa hiện hành',
    NOT_CURRENT_EFFECTIVE_SUBMISSION: 'Hồ sơ này không phải bản nộp hiện hành',
  };
  return labels[reason] ?? 'Cần đối chiếu thông tin còn thiếu với quản lý';
}

export function fieldMissingReasonLabels(reasons: string[] | null | undefined): string[] { return [...new Set((reasons ?? []).filter(Boolean).map(fieldMissingReasonLabel))]; }

/**
 * The top-level missingReasons field is an immutable intake snapshot. When
 * currentRepair is present, its reasons describe the live repair state and
 * must be used for the current UI. This prevents the historical
 * AFTER_ATTEMPT_BINDING_UNAVAILABLE snapshot from being shown as an active
 * missing AFTER photo after the server has verified and linked that photo.
 */
export function fieldSubmissionMissingReasons(submission: Pick<FieldSubmissionViewFact, 'missingReasons' | 'currentRepair'>): string[] {
  const current = submission.currentRepair?.missingReasons;
  return Array.isArray(current) ? current.filter((reason): reason is string => typeof reason === 'string' && !!reason.trim()) : (submission.missingReasons ?? []);
}

export function fieldSubmissionMissingReasonLabels(submission: Pick<FieldSubmissionViewFact, 'missingReasons' | 'currentRepair'>): string[] {
  return fieldMissingReasonLabels(fieldSubmissionMissingReasons(submission));
}

/** Current repair projection takes precedence over the immutable intake snapshot. */
export function fieldSubmissionStatusLabel(submission: Pick<FieldSubmissionViewFact, 'id' | 'readiness' | 'missingReasons' | 'currentRepair'>): string {
  const current = submission.currentRepair?.missingReasons;
  if (Array.isArray(current)) {
    if (current.length === 0) {
      return submission.currentRepair?.effectiveSubmissionId === submission.id && submission.currentRepair?.attemptId
        ? 'Đã liên kết lượt sửa chữa'
        : 'Đã gửi hồ sơ';
    }
    return fieldMissingReasonLabel(current[0] ?? '');
  }
  return fieldSubmissionReadinessLabel(submission.readiness, submission.missingReasons);
}

export function fieldTaskReadOnly(status: string | null | undefined): boolean { return status === 'Submitted' || status === 'Completed'; }

export function fieldSubmissionSummary(status: string | null | undefined, readiness: string | null | undefined): string {
  if (fieldTaskReadOnly(status)) return readiness === 'INCOMPLETE' ? 'Đã nộp; máy chủ ghi nhận còn thiếu thông tin.' : 'Đã nộp; chỉ đọc kết quả máy chủ.';
  return readiness === 'INCOMPLETE' ? 'Hồ sơ chưa đủ theo kiểm tra máy chủ.' : 'Chưa có kết quả đầy đủ từ máy chủ.';
}

export function fieldEvidenceActionModel(status: string | null | undefined, captureBlock: string | null, captureCount: number) {
  const readOnly = status === 'Submitted' || status === 'Completed';
  const canCapture = !readOnly && !captureBlock;
  return { readOnly, canCapture, canUpload: canCapture && captureCount > 0, statusLabel: fieldTaskStatusLabel(status), blockReason: captureBlock ?? null };
}

export function fieldMeasurementTitle(type: string) {
  return ({Area:'Diện tích hư hại',SlabFaultingHeight:'Độ chênh tấm',ShoulderErosionExtent:'Kích thước xói lở',DepressionDepth:'Độ sâu chỗ lõm',DepressionLength:'Chiều dài chỗ lõm',DepressionWidth:'Chiều rộng chỗ lõm'} as Record<string,string>)[type] ?? 'Số đo thực tế';
}

export function fieldEvidenceStatus(capture: { verified?: boolean; completed?: boolean; cancelState?: string; upload?: { status?: string; failureCode?: string | null } }) {
  const status = capture.upload?.status;
  if (capture.cancelState === 'REQUESTED' || capture.cancelState === 'UNKNOWN') return { label: 'Chưa rõ kết quả hủy · cần đối soát', variant: 'status-pending' as const };
  if (capture.cancelState === 'CONFIRMED' || (status === 'FAILED' && capture.upload?.failureCode === 'upload_cancelled')) return { label: 'Đã hủy phiên tải', variant: 'status-pending' as const };
  if (!status) return { label: 'Đã lưu trên thiết bị', variant: 'status-pending' as const };
  if (status === 'PENDING') return { label: 'Đang chờ tải lên', variant: 'status-pending' as const };
  if (status === 'UPLOADING') return { label: 'Đang tải lên', variant: 'status-pending' as const };
  if (status === 'VERIFYING') return { label: 'Đang xác minh', variant: 'status-pending' as const };
  if (status === 'VERIFIED') return capture.verified ? { label: 'Máy chủ đã xác minh', variant: 'approved' as const } : { label: 'Đang đối soát ảnh', variant: 'status-pending' as const };
  if (status === 'FAILED') return { label: 'Máy chủ không xác minh được ảnh', variant: 'rejected' as const };
  const safeStatus = status.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'UNKNOWN';
  return { label: `Máy chủ trả mã chưa có diễn giải: ${safeStatus}`, variant: 'status-pending' as const };
}

export function fieldPhotoFeedback(capture: FieldDraft['captures'][number], active: boolean, transferPercent?: number) {
  const blocked=!!capture.cancelState||capture.upload?.status==='FAILED';
  const verified=!blocked&&!!capture.verified;
  const checking=!verified&&(capture.completed||capture.upload?.status==='VERIFYING'||capture.upload?.status==='VERIFIED');
  const partSize=capture.upload?.partSizeBytes??0;
  const confirmed=capture.parts.reduce((sum,part)=>sum+Math.max(0,Math.min(partSize,capture.size-(part.partNumber-1)*partSize)),0);
  const percent=blocked||verified?null:checking?100:active&&Number.isFinite(transferPercent)?Math.max(0,Math.min(100,Math.floor(transferPercent!))):active&&partSize>0&&capture.size>0?Math.min(100,Math.floor(100*confirmed/capture.size)):null;
  return {verified,busy:active&&!blocked&&!verified,label:blocked?'Cần kiểm tra':verified?'Đã xác minh':checking?'Đang kiểm tra':active?'Đang tải':'Chờ tải',percent};
}

export function fieldAwaitingRepairLink(readiness: string | null | undefined, reasons?: string[] | null) {
  return readiness === 'INCOMPLETE' && reasons?.length === 1 && reasons[0] === 'AFTER_ATTEMPT_BINDING_UNAVAILABLE';
}

/** API-080 identifies the current attempt. API-084 checks the submission lineage when available. */
export function fieldSubmissionLinked(submission: FieldSubmissionViewFact, repair: CrewRepairContext | null | undefined): boolean {
  const attempt = repair?.attempt;
  if (!repair || !attempt?.attemptId || attempt.effectiveSubmissionId !== submission.id) return false;
  const facts = submission.currentRepair;
  if (facts === undefined) return true;
  return !!facts && facts.isEffectiveSubmission && facts.effectiveSubmissionId === submission.id &&
    facts.attemptId === attempt.attemptId && facts.itemId === repair.itemId &&
    facts.bindingId === repair.bindingId && facts.itemVersion === repair.itemVersion;
}

export function fieldSubmissionReadinessLabel(readiness: string | null | undefined, reasons?: string[] | null) {
  if (fieldAwaitingRepairLink(readiness, reasons)) return 'Chờ liên kết lượt sửa chữa';
  return readiness === 'READY' ? 'Đủ thông tin theo máy chủ' : readiness === 'INCOMPLETE' ? 'Cần bổ sung thông tin' : 'Chưa xác nhận độ đầy đủ';
}
