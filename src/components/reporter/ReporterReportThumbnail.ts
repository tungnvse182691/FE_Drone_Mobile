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
  imageStyle: StyleProp<ImageStyle>;
  fallback: ReactNode;
  testID?: string;
};

export function ReporterReportThumbnail({ report, scope, imageStyle, fallback, testID }: ThumbnailProps) {
  const originals = report.evidence.filter((item) => !item.supplementId);
  if (!scope || originals.length === 0) return React.createElement(React.Fragment, null, fallback);
  const identity = JSON.stringify([apiClient.defaults.baseURL, scope, report.id, originals.map(({ id, fileId, fileVersion }) => [id, fileId, fileVersion])]);
  return React.createElement(VersionedThumbnail, {
    key: identity,
    report: { id: report.id, evidence: originals },
    scope,
    imageStyle,
    fallback,
    testID,
  });
}

function VersionedThumbnail({ report, scope, imageStyle, fallback, testID }: Omit<ThumbnailProps, 'scope'> & { scope: string }) {
  const [source] = useState(report);
  const [preview, setPreview] = useState<ReporterEvidencePreview>();
  const owned = useRef<ReporterEvidencePreview | undefined>(undefined);
  const trace = useRef<ReturnType<typeof createCrewEvidencePreviewTrace> | undefined>(undefined);

  useEffect(() => () => {
    owned.current?.release();
    owned.current = undefined;
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timing = createCrewEvidencePreviewTrace('Reporter');
    trace.current = timing;
    void (async () => {
      const evidence = await resolveReporterEvidence(source);
      if (controller.signal.aborted) return;
      const primary = evidence.find((item) => item.captureRole === 'PRIMARY') ?? evidence[0];
      if (!primary) return;
      const result = primary.fileId && primary.fileVersion
        ? await openPrivateReportPreview(source.id, primary.id, {
          scope,
          fileId: primary.fileId,
          fileVersion: primary.fileVersion,
          localPreview: primary.localPreview,
        }, controller.signal, undefined, timing)
        : await downloadReportEvidenceReal(source.id, primary.id, controller.signal, undefined, timing);
      if (controller.signal.aborted) {
        result.release();
        return;
      }
      owned.current = result;
      setPreview(result);
    })().catch(() => undefined);
    return () => controller.abort();
  }, [scope, source]);

  if (!preview) return React.createElement(React.Fragment, null, fallback);
  return React.createElement(Image, {
    source: { uri: preview.uri },
    resizeMode: 'cover',
    style: imageStyle,
    testID,
    accessibilityLabel: 'Ảnh thu nhỏ hiện trường',
    onLoad: () => {
      trace.current?.log('thumbnail-rendered');
      trace.current = undefined;
    },
    onError: () => {
      if (owned.current !== preview) return;
      preview.release();
      owned.current = undefined;
      setPreview(undefined);
    },
  });
}
