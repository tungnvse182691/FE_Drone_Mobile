/** Shared Operator multipart transport for B6 uploads. */
import type { AxiosResponse } from 'axios';
import { apiClient } from './client';

export interface UploadSessionResponseDto {
  id: string;
  fileId: string;
  status: string;
  partSizeBytes: number;
  expiresAt: string;
  version: string;
  failureCode?: string | null;
}

export interface UploadPartUrlItemDto {
  partNumber: number;
  url: string;
  expiresAt: string;
}

export interface UploadPartUrlsResponseDto {
  parts: UploadPartUrlItemDto[];
}

export interface CompletedUploadPartDto {
  partNumber: number;
  etag: string;
}

export interface FileMetadataResponseDto {
  id: string;
  status: string;
  checksumSha256: string;
  mediaType: string;
  sizeBytes: number;
  version: string;
}

export function formatStrongIfMatch(version: string): string {
  const clean = version.trim().replace(/^"+|"+$/g, '');
  return `"${clean}"`;
}

export function extractEtagFromResponse(response: AxiosResponse, requireHeader = false): string {
  const raw = response.headers?.etag || response.headers?.ETag;
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw.trim();
  }
  if (requireHeader) return '""';
  const bodyVersion = (response.data as { version?: string })?.version;
  if (typeof bodyVersion === 'string' && bodyVersion.trim().length > 0) {
    return formatStrongIfMatch(bodyVersion);
  }
  return '""';
}

/**
 * API-234: GET /api/v1/uploads/{uploadId}
 * Đọc phiên tải lên (GetSession) để lấy version mới nhất hoặc kiểm tra trạng thái.
 */
export async function getOperatorUploadSessionReal(
  uploadId: string,
  signal?: AbortSignal,
): Promise<UploadSessionResponseDto> {
  const res = await apiClient.get<UploadSessionResponseDto>(`/uploads/${encodeURIComponent(uploadId)}`, { signal });
  return res.data;
}

/**
 * API-236: POST /api/v1/uploads/{uploadId}/part-urls
 * Lấy presigned URLs (GetPartUrls) để PUT các phần của tệp.
 */
export async function getOperatorUploadPartUrlsReal(
  uploadId: string,
  partNumbers: number[],
  idempotencyKey: string,
  signal?: AbortSignal,
): Promise<UploadPartUrlsResponseDto> {
  const res = await apiClient.post<UploadPartUrlsResponseDto>(
    `/uploads/${encodeURIComponent(uploadId)}/part-urls`,
    { partNumbers },
    { headers: { 'Idempotency-Key': idempotencyKey }, signal },
  );
  return res.data;
}

/**
 * API-235: POST /api/v1/uploads/{uploadId}/complete
 * Báo hoàn tất tải lên tất cả các phần để máy chủ kích hoạt worker xác minh toàn vẹn.
 */
export async function completeOperatorUploadReal(
  uploadId: string,
  payload: {
    parts: CompletedUploadPartDto[];
    checksumSha256: string;
  },
  ifMatch: string,
  idempotencyKey: string,
  signal?: AbortSignal,
): Promise<UploadSessionResponseDto> {
  const res = await apiClient.post<UploadSessionResponseDto>(
    `/uploads/${encodeURIComponent(uploadId)}/complete`,
    payload,
    {
      signal,
      headers: {
        'Idempotency-Key': idempotencyKey,
        'If-Match': formatStrongIfMatch(ifMatch),
      },
    },
  );
  return res.data;
}

/**
 * API-029: GET /api/v1/files/{fileId}
 * Đọc metadata tệp (GetFileMetadata) sau khi đã xác minh xong.
 */
export async function getOperatorFileMetadataReal(
  fileId: string,
  signal?: AbortSignal,
): Promise<FileMetadataResponseDto> {
  const res = await apiClient.get<FileMetadataResponseDto>(`/files/${encodeURIComponent(fileId)}`, { signal });
  return res.data;
}
