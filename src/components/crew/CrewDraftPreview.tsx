import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { MaterialIcons } from '@expo/vector-icons';
import { randomUUID } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { SafeAreaScreen } from '../SafeAreaScreen';
import { AppHeader } from '../AppHeader';
import { fieldMeasurementTitle } from '../../utils/crew-field-presentation';
import { displayCode } from '../../utils/display-code';
import { DisplayCodeText } from '../DisplayCodeText';
import { Button } from '../Button';
import { openDatabase } from '../../offline/database';
import { decodeFieldDraft, currentFieldContext, type FieldCapture } from '../../api/crewFieldDraft';
import { readCrewPhotoBytes } from '../../api/crewMediaVault';
import { createCrewEvidencePreviewCache, crewEvidencePreviewMessage, type CrewPreviewEvidence } from '../../api/crewEvidencePreview';
import { isCrewResourceId } from '../../api/crewApi';
import { sha256HexOfBytes } from '../../api/uploads';
import type { CrewLocalDraftSummary } from '../../api/crewLocalDrafts';
import { sameQueueIdentity, type QueueIdentity } from '../../offline/upload-queue';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../design-tokens';

export type CrewDraftPhotoPresentation = {
  captureOriginId: string;
  purpose: FieldCapture['purpose'];
  capturedAt: string | null;
  verified: boolean;
  mediaType: string;
  sizeBytes: number;
  checksumSha256: string;
  fileId?: string;
  localAvailable: boolean;
};

async function readExactDraft(identity: QueueIdentity, row: CrewLocalDraftSummary) {
  const guard = () => {
    if (identity.role !== 'REPAIR_CREW' || !sameQueueIdentity(identity)) throw Error('crew_session_changed');
  };
  guard();
  const key = `t05b:${JSON.stringify([identity.environment, identity.actor, row.projectId, row.taskId])}`;
  if (row.id !== key && !row.id.startsWith(key + ':')) throw Error('field_draft_invalid');
  const stored = await openDatabase().getFirstAsync<{ payload: string }>(
    'SELECT payload FROM local_draft WHERE id = ? AND kind = ?', row.id, 'T05B_FIELD',
  );
  guard();
  if (!stored) throw Error('field_draft_invalid');
  const draft = decodeFieldDraft(stored.payload);
  if (draft.actor !== identity.actor || draft.environment !== identity.environment ||
      draft.projectId !== row.projectId || draft.taskId !== row.taskId || typeof draft.scope !== 'string') {
    throw Error('field_draft_invalid');
  }
  const scoped = key + ':' + JSON.stringify(draft.scope);
  if (row.id !== key && row.id !== scoped && !row.id.startsWith(scoped + ':')) throw Error('field_draft_invalid');
  if (draft.scope !== identity.scope) {
    const claims = JSON.parse(draft.scope);
    if (!Array.isArray(claims) || claims.length !== 2 || claims[0] !== identity.actor ||
        typeof claims[1] !== 'string' || !claims[1]) throw Error('field_draft_invalid');
  }
  guard();
  return { draft, guard };
}

/** Exact retained row, read-only. Never selects a different generation, restores,
 * reads media bytes or interprets a stored command as its current outcome. */
