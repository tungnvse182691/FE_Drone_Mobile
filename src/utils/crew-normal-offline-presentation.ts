import type { NormalDossierSyncStage } from '../api/crewNormalOffline';

type NormalAction = 'before' | 'assessment' | 'start' | 'finish' | 'after' | 'seal' | 'sync';

export const normalOfflineSyncProgress: Record<NormalDossierSyncStage | 'preparing', string> = {
  preparing: 'Đang kiểm tra hồ sơ đã lưu.',
  upload_recover: 'Đang phục hồi lượt tải ảnh.',
  upload_urls: 'Đang chuẩn bị tải ảnh.',
  upload_put: 'Đang tải ảnh bằng chứng.',
  upload_complete: 'Đang xác nhận ảnh đã tải.',
  upload_verify: 'Đang chờ máy chủ xác minh ảnh.',
  assignment: 'Đang kiểm tra phân công với máy chủ.',
  batch_receipt: 'Đang gửi gói đã ký.',
  reconcile: 'Đang đối soát biên nhận.',
  closeout: 'Đang hoàn tất nộp hồ sơ sửa chữa.',
};

export function syncStageFailure(stage: NormalDossierSyncStage | 'preparing', error: unknown) {
  const e = error as { code?: string; response?: unknown };
  if (e?.response || !['ERR_NETWORK','ETIMEDOUT','ECONNABORTED'].includes(e?.code ?? '')) return;
  if (stage === 'assignment') return 'Chưa kết nối được để kiểm tra phân công. Lần này chưa gửi gói. Hồ sơ vẫn được lưu trên máy.';
  if (stage === 'batch_receipt') return 'Chưa nhận được biên nhận của gói đã gửi. Hãy đối soát trước khi gửi lại.';
  if (stage === 'reconcile') return 'Chưa đọc được kết quả từng thao tác. Hồ sơ vẫn được giữ để đối soát.';
}

/** Presentation only. Existing workflow handlers validate authority and evidence. */
export function normalOfflinePresentation(input: {
  step: number; beforeReady: boolean; afterReady: boolean; phase: string | null;
  operationsConfirmed: boolean; submitted: boolean;
}) {
  const {step, beforeReady, afterReady, phase, operationsConfirmed, submitted} = input;
  const action: NormalAction | null = submitted ? null : phase ? 'sync' : step < 1 ? beforeReady ? 'assessment' : 'before'
    : step === 1 ? 'start' : step === 2 ? 'finish' : afterReady ? 'seal' : 'after';
  const content: Record<NormalAction, {title: string; status: string; summary: string}> = {
    before: {title:'Mở số đo và ảnh trước sửa',status:'Chuẩn bị đánh giá',summary:'Lưu số đo và ảnh trước sửa trước khi ghi nhận đánh giá.'},
    assessment: {title:'Lưu đánh giá trên thiết bị',status:'Chuẩn bị đánh giá',summary:'Kiểm tra số đo và ảnh trước sửa, rồi lưu đánh giá.'},
    start: {title:'Bắt đầu thi công',status:'Đã lưu đánh giá trên thiết bị',summary:'Ghi nhận bắt đầu khi thực tế sẵn sàng thi công.'},
    finish: {title:'Kết thúc thi công',status:'Đang thi công trên thiết bị',summary:'Chỉ ghi nhận kết thúc khi đã hoàn thành thi công thực tế.'},
    after: {title:'Mở ảnh sau sửa',status:'Đã kết thúc trên thiết bị',summary:'Bổ sung ảnh sau sửa để chuẩn bị ký hồ sơ.'},
    seal: {title:'Ký và lưu hồ sơ',status:'Sẵn sàng ký hồ sơ',summary:'Ảnh đã có trong bản lưu. Ký để giữ nguyên hồ sơ trước khi đồng bộ.'},
    sync: {title:'Đồng bộ hồ sơ khi có mạng',status:phase === 'REJECTED' ? 'Hồ sơ cần xử lý' : operationsConfirmed ? 'Cần nộp hồ sơ sửa chữa' : 'Đã ký · Chờ đồng bộ',
      summary:phase === 'REJECTED' ? 'Hồ sơ đã ký vẫn được giữ. Mở Đồng bộ để kiểm tra kết quả.' : operationsConfirmed
        ? 'Các mốc thi công đã được xác nhận. Khi có mạng, tiếp tục gửi ảnh và nộp hồ sơ tại đây.'
        : 'Hồ sơ đã ký được giữ trên thiết bị. Khi có mạng, có thể gửi ngay tại đây.'},
  };
  const current = action ? content[action] : {title:'',status:'Đã nộp hồ sơ sửa chữa',summary:'Theo dõi kết quả đánh giá từ quản lý. Hồ sơ đã nộp chưa phải kết quả nghiệm thu.'};
  const activeIndex = action === 'before' || action === 'assessment' ? 0 : action === 'start' ? 1 : action === 'finish' ? 2 : action === 'after' ? 3 : action === 'seal' ? 4 : 5;
  const steps = ['Đánh giá hiện trường','Bắt đầu thi công','Kết thúc thi công','Ảnh sau sửa chữa','Ký và lưu hồ sơ','Đồng bộ hồ sơ'].map((label,index) => {
    const confirmed = index < 3 && operationsConfirmed || index === 5 && submitted;
    const saved = index < 3 ? step > index || !!phase : index === 3 ? afterReady : index === 4 ? !!phase : false;
    const state = confirmed ? 'Máy chủ đã xác nhận' : index === 4 && phase ? 'Đã ký' : saved ? 'Đã lưu trên thiết bị'
      : index === 5 && phase === 'RECONCILED' ? operationsConfirmed ? 'Cần nộp hồ sơ' : 'Cần đối soát'
        : index === 5 && phase ? phase === 'REJECTED' ? 'Cần xử lý' : 'Chờ đồng bộ' : 'Chưa thực hiện';
    return {label,state,done:confirmed || saved,current:!submitted && index === activeIndex};
  });
  return {...current,action,steps};
}
