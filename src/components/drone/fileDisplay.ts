/** Decimal units: match the KB/MB labels used by the document picker. */
export function formatVideoBytes(bytes: number): string {
  return bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1).replace('.', ',')} MB`
    : bytes >= 1_000 ? `${(bytes / 1_000).toFixed(1).replace('.', ',')} KB`
    : `${bytes.toLocaleString('vi-VN')} B`;
}

export function videoPreparationError(error: unknown): string {
  const code = error instanceof Error ? error.message : '';
  if (code === 'drone_file_storage_low') {
    const space = error as Error & { requiredBytes?: number; availableBytes?: number };
    const detail = typeof space.requiredBytes === 'number' && typeof space.availableBytes === 'number'
      ? ` Cần khoảng ${formatVideoBytes(space.requiredBytes)} trống; hiện còn ${formatVideoBytes(space.availableBytes)}.` : '';
    return `Thiết bị không đủ chỗ để sao lưu và bảo vệ video.${detail} Dọn tệp cũ hoặc chọn video nhỏ hơn. Tệp gốc và lựa chọn trước vẫn được giữ.`;
  }
  if (code === 'drone_file_storage_unavailable') return 'Chưa kiểm tra được dung lượng trống trên thiết bị. Tệp gốc vẫn được giữ; hãy thử lại.';
  if (['drone_file_cached_task_missing', 'drone_file_cached_task_invalid', 'drone_file_task_invalid'].includes(code)) return 'Chưa có đủ thông tin nhiệm vụ trên máy. Kết nối lại và mở nhiệm vụ trước khi thêm tệp. Tệp gốc vẫn được giữ.';
  if (code === 'drone_file_size_invalid') return 'Không đọc được kích thước tệp hoặc tệp vượt giới hạn. Chọn lại video MP4 trên thiết bị.';
  if (code === 'drone_file_name_invalid') return 'Tên tệp không hợp lệ: tối đa 255 ký tự và không chứa đường dẫn hay ký tự đặc biệt (/ \\ : * ? " < > |). Đổi tên tệp trên thiết bị rồi chọn lại.';
  if (code === 'drone_file_invalid') return 'Chọn tệp video có đuôi .mp4.';
  if (code === 'drone_file_copy_incomplete') return 'Bản sao tệp chưa đầy đủ. Tệp gốc vẫn được giữ. Với video trên Drive, tải về thiết bị rồi chọn lại.';
  return 'Không lưu được tệp đầy đủ. Tệp gốc và lựa chọn trước vẫn được giữ. Kiểm tra dung lượng, kết nối Drive và quyền đọc rồi chọn lại video MP4.';
}