export async function readCrewDraftPresentation(identity: QueueIdentity, row: CrewLocalDraftSummary) {
  const guard = () => {
    if (identity.role !== 'REPAIR_CREW' || !sameQueueIdentity(identity)) throw Error('crew_session_changed');
  };
  guard();
  const key = `t05b:${JSON.stringify([identity.environment, identity.actor, row.projectId, row.taskId])}`;
  if (row.id !== key && !row.id.startsWith(key + ':')) throw Error('field_draft_invalid');
  const stored = await openDatabase().getFirstAsync<{ payload: string }>(
    'SELECT payload FROM local_draft WHERE id = ? AND kind = ?', row.id, 'T05B_FIELD',
  );
  guard();
  if (!stored) throw Error('field_draft_invalid');
  const draft = decodeFieldDraft(stored.payload);
  if (draft.actor !== identity.actor || draft.environment !== identity.environment ||
      draft.projectId !== row.projectId || draft.taskId !== row.taskId || typeof draft.scope !== 'string') {
    throw Error('field_draft_invalid');
  }
  const scoped = key + ':' + JSON.stringify(draft.scope);
  if (row.id !== key && row.id !== scoped && !row.id.startsWith(scoped + ':')) throw Error('field_draft_invalid');
  if (draft.scope !== identity.scope) {
    const claims = JSON.parse(draft.scope);
    if (!Array.isArray(claims) || claims.length !== 2 || claims[0] !== identity.actor ||
        typeof claims[1] !== 'string' || !claims[1]) throw Error('field_draft_invalid');
  }
  const photos = draft.captures.map(c => {
    const photo: CrewDraftPhotoPresentation = {
      captureOriginId: c.id,
      purpose: c.purpose,
      capturedAt: c.capturedAt,
      verified: c.verified === true,
      mediaType: c.mediaType,
      sizeBytes: c.size,
      checksumSha256: c.checksum,
      fileId: c.upload?.status === 'VERIFIED' && isCrewResourceId(c.upload.fileId) ? c.upload.fileId : undefined,
      localAvailable: Boolean(c.vault || (c.localOnly && c.uri.startsWith('file:///'))),
    };
    // Keep the presentation object free of private media identifiers when it is
    // serialized by logs or tests, while retaining them for an explicit tap.
    Object.defineProperties(photo, {
      checksumSha256: { value: c.checksum, enumerable: false },
      mediaType: { value: c.mediaType, enumerable: false },
      sizeBytes: { value: c.size, enumerable: false },
      fileId: { value: photo.fileId, enumerable: false },
    });
    return photo;
  });
  return {
    measurements: draft.measurements.map(m => ({ type: m.type, value: m.value, unit: m.unit })),
    photos,
  };
}
/** Returns the exact capture from the selected retained draft. This helper is
 * intentionally scoped to the authenticated actor and row, so preview code
 * never opens an arbitrary URI supplied by the UI. */
export async function readCrewDraftCapture(identity: QueueIdentity, row: CrewLocalDraftSummary, captureOriginId: string) {
  const { draft, guard } = await readExactDraft(identity, row);
  const capture = draft.captures.find(item => item.id === captureOriginId);
  guard();
  if (!capture) throw Error('field_capture_invalid');
  return capture;
}

async function writePreviewBytes(bytes: Uint8Array, mediaType: string): Promise<string> {
  const file = new File(Paths.cache, `crew-draft-preview-${randomUUID()}.${mediaType === 'image/png' ? 'png' : 'jpg'}`);
  try {
    file.create();
    await file.write(bytes);
    if (!file.exists || file.size !== bytes.byteLength) throw Error('field_preview_write');
    return file.uri;
  } finally {
    bytes.fill(0);
  }
}

function purposeLabel(purpose: FieldCapture['purpose']) {
  return purpose === 'BEFORE' ? 'Trước sửa' : purpose === 'AFTER' ? 'Sau sửa' : 'Đo kiểm';
}

type DraftPhoto = CrewDraftPhotoPresentation;
type ActivePreview = { photo: DraftPhoto; uri?: string; phase: 'loading' | 'ready' | 'error'; percent?: number; message?: string };

