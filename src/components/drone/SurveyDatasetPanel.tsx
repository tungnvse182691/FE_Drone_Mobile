import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Button } from '../Button';
import { Card } from '../Card';
import { RecordingDateTimeField } from './RecordingDateTimeField';
import { warmColors as colors, spacing, warmTypography as typography } from '../../design-tokens';
import {
  readSurveyDatasetDraft, readSurveyUploadedFile, submitSurveyDataset, surveyDatasetAvailable, uploadSurveyFile,
  type SurveyDatasetAuthority, type SurveyFilePurpose,
} from '../../api/droneSurveyDataset';
import { readEligibleSurveyDrones, readSurveyDatasetCoverage, readSurveyDatasetPage } from '../../api/droneSurveyResources';

type Draft = Awaited<ReturnType<typeof readSurveyDatasetDraft>>;
type Drones = Awaited<ReturnType<typeof readEligibleSurveyDrones>>;
type Datasets = Awaited<ReturnType<typeof readSurveyDatasetPage>>;
type Coverage = Awaited<ReturnType<typeof readSurveyDatasetCoverage>>;
type FileStates = Record<string, 'verified' | 'pending' | 'unavailable'>;

const titles = { SURVEY_VIDEO: 'Video MP4', TELEMETRY: 'Nhật ký SRT' };
const flags = { verified: 'Đã xác minh', pending: 'Chờ xác minh', unavailable: 'Chưa xác minh được' };
const labels = { PASS: 'Đạt', FAIL: 'Không đạt', UNKNOWN: 'Chưa đánh giá' };
const fileKey = (ref: Draft['files'][number]['ref']) => `${ref.purpose}:${ref.checksumSha256}`;

function mergePage<T extends { id: string }>(previous: T[], next: T[]) {
  return [...new Map([...previous, ...next].map(row => [row.id.toLowerCase(), row])).values()];
}

