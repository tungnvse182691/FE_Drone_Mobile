import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { Image, type ImageStyle, type StyleProp } from 'react-native';
import { apiClient } from '../../api/client';
import { downloadReportEvidenceReal, type OwnReportDto, type ReporterEvidencePreview } from '../../api/reporterApi';
import { openPrivateReportPreview } from '../../api/reporterEvidencePreview';
import { resolveReporterEvidence } from '../../store/reporterEvidence';
import { createCrewEvidencePreviewTrace } from '../../utils/crewEvidencePreviewTrace';

type ThumbnailProps = {
  report: Pick<OwnReportDto, 'id' | 'evidence'>;
  scope: string | null;
  visible?: boolean;
  imageStyle: StyleProp<ImageStyle>;
  fallback: ReactNode;
  testID?: string;
};

export function ReporterReportThumbnail({ report, ...props }: ThumbnailProps) {
  const originals = report.evidence.filter(evidence => !evidence.supplementId);
  if (!props.scope || !originals.length) return props.fallback;
  const identity = JSON.stringify([apiClient.defaults.baseURL, props.scope, report.id,
    originals.map(({ id, fileId, fileVersion }) => [id, fileId, fileVersion])]);
  return <VersionedThumbnail key={identity} {...props} scope={props.scope}
    report={{ id: report.id, evidence: originals }} />;
}

function VersionedThumbnail({ report, scope, visible = true, imageStyle, fallback, testID }:
  Omit<ThumbnailProps, 'scope'> & { scope: string }) {
  // The parent keys this component by the session and the original evidence versions.
  const [source] = useState(report);
  const [preview, setPreview] = useState<ReporterEvidencePreview>();
  const trace = useRef<ReturnType<typeof createCrewEvidencePreviewTrace>>(undefined);
  const owned = useRef<ReporterEvidencePreview>(undefined);

  useEffect(() => () => { owned.current?.release(); owned.current = undefined; }, []);
  useEffect(() => {
    if (!visible || owned.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timing = createCrewEvidencePreviewTrace('Reporter');
    trace.current = timing;
    const open = async () => {
      const evidence = await resolveReporterEvidence(source);
      if (signal.aborted) return;
      const primary = evidence.find(item => item.captureRole === 'PRIMARY') ?? evidence[0];
      if (!primary) return;
      const result = primary.fileId && primary.fileVersion
        ? await openPrivateReportPreview(source.id, primary.id, {
          scope, fileId: primary.fileId, fileVersion: primary.fileVersion, localPreview: primary.localPreview,
        }, signal, undefined, timing)
        : await downloadReportEvidenceReal(source.id, primary.id, signal, undefined, timing);
      if (signal.aborted) {
        result.release();
        return;
      }
      owned.current = result;
      setPreview(result);
    };
    void open().catch(() => {});
    return () => controller.abort();
  }, [scope, source, visible]);

  return preview ? <Image source={{ uri: preview.uri }} resizeMode="cover" style={imageStyle} testID={testID}
    accessibilityLabel="Ảnh thu nhỏ hiện trường"
    onLoad={() => { trace.current?.log('thumbnail-rendered'); trace.current = undefined; }}
    onError={() => {
      if (owned.current !== preview) return;
      preview.release();
      owned.current = undefined;
      setPreview(undefined);
    }} /> : fallback;
}