export function CrewDraftPreview({ identity, row, onClose }: { identity: QueueIdentity; row: CrewLocalDraftSummary; onClose: () => void }) {
  const [content, setContent] = useState<Awaited<ReturnType<typeof readCrewDraftPresentation>> | null>(null);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [thumbs, setThumbs] = useState<Record<string, string | undefined>>({});
  const [activePreview, setActivePreview] = useState<ActivePreview | null>(null);
  const [loadingPhoto, setLoadingPhoto] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  const thumbRequest = useRef<AbortController | null>(null);
  const localFiles = useRef(new Set<string>());
  const [cache] = useState(createCrewEvidencePreviewCache);

  useEffect(() => {
    let active = true;
    setContent(null); setError(false); setThumbs({}); setActivePreview(null);
    void readCrewDraftPresentation(identity, row).then(value => {
      if (active && sameQueueIdentity(identity)) setContent(value);
    }).catch(() => { if (active && sameQueueIdentity(identity)) setError(true); });
    return () => { active = false; };
  }, [identity, row, revision]);

  useEffect(() => () => {
    request.current?.abort();
    thumbRequest.current?.abort();
    cache.release();
    for (const uri of localFiles.current) {
      try { const file = new File(uri); if (file.exists) file.delete(); } catch { /* cache cleanup is best effort */ }
    }
    localFiles.current.clear();
  }, [cache]);

  const openPhoto = async (photo: DraftPhoto, forThumbnail = false, thumbnailSignal?: AbortSignal) => {
    const key = photo.captureOriginId;
    if (loadingPhoto === key && !forThumbnail) return;
    if (!forThumbnail) {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setLoadingPhoto(key);
      setActivePreview({ photo, phase: 'loading' });
      try {
        const uri = await resolvePhotoUri(photo, identity, row, cache, controller.signal, percent => {
          if (!controller.signal.aborted) setActivePreview(current => current?.photo.captureOriginId === key ? { ...current, percent } : current);
        });
        if (controller.signal.aborted) return;
        if (!photo.fileId) localFiles.current.add(uri);
        setActivePreview({ photo, uri, phase: 'ready' });
      } catch (cause) {
        if (controller.signal.aborted) return;
        setActivePreview({ photo, phase: 'error', message: crewEvidencePreviewMessage(cause) });
      } finally {
        if (request.current === controller) { request.current = null; setLoadingPhoto(null); }
      }
      return;
    }
    if (thumbs[key] !== undefined) return;
    const signal = thumbnailSignal ?? new AbortController().signal;
    try {
      const uri = await resolvePhotoUri(photo, identity, row, cache, signal);
      if (signal.aborted) return;
      if (!photo.fileId) localFiles.current.add(uri);
      setThumbs(previous => ({ ...previous, [key]: uri }));
    } catch {
      if (signal.aborted) return;
      setThumbs(previous => ({ ...previous, [key]: '' }));
    }
  };

  useEffect(() => {
    thumbRequest.current?.abort();
    if (!content) return;
    const controller = new AbortController();
    thumbRequest.current = controller;
    void (async () => {
      // Keep the preview responsive on Android. A single stalled evidence
      // request must not hold every thumbnail in an indeterminate state.
      for (const photo of content.photos) {
        if (controller.signal.aborted) return;
        await openPhoto(photo, true, controller.signal);
      }
    })();
    // `openPhoto` only reads exact retained captures and uses verified BE files.
    // The preview remains read-only and does not touch the journal or upload state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return () => {
      controller.abort();
      if (thumbRequest.current === controller) thumbRequest.current = null;
    };
  }, [content]);

  if (!sameQueueIdentity(identity)) return null;
  return <Modal visible animationType="none" onRequestClose={onClose}>
    <StatusBar style="light" />
    <SafeAreaScreen appearance="crew" scroll header={<AppHeader subtitle="Chi tiết bản lưu" showBack onBack={onClose} />}>
      <View style={styles.heading}>
        <Text style={styles.title}>Bản lưu nhiệm vụ</Text>
        <View style={styles.codeRow}>
          <MaterialIcons name="tag" size={18} color={colors.primaryDark} accessible={false} />
          <DisplayCodeText value={row.taskCode || row.taskId} label={`Mã nhiệm vụ: ${displayCode(row.taskCode || row.taskId, { prefix: 'REPAIR' })}`} style={styles.code} />
        </View>
        <Text style={styles.caption}>{row.taskKind || 'Chưa có loại nhiệm vụ trong bản lưu'}</Text>
        <Text style={styles.caption}>Bản lưu chỉ xem · kết quả đồng bộ hiện hành nằm trong Hàng đợi & lịch sử.</Text>
        {row.updatedAt ? <Text style={styles.caption}>Lưu lúc {new Date(row.updatedAt).toLocaleString('vi-VN')}</Text> : null}
      </View>
      {error ? <View style={styles.section}><Text style={styles.caption}>Không đọc được bản lưu này. Dữ liệu vẫn được giữ trên máy.</Text><Button appearance="warm" variant="secondary" title="Đọc lại bản lưu" onPress={() => setRevision(n => n + 1)} /></View> : !content ? <ActivityIndicator color={colors.brandGold} accessibilityLabel="Đang đọc bản lưu" /> : <>
        <View style={styles.section}><Text style={styles.subtitle}>Số đo · {content.measurements.length}</Text>
          {!content.measurements.length ? <Text style={styles.caption}>Chưa có số đo trong bản lưu này.</Text> : null}
          {content.measurements.map((m, i) => <View key={i} style={styles.item}><Text style={styles.label}>{fieldMeasurementTitle(m.type)}</Text><Text style={styles.caption}>{m.value === null ? 'Chưa đo' : `${m.value} ${m.unit}`}</Text></View>)}
        </View>
        <View style={styles.section}><Text style={styles.subtitle}>Ảnh · {content.photos.length}</Text>
          {!content.photos.length ? <Text style={styles.caption}>Chưa có ảnh trong bản lưu này.</Text> : null}
          {content.photos.map((photo, i) => {
            const uri = thumbs[photo.captureOriginId];
            return <Pressable key={photo.captureOriginId} accessibilityRole="button" accessibilityLabel={`Mở ảnh ${i + 1}: ${purposeLabel(photo.purpose)}`} onPress={() => void openPhoto(photo)} style={({ pressed }) => [styles.photoCard, pressed && styles.photoCardPressed]}>
              <View style={styles.thumbnail}>
                {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityLabel={`Ảnh thu nhỏ ${i + 1}`} /> : uri === undefined ? <ActivityIndicator color={colors.primaryDark} /> : <MaterialIcons name="image-not-supported" size={26} color={colors.secondary} accessible={false} />}
              </View>
              <View style={styles.photoText}>
                <Text style={styles.label}>Ảnh {i + 1} · {purposeLabel(photo.purpose)}</Text>
                <Text style={styles.caption}>{photo.fileId ? 'Đã xác minh trên máy chủ' : photo.localAvailable ? 'Ảnh cục bộ trên thiết bị' : 'Chưa có nguồn xem ảnh'}</Text>
                {photo.capturedAt ? <Text style={styles.caption}>{new Date(photo.capturedAt).toLocaleString('vi-VN')}</Text> : null}
              </View>
              <MaterialIcons name="chevron-right" size={22} color={colors.primaryDark} accessible={false} />
            </Pressable>;
          })}
        </View>
      </>}
    </SafeAreaScreen>
    <Modal visible={!!activePreview} transparent animationType="fade" onRequestClose={() => { request.current?.abort(); setActivePreview(null); }}>
      {activePreview ? <View style={styles.previewBackdrop}>
        <Text style={styles.previewTitle}>{purposeLabel(activePreview.photo.purpose)}</Text>
        <View style={styles.previewBody}>
          {activePreview.uri ? <Image source={{ uri: activePreview.uri }} style={styles.previewImage} resizeMode="contain" accessibilityLabel="Ảnh bản lưu" /> : null}
          {activePreview.phase === 'loading' ? <View style={styles.previewStatus}><ActivityIndicator color={colors.primary} /><Text style={styles.previewCaption}>{activePreview.percent ? `Đang tải ảnh… ${activePreview.percent}%` : 'Đang mở ảnh…'}</Text></View> : null}
          {activePreview.phase === 'error' ? <View style={styles.previewStatus}><Text style={styles.previewCaption}>{activePreview.message}</Text><Button appearance="warm" variant="secondary" title="Thử lại" onPress={() => void openPhoto(activePreview.photo)} /></View> : null}
        </View>
        <Button appearance="warm" variant="secondary" title="Đóng ảnh" onPress={() => { request.current?.abort(); setActivePreview(null); }} />
      </View> : null}
    </Modal>
  </Modal>;
}

