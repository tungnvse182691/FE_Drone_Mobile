import type { File } from 'expo-file-system';
import type { DocumentPickerAsset } from 'expo-document-picker';
import type { B6UploadSource } from './droneB6Api';
import { Sha256 } from './droneSha256';

const MP4_HEADER_LIMIT = 4 * 1024;
const MP4_BRANDS = /^(?:isom|iso[2-9]|mp4[12]|avc1|hvc1|hev1|dash|M4V |MSNV)$/;

export interface B6FilePreparationTiming {
  step: 'mp4Header' | 'sha256Native' | 'sha256Js';
  elapsedMs: number;
  ok: boolean;
}

async function readNativeBytes(handle: ReturnType<File['open']>, length: number, assertCurrent: () => void) {
  let assembled: Uint8Array | undefined;
  let read = 0;
  while (read < length) {
    assertCurrent();
    const remaining = length - read;
    const chunk = await handle.readBytes(remaining);
    assertCurrent();
    if (!chunk.byteLength || chunk.byteLength > remaining) throw new Error('b6_file_size_changed');
    // Expo returns bytes owned independently of the file handle.
    if (!assembled && chunk.byteLength === length) return chunk;
    assembled ??= new Uint8Array(length);
    assembled.set(chunk, read);
    read += chunk.byteLength;
  }
  return assembled ?? new Uint8Array(0);
}

function hasMp4FileType(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const code = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  let offset = 0;
  while (offset + 8 <= bytes.byteLength) {
    const type = code(offset + 4);
    let size = view.getUint32(offset);
    let headerSize = 8;
    if (size === 1) {
      headerSize = 16;
      if (offset + headerSize > bytes.byteLength || view.getUint32(offset + 8) !== 0) return false;
      size = view.getUint32(offset + 12);
    }
    const end = offset + size;
    if (size < headerSize || end > bytes.byteLength) return false;
    if (type === 'ftyp') {
      const majorBrand = offset + headerSize;
      const compatibleBrands = majorBrand + 8;
      if (compatibleBrands > end || (end - compatibleBrands) % 4 !== 0) return false;
      if (MP4_BRANDS.test(code(majorBrand))) return true;
      for (let brand = compatibleBrands; brand < end; brand += 4) {
        if (MP4_BRANDS.test(code(brand))) return true;
      }
      return false;
    }
    if (!['free', 'skip', 'wide'].includes(type)) return false;
    offset = end;
  }
  return false;
}

export async function prepareDroneB6File(
  webFile: DocumentPickerAsset['file'],
  nativeFile: File | null,
  assertCurrent: () => void,
  onTiming?: (sample: B6FilePreparationTiming) => void,
): Promise<{ source: B6UploadSource; checksumSha256: string }> {
  const sizeBytes = webFile?.size ?? nativeFile?.size ?? 0;
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) throw new Error('b6_file_size_invalid');

  const timed = async <T>(step: B6FilePreparationTiming['step'], operation: () => Promise<T>) => {
    if (!onTiming) return operation();
    const now = () => globalThis.performance?.now() ?? Date.now();
    const started = now();
    let ok = false;
    try {
      const result = await operation();
      ok = true;
      return result;
    } finally {
      onTiming({ step, elapsedMs: now() - started, ok });
    }
  };
  const source: B6UploadSource = {
    sizeBytes,
    async readRange(start, end) {
      assertCurrent();
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || end > sizeBytes) {
        throw new Error('b6_file_size_changed');
      }
      if (webFile) {
        const bytes = new Uint8Array(await webFile.slice(start, end).arrayBuffer());
        assertCurrent();
        if (bytes.byteLength !== end - start) throw new Error('b6_file_size_changed');
        return bytes;
      }
      if (!nativeFile || nativeFile.size !== sizeBytes) throw new Error('b6_file_size_changed');
      const handle = nativeFile.open();
      try {
        handle.offset = start;
        const bytes = await readNativeBytes(handle, end - start, assertCurrent);
        assertCurrent();
        if (nativeFile.size !== sizeBytes) throw new Error('b6_file_size_changed');
        return bytes;
      } finally {
        handle.close();
      }
    },
  };

  // Sniff the container before hashing. The server verifies the actual video and GPS data.
  const headerLength = Math.min(sizeBytes, MP4_HEADER_LIMIT);
  await timed('mp4Header', async () => {
    const header = await source.readRange(0, headerLength);
    assertCurrent();
    if (!hasMp4FileType(header)) throw new Error('b6_original_mp4_required');
  });
  assertCurrent();

  if (!webFile && typeof nativeFile?.digest === 'function') {
    const checksumSha256 = await timed('sha256Native', async () => {
      const checksum = await nativeFile.digest('SHA-256');
      assertCurrent();
      if (nativeFile.size !== sizeBytes || !/^[a-f0-9]{64}$/i.test(checksum)) throw new Error('b6_file_checksum_invalid');
      return checksum.toLowerCase();
    });
    return { source, checksumSha256 };
  }

  const checksumSha256 = await timed('sha256Js', async () => {
    const hash = new Sha256();
    const chunkSize = 256 * 1024;
    if (!webFile && nativeFile?.size !== sizeBytes) throw new Error('b6_file_size_changed');
    const handle = webFile ? null : nativeFile!.open();
    try {
      if (handle) handle.offset = 0;
      for (let start = 0; start < sizeBytes; start += chunkSize) {
        const end = Math.min(sizeBytes, start + chunkSize);
        const bytes = handle
          ? await readNativeBytes(handle, end - start, assertCurrent)
          : await source.readRange(start, end);
        assertCurrent();
        hash.update(bytes);
      }
      if (handle && nativeFile?.size !== sizeBytes) throw new Error('b6_file_size_changed');
      return hash.digest();
    } finally {
      handle?.close();
    }
  });
  return { source, checksumSha256 };
}