export function SurveyDatasetPanel({ authorize, writable, etag, onSubmitted }: {
  authorize: () => SurveyDatasetAuthority | null;
  writable: boolean;
  etag: string | null;
  onSubmitted: () => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [states, setStates] = useState<FileStates>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [drones, setDrones] = useState<Drones | null>(null);
  const [deviceId, setDeviceId] = useState('');
  const [recordedAt, setRecordedAt] = useState('');
  const [datasets, setDatasets] = useState<Datasets | null>(null);
  const [coverage, setCoverage] = useState<Coverage | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const operation = useRef(false);
  const live = useRef(true);
  const droneCursors = useRef(new Set<string>());
  const datasetCursors = useRef(new Set<string>());

  async function loadDraft(scope: SurveyDatasetAuthority) {
    const local = await readSurveyDatasetDraft(scope);
    const status: FileStates = {};
    for (const item of local.files) {
      if (!live.current || !scope.isCurrent()) return;
      const key = fileKey(item.ref);
      try {
        status[key] = item.canCheck && await readSurveyUploadedFile(scope, item.ref) ? 'verified' : 'pending';
      } catch {
        status[key] = 'unavailable';
      }
    }
    if (live.current && scope.isCurrent()) {
      setDraft(local);
      setStates(status);
    }
  }

  async function run(
    action: (scope: SurveyDatasetAuthority) => Promise<void>, failure: string, refreshOnFailure = false,
  ) {
    const scope = authorize();
    if (!scope || operation.current) return;
    operation.current = true;
    setBusy(true);
    setMessage('');
    try {
      await action(scope);
    } catch {
      if (live.current && scope.isCurrent()) {
        setMessage(failure);
        if (refreshOnFailure) await loadDraft(scope).catch(() => {});
      }
    } finally {
      operation.current = false;
      if (live.current && scope.isCurrent()) setBusy(false);
    }
  }

  useEffect(() => {
    live.current = true;
    const scope = authorize();
    if (scope && surveyDatasetAvailable) {
      void loadDraft(scope).catch(() => {
        if (live.current && scope.isCurrent()) setMessage('Không đọc được dữ liệu đã lưu. Vui lòng thử lại.');
      });
    }
    return () => { live.current = false; };
  }, [authorize]);

  function pick(purpose: SurveyFilePurpose) {
    if (!writable || !draft || draft.pending || !surveyDatasetAvailable) return;
    void run(async scope => {
      // Some Android document providers advertise SRT as plain text. The upload adapter checks the file extension.
      const picked = await DocumentPicker.getDocumentAsync({
        type: purpose === 'SURVEY_VIDEO' ? 'video/mp4' : '*/*', copyToCacheDirectory: false, multiple: false,
      });
      if (!scope.isCurrent() || picked.canceled) return;
      const asset = picked.assets[0];
      const file = new File(asset.uri);
      const handle = file.open();
      try {
        const result = await uploadSurveyFile(scope, { purpose, fileName: asset.name, sizeBytes: file.size,
          async readRange(start, end) {
            handle.offset = start;
            const length = end - start;
            const first = await handle.readBytes(length);
            if (first.byteLength === length) return first;
            const bytes = new Uint8Array(length);
            bytes.set(first);
            let offset = first.byteLength;
            while (offset < length && offset > 0 && scope.isCurrent()) {
              const next = await handle.readBytes(length - offset);
              if (!next.byteLength) break;
              bytes.set(next, offset);
              offset += next.byteLength;
            }
            return bytes.subarray(0, offset);
          } });
        if (result.fileId && scope.isCurrent() && live.current) {
          setSelected(rows => [...new Set([...rows, fileKey(result.ref)])]);
        }
      } finally {
        handle.close();
      }
      await loadDraft(scope);
    }, 'Chưa xác nhận được lần tải này. Chọn lại cùng tệp để tiếp tục hoặc kiểm tra trạng thái.', true);
  }

  function loadDrones() {
    void run(async scope => {
      if (!drones) droneCursors.current.clear();
      const page = await readEligibleSurveyDrones(scope, drones?.nextCursor);
      if (page.nextCursor && droneCursors.current.has(page.nextCursor)) throw new Error('survey_drone_cursor');
      if (page.nextCursor) droneCursors.current.add(page.nextCursor);
      if (live.current && scope.isCurrent()) setDrones({ ...page, items: mergePage(drones?.items ?? [], page.items) });
    }, 'Không tải được danh sách thiết bị. Vui lòng thử lại.');
  }

  function loadDatasets(more = false) {
    void run(async scope => {
      if (!more) datasetCursors.current.clear();
      const page = await readSurveyDatasetPage(scope, more ? datasets?.nextCursor : null);
      if (page.nextCursor && datasetCursors.current.has(page.nextCursor)) throw new Error('survey_dataset_cursor');
      if (page.nextCursor) datasetCursors.current.add(page.nextCursor);
      if (live.current && scope.isCurrent()) {
        setDatasets({ ...page, items: mergePage(more ? datasets?.items ?? [] : [], page.items) });
      }
    }, 'Không tải được dữ liệu đã nộp. Vui lòng thử lại.');
  }

  const files = (draft?.files ?? []).filter(item => selected.includes(fileKey(item.ref)) &&
    states[fileKey(item.ref)] === 'verified').map(item => item.ref);
  const hasUnverifiedSelection = files.length !== selected.length;
  const recording = new Date(recordedAt.replace(' ', 'T'));
  const canSubmit = Boolean(writable && etag && draft && !draft.pending && deviceId && Number.isFinite(recording.getTime()) &&
    !hasUnverifiedSelection && files.some(file => file.purpose === 'SURVEY_VIDEO'));

  function submit(replay = false) {
    if (replay ? draft?.pending !== 'current' : !canSubmit || !etag) return;
    void run(async scope => {
      await submitSurveyDataset(scope, replay || !etag ? undefined : {
        etag, deviceId, recordedAt: recording.toISOString(), files,
      });
      if (live.current && scope.isCurrent()) onSubmitted();
    }, 'Chưa xác nhận được lần nộp. Kiểm tra dữ liệu đã nộp hoặc đối soát lệnh đã lưu.', true);
  }

  return (
    <Card style={styles.panel}>
      <View style={styles.panelHeader}>
        <View style={styles.sectionIcon}><MaterialIcons name="video-library" size={19} color={colors.accentText} /></View>
        <View style={styles.rowCopy}>
          <Text accessibilityRole="header" style={styles.panelTitle}>Dữ liệu khảo sát</Text>
          <Text style={styles.copy}>Chọn tệp, kiểm tra xác minh rồi nộp cùng thiết bị và thời gian ghi hình.</Text>
        </View>
      </View>
      {!!message && <Text accessibilityRole="alert" style={styles.copy}>{message}</Text>}
      {draft?.pending === 'other' && <Text style={styles.copy}>Lần nộp trước đang chờ đối soát trong phiên đã gửi.</Text>}
      {draft?.pending === 'current' && <Button variant="secondary" appearance="warm" title="Đối soát lần nộp"
        disabled={busy} onPress={() => submit(true)} />}
      {writable && surveyDatasetAvailable && !draft?.pending && (
        <>
          <Text style={styles.sectionTitle}>1 · Tệp khảo sát</Text>
          <Button variant="secondary" appearance="warm" title="Chọn video MP4"
            disabled={busy || !draft} onPress={() => pick('SURVEY_VIDEO')} />
          <Button variant="secondary" appearance="warm" title="Chọn nhật ký SRT (tùy chọn)"
            disabled={busy || !draft} onPress={() => pick('TELEMETRY')} />
          {draft?.files.map(item => {
            const key = fileKey(item.ref);
            const checked = selected.includes(key);
            const disabled = busy || (!checked && states[key] !== 'verified');
            return (
              <Pressable key={key} accessibilityRole="checkbox" accessibilityState={{ checked, disabled }}
                disabled={disabled} style={[styles.row, checked && styles.selectedRow]}
                onPress={() => setSelected(rows => rows.includes(key) ? rows.filter(row => row !== key) : [...rows, key])}>
                <View style={styles.rowIcon}>
                  <MaterialIcons name={checked ? 'check-circle' : 'radio-button-unchecked'} size={22}
                    color={checked ? colors.accentText : colors.secondary} />
                </View>
                <View style={styles.rowCopy}>
                  <Text numberOfLines={2} style={styles.title}>{item.name}</Text>
                  <Text style={styles.copy}>{titles[item.ref.purpose]} · {flags[states[key] ?? 'pending']}</Text>
                </View>
              </Pressable>
            );
          })}
          {hasUnverifiedSelection && <Text accessibilityLiveRegion="polite" style={styles.copy}>
            Kiểm tra lại hoặc bỏ chọn tệp chưa xác minh để nộp.
          </Text>}
          <Button variant="text" appearance="warm" disabled={busy} title="Kiểm tra trạng thái tệp"
            onPress={() => void run(loadDraft, 'Không đọc được trạng thái tệp. Vui lòng thử lại.')} />
          <Text style={styles.sectionTitle}>2 · Thiết bị ghi hình</Text>
          {drones?.items.map(drone => (
            <Pressable key={drone.id} accessibilityRole="radio" accessibilityState={{ checked: drone.id === deviceId }}
              disabled={busy} onPress={() => setDeviceId(drone.id)} style={styles.row}>
              <MaterialIcons name={drone.id === deviceId ? 'radio-button-checked' : 'radio-button-unchecked'} size={22}
                color={drone.id === deviceId ? colors.accentText : colors.secondary} />
              <Text style={styles.copy}>{drone.serialNo}{drone.id === deviceId ? ' · Đã chọn' : ''}</Text>
            </Pressable>
          ))}
          {drones?.items.length === 0 && <Text style={styles.copy}>Chưa có thiết bị khả dụng.</Text>}
          {(!drones || drones.nextCursor) && <Button variant="secondary" appearance="warm" disabled={busy}
            title={drones ? 'Xem thêm thiết bị' : 'Tải danh sách thiết bị'} onPress={loadDrones} />}
          <Text style={styles.sectionTitle}>3 · Thời gian ghi hình</Text>
          <RecordingDateTimeField value={recordedAt} onChangeText={setRecordedAt} disabled={busy} />
          {!canSubmit && !busy && <Text style={styles.helper}>Chọn ít nhất một video đã xác minh, thiết bị và thời gian hợp lệ để nộp.</Text>}
          <Button variant="primary" appearance="warm" disabled={busy || !canSubmit} title="Nộp dữ liệu" onPress={() => submit()} />
        </>
      )}
      <Text style={styles.sectionTitle}>Dữ liệu đã nộp</Text>
      <Button variant="secondary" appearance="warm" title={datasets ? 'Tải lại dữ liệu đã nộp' : 'Xem dữ liệu đã nộp'}
        disabled={busy} onPress={() => loadDatasets()} />
      {datasets?.items.length === 0 && <Text style={styles.copy}>Chưa có dữ liệu đã nộp.</Text>}
      {datasets?.items.map(dataset => (
        <Button key={dataset.id} variant="text" appearance="warm" disabled={busy}
          title={dataset.submittedAt ? `Độ phủ · ${new Date(dataset.submittedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`
            : `Độ phủ của bộ dữ liệu phiên bản ${dataset.versionNo}`}
          onPress={() => void run(async scope => {
            setCoverage(null);
            const result = await readSurveyDatasetCoverage(scope, dataset.id);
            if (live.current && scope.isCurrent()) setCoverage(result);
          }, 'Không tải được độ phủ của bộ dữ liệu này. Vui lòng thử lại.')} />
      ))}
      {datasets?.nextCursor && <Button variant="text" appearance="warm" title="Xem thêm dữ liệu đã nộp"
        disabled={busy} onPress={() => loadDatasets(true)} />}
      {coverage && (
        <View accessibilityLiveRegion="polite" style={styles.row}>
          <Text style={styles.title}>Kết quả độ phủ</Text>
          {(['PASS', 'FAIL', 'UNKNOWN'] as const).map(state => {
            const count = coverage.coverage.items.filter(item => item.overallCoverage === state)
              .reduce((sum, item) => sum + item.scope.segmentIds.length, 0);
            return count > 0 ? <Text key={state} style={styles.copy}>{labels[state]} · {count} phạm vi</Text> : null;
          })}
          {coverage.coverage.items.length === 0 && <Text style={styles.copy}>Chưa có kết quả độ phủ.</Text>}
        </View>
      )}
      {busy && <Text accessibilityLiveRegion="polite" style={styles.copy}>Đang xử lý…</Text>}
      {!surveyDatasetAvailable && Platform.OS === 'web' && writable &&
        <Text style={styles.copy}>Mở ứng dụng trên điện thoại để nộp dữ liệu.</Text>}
    </Card>
  );
}

const styles = StyleSheet.create({
  panel: { gap: spacing.sm, marginTop: spacing.md, padding: spacing.md },
  panelHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingBottom: spacing.xs },
  sectionIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
  panelTitle: { ...typography.titleMd, color: colors.neutral },
  sectionTitle: { ...typography.labelLg, color: colors.neutral, marginTop: spacing.xs },
  helper: { ...typography.caption, color: colors.secondary, lineHeight: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, backgroundColor: colors.surfaceAlt, minHeight: 48 },
  selectedRow: { backgroundColor: colors.shell, borderWidth: 1, borderColor: colors.accentBorder },
  rowIcon: { width: 24, alignItems: 'center', justifyContent: 'center' },
  rowCopy: { flex: 1, minWidth: 0, gap: spacing.xs },
  title: { ...typography.labelLg, color: colors.neutral },
  copy: { ...typography.caption, color: colors.secondary },
});