async function resolvePhotoUri(photo: DraftPhoto, identity: QueueIdentity, row: CrewLocalDraftSummary,
  cache: ReturnType<typeof createCrewEvidencePreviewCache>, signal: AbortSignal, onProgress?: (percent: number) => void) {
  const context = currentFieldContext(row.projectId, row.taskId);
  if (!context || context.actor !== identity.actor || context.environment !== identity.environment) throw Error('field_session_changed');
  // Captures are retained in the app-private vault before upload. Read that
  // exact capture first so Samsung can render immediately without waiting for
  // BE-085 metadata or a Funnel round trip. The server path remains the
  // fallback for a capture that is no longer present locally.
  if (photo.localAvailable) {
    try {
      const capture = await readCrewDraftCapture(identity, row, photo.captureOriginId);
      signal.throwIfAborted?.();
      let bytes: Uint8Array;
      if (capture.vault) {
        bytes = await readCrewPhotoBytes(identity, capture, () => sameQueueIdentity(identity) && !signal.aborted);
      } else {
        if (!capture.localOnly || !capture.uri.startsWith('file:///')) throw Error('field_preview_empty');
        const source = new File(capture.uri);
        if (!source.exists || source.size !== capture.size) throw Error('field_preview_empty');
        bytes = new Uint8Array(await source.arrayBuffer());
      }
      if (bytes.byteLength !== capture.size ||
          (await sha256HexOfBytes(bytes)).toLowerCase() !== capture.checksum.toLowerCase()) {
        bytes.fill(0);
        throw Error('field_checksum_mismatch');
      }
      return writePreviewBytes(bytes, capture.mediaType);
    } catch (error) {
      if (!photo.fileId || signal.aborted) throw error;
      // A verified server file can still be shown when the local vault was
      // reclaimed. Do not leave the card spinning because local cleanup won.
    }
  }
  if (!photo.fileId) throw Error('field_preview_empty');
  const evidence: CrewPreviewEvidence = {
    captureOriginId: photo.captureOriginId,
    fileId: photo.fileId,
    checksumSha256: photo.checksumSha256,
    mediaType: photo.mediaType,
    sizeBytes: photo.sizeBytes,
    purpose: photo.purpose,
  };
  return cache.open(context, evidence, signal, undefined, onProgress);
}

