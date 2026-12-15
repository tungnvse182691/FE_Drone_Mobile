import type { File } from 'expo-file-system';
import type { DocumentPickerAsset } from 'expo-document-picker';
import type { B6UploadSource } from './droneB6Api';
import { Sha256 } from './droneSha256';

const MP4_HEADER_LIMIT = 4 * 1024;
const MP4_BRANDS = /^(?:isom|iso[2-9]|mp4[12]|avc1|hvc1|hev1|dash|M4V |MSNV)$/;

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
): Promise<{ source: B6UploadSource; checksumSha256: string }> {
  const sizeBytes = webFile?.size ?? nativeFile!.size;
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) throw new Error('b6_file_size_invalid');

  const source: B6UploadSource = {
    sizeBytes,
    async readRange(start, end) {
      assertCurrent();
      if (webFile) return new Uint8Array(await webFile.slice(start, end).arrayBuffer());
      if (!nativeFile || nativeFile.size !== sizeBytes) throw new Error('b6_file_size_changed');
      const handle = nativeFile.open();
      try {
        handle.offset = start;
        const bytes = new Uint8Array(end - start);
        let read = 0;
        while (read < bytes.byteLength) {
          assertCurrent();
          const chunk = await handle.readBytes(bytes.byteLength - read);
          assertCurrent();
          if (!chunk.byteLength) throw new Error('b6_file_size_changed');
          bytes.set(chunk, read);
          read += chunk.byteLength;
        }
        return bytes;
      } finally {
        handle.close();
      }
    },
  };

  // Sniff the container before hashing. The server verifies the actual video and GPS data.
  const headerLength = Math.min(sizeBytes, MP4_HEADER_LIMIT);
  const header = await source.readRange(0, headerLength);
  assertCurrent();
  if (header.byteLength !== headerLength) throw new Error('b6_file_size_changed');
  if (!hasMp4FileType(header)) throw new Error('b6_original_mp4_required');

  if (typeof nativeFile?.digest === 'function') {
    const checksum = await nativeFile.digest('SHA-256');
    assertCurrent();
    if (nativeFile.size !== sizeBytes || !/^[a-f0-9]{64}$/i.test(checksum)) throw new Error('b6_file_checksum_invalid');
    return { source, checksumSha256: checksum.toLowerCase() };
  }

  const hash = new Sha256();
  const chunkSize = 256 * 1024;
  for (let start = 0; start < sizeBytes; start += chunkSize) {
    const end = Math.min(sizeBytes, start + chunkSize);
    const bytes = await source.readRange(start, end);
    assertCurrent();
    if (bytes.byteLength !== end - start) throw new Error('b6_file_size_changed');
    hash.update(bytes);
  }
  return { source, checksumSha256: hash.digest() };
}