const styles = StyleSheet.create({
  heading: { padding: spacing.md, gap: spacing.sm, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.accentBorder, backgroundColor: colors.accentSubtle, marginBottom: spacing.md },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'flex-start', backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  code: { ...typography.labelLg, color: colors.primaryDark },
  section: { backgroundColor: colors.surfaceWarm, borderWidth: 1, borderColor: colors.border, padding: spacing.md, borderRadius: radius.lg, gap: spacing.md, marginBottom: spacing.md },
  title: { ...typography.titleLg, color: colors.neutral },
  subtitle: { ...typography.titleMd, color: colors.neutral },
  label: { ...typography.labelLg, color: colors.neutral },
  caption: { ...typography.bodyMd, color: colors.secondary },
  item: { gap: spacing.xs, paddingTop: spacing.sm, borderTopWidth: 1, borderColor: colors.border },
  photoCard: { minHeight: 88, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm, paddingHorizontal: spacing.xs, borderTopWidth: 1, borderColor: colors.border },
  photoCardPressed: { opacity: 0.72 },
  thumbnail: { width: 72, height: 72, borderRadius: radius.md, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.disabledBg },
  photoText: { flex: 1, gap: 2 },
  previewBackdrop: { flex: 1, backgroundColor: colors.overlay, padding: spacing.md, justifyContent: 'center', gap: spacing.md },
  previewTitle: { ...typography.titleMd, color: colors.surface, textAlign: 'center' },
  previewBody: { flex: 1, minHeight: 280, alignItems: 'center', justifyContent: 'center' },
  previewImage: { width: '100%', height: '100%' },
  previewStatus: { alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.md },
  previewCaption: { ...typography.bodyMd, color: colors.surface, textAlign: 'center' },
});
