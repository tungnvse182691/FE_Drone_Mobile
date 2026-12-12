import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { CrewRepairContext, CrewRepairEventTime } from '../../api/crewApi';
import { radius, spacing, warmTypography as typography } from '../../design-tokens';
import { createCrewStyles } from './crewTheme';
import { CrewPressable } from './CrewMotion';
import { crewHistoryTime } from './CrewTaskFacts';
import { CrewTechnicalDetails } from './CrewTechnicalDetails';

import { fastTrackTimeReadback } from '../../api/crewFastTrackFeedback';

const validTime = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
// FastTrackTimeReconciler only verifies server-observed online events (VERIFIED_ONLINE), never physical work time or VERIFIED_OFFLINE.
const verifiedOnlineEvent = (event: CrewRepairEventTime) => validTime(event.verifiedOriginalAt) &&
  event.timeProvenance === 'VERIFIED_ONLINE';
const durableSignedEvent = (event: CrewRepairEventTime) => event.sync?.durableAcknowledgment === true &&
  ['COMMITTED', 'REPLAYED'].includes(event.sync.state ?? '') &&
  [event.effectId, event.originId, event.originalActorId].every(value => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value)) &&
  typeof event.contentHash === 'string' && /^[0-9a-f]{64}$/i.test(event.contentHash);

const assessmentLabels: Record<string, string> = {
  METADATA_MISSING: 'Hồ sơ chưa có dữ liệu đối chiếu giờ.',
  INSUFFICIENT: 'Chưa đủ dữ liệu để ước tính giờ.',
  CONTRADICTORY: 'Dữ liệu đối chiếu giờ không nhất quán.',
  SOURCE_INVALID: 'Nguồn đối chiếu giờ không hợp lệ.',
};

function TimeRow({label,value}:{label:string;value:string}) {
  const { styles } = useStyles();
  return <View style={styles.timeRow}><Text style={styles.timeLabel}>{label}</Text><Text style={styles.timeValue}>{value}</Text></View>;
}

function EventTime({ title, event, strict = false, sourceKind, compact = false }: {
  title: string; event: CrewRepairEventTime; strict?: boolean; sourceKind?: string | null; compact?: boolean;
}) {
  const { colors, styles } = useStyles();
  const assessment = event.timeAssessment;
  const estimate = assessment?.status === 'CONSISTENT_UNDER_ASSUMPTIONS' ? assessment.estimatedAt : null;
  const isVerifiedOnline = verifiedOnlineEvent(event);
  const receiptStatus = strict && event.sync
    ? (durableSignedEvent(event)
      ? 'Biên nhận dữ liệu ký · Máy chủ đã xác nhận lưu bền'
      : 'Biên nhận dữ liệu ký · Chưa xác nhận lưu bền')
    : null;
  const verificationLine = strict
    ? (isVerifiedOnline
      ? `Mốc thao tác · Máy chủ xác nhận online (${crewHistoryTime(event.verifiedOriginalAt)})`
      : sourceKind === 'SIGNED_CLAIM'
        ? 'Mốc thao tác · Thời gian Crew khai báo, chưa xác minh giờ thi công gốc.'
        : 'Mốc thao tác · Chưa xác minh giờ thi công gốc.')
    : (validTime(event.verifiedOriginalAt)
      ? `Giờ gốc đã xác minh · ${crewHistoryTime(event.verifiedOriginalAt)}`
      : 'Giờ gốc chưa được xác minh.');
  if (compact) return <View style={styles.compactEvent}>
    <View style={styles.eventHeading}><MaterialIcons name={title === 'Bắt đầu thi công' ? 'play-circle-outline' : 'flag'} size={20} color={colors.primaryDark} accessible={false}/><Text style={styles.eventTitle}>{title}</Text></View>
    <View style={styles.timeRows}>
      {event.claimedAt ? <TimeRow label="Crew khai báo" value={crewHistoryTime(event.claimedAt)}/> : null}
      {event.serverReceivedAt ? <TimeRow label="Máy chủ nhận" value={crewHistoryTime(event.serverReceivedAt)}/> : null}
      {estimate ? <TimeRow label="Ước tính có điều kiện" value={crewHistoryTime(estimate)}/> : null}
      {(strict ? isVerifiedOnline : validTime(event.verifiedOriginalAt)) ? <TimeRow label={strict ? 'Xác minh online' : 'Giờ gốc xác minh'} value={crewHistoryTime(event.verifiedOriginalAt)}/> : strict ? <Text style={styles.detail}>{verificationLine}</Text> : null}
      {receiptStatus ? <Text style={styles.detail}>{receiptStatus}</Text> : null}
      {!estimate && assessment && (strict || assessment.status !== 'METADATA_MISSING')
        ? <Text style={styles.detail}>{assessmentLabels[assessment.status] ?? 'Chưa có kết quả đối chiếu giờ.'}</Text> : null}
    </View>
  </View>;
  return <View style={styles.group}>
    <Text style={styles.eventTitle}>{title}</Text>
    {event.claimedAt ? <Text style={styles.detail}>{strict ? 'Giờ khai báo' : 'Crew khai báo'} · {crewHistoryTime(event.claimedAt)}</Text> : null}
    {event.serverReceivedAt ? <Text style={styles.detail}>Máy chủ tiếp nhận · {crewHistoryTime(event.serverReceivedAt)}</Text> : null}
    {receiptStatus ? <Text style={styles.detail}>{receiptStatus}</Text> : null}
    {estimate ? <Text style={styles.detail}>Ước tính có điều kiện · {crewHistoryTime(estimate)}</Text> : null}
    <Text style={styles.detail}>{verificationLine}</Text>
    {!estimate && assessment ? <Text style={styles.detail}>{assessmentLabels[assessment.status] ?? 'Chưa có kết quả đối chiếu giờ.'}</Text> : null}
  </View>;
}

export function CrewRepairExecutionReadback({
  context,
  taskId,
  assignmentId,
  variant = 'collapsible',
  embedded = false,
  showTechnicalDetails = true,
  onOpenDetails,
}: {
  context: CrewRepairContext;
  taskId: string;
  assignmentId?: string | null;
  variant?: 'collapsible' | 'summary' | 'detail';
  embedded?: boolean;
  showTechnicalDetails?: boolean;
  onOpenDetails?: () => void;
}) {
  const { colors, styles } = useStyles();
  const [expanded, setExpanded] = useState(false);
  const timing = context.executionTime;
  const fastTrack = fastTrackTimeReadback(context, taskId, assignmentId);
  if (!fastTrack && (context.mode !== 'NORMAL' || !timing || timing.bindingId !== context.bindingId ||
    timing.taskId !== taskId || timing.assignmentId !== assignmentId || !(timing.start || timing.finish))) return null;
  if (!timing) return null;

  const review = context.attempt?.review;
  const decision = timing.normalOfflineReview?.currentDecision;
  const evidenceAccepted = review?.decision === 'ACCEPT' && decision?.basis === 'NORMAL_OFFLINE_EVIDENCE_V1' &&
    decision.reviewId === review.reviewId && decision.attemptId === context.attempt?.attemptId &&
    decision.submissionId === context.attempt?.effectiveSubmissionId;
  const final = context.status === 'Confirmed' && context.finalDecision?.result === 'CONFIRMED' ? context.finalDecision : null;

  const fastTrackDecision = fastTrack?.currentDecision;
  const reviewed = review?.decision === 'ACCEPT' && ['Reviewed', 'Confirmed'].includes(context.status);
  const fastTrackSummary = final ? 'PM đã xác nhận đóng hạng mục.'
    : fastTrackDecision ? 'PM đã chấp nhận theo chứng cứ. Hạng mục đang chờ xác nhận đóng.'
    : reviewed ? 'PM đã chấp nhận hồ sơ. Hạng mục đang chờ xác nhận đóng.'
    : fastTrack?.message;

  const events = [timing.start, timing.finish].filter(event => !!event);
  const hasUnverifiedEvent = events.some(event => fastTrack ? !verifiedOnlineEvent(event) : !validTime(event.verifiedOriginalAt));
  const showMissingTimeInDetails = embedded && !fastTrack && hasUnverifiedEvent && events.every(event =>
    validTime(event.verifiedOriginalAt) || !event.timeAssessment || event.timeAssessment.status === 'METADATA_MISSING');
  let timeSummary: string | null = null;
  if (hasUnverifiedEvent) {
    timeSummary = fastTrack ? 'Giờ thi công gốc chưa được xác minh.' : 'Giờ gốc chưa xác minh.';
  } else if (events.length) {
    timeSummary = fastTrack?.unverified
      ? 'Các mốc thao tác đã xác minh online. Chưa xác minh thời gian thi công thực tế.'
      : 'Giờ gốc của các mốc đã ghi nhận đã được xác minh.';
  }
  const summary = fastTrack ? fastTrackSummary : final ? 'Giám sát đã nghiệm thu.'
    : review?.decision === 'SUPPLEMENT' ? 'PM yêu cầu bổ sung hồ sơ.'
    : review?.decision === 'ACCEPT' ? 'PM đã chấp nhận hồ sơ.'
    : context.status === 'Submitted' ? 'Đã nộp hồ sơ. Đang chờ PM đánh giá.'
    : timing.finish ? 'Đã tiếp nhận kết thúc thi công.' : 'Đã tiếp nhận bắt đầu thi công.';
  const reconciliation = fastTrack?.ft.timeReconciliation;
  const reconciliationSummary = reconciliation?.status === 'SERVER_EVENTS_IN_WINDOW' || reconciliation?.status === 'ADMISSIONS_IN_WINDOW'
    ? 'Máy chủ ghi nhận trong hạn.'
    : reconciliation?.status === 'FINISH_RECEIVED_AFTER_WINDOW' ? 'Máy chủ nhận mốc kết thúc ngoài hạn.'
    : reconciliation?.status === 'START_ADMISSION_OUTSIDE_WINDOW' ? 'Máy chủ nhận mốc bắt đầu ngoài hạn.' : null;

  const pmDecisionLine = fastTrackDecision ? `PM chấp nhận theo chứng cứ · ${crewHistoryTime(fastTrackDecision.reviewedAt)}`
    : evidenceAccepted ? `PM chấp nhận theo chứng cứ · ${crewHistoryTime(decision.reviewedAt)}`
    : (fastTrack ? reviewed : review?.decision === 'ACCEPT') ? 'PM đã chấp nhận hồ sơ.'
    : review?.decision === 'SUPPLEMENT' ? 'PM yêu cầu bổ sung hồ sơ.' : null;
  const finalDecisionLine = final
    ? `${context.mode === 'FAST_TRACK' ? 'PM đã xác nhận đóng hạng mục' : 'Giám sát đã nghiệm thu'} · ${crewHistoryTime(final.at)}`
    : null;
  const technicalRows = [
    ['Quy trình', fastTrack?.ft.supportedWorkflow ?? context.mode],
    ['Ủy quyền', fastTrack?.ft.authorizationId ?? ''],
    ['Giờ máy chủ', fastTrack ? crewHistoryTime(fastTrack.ft.serverNow) : ''],
    ['Nguồn thời gian', fastTrack?.ft.timeReadiness ?? ''],
    ['Khả năng xác minh', timing.reconciliationAvailability ?? ''],
    ['Đối chiếu thời gian', reconciliation?.status ?? ''],
    ['Nguồn mốc bắt đầu', reconciliation?.startSource ?? ''],
    ['Nguồn mốc kết thúc', reconciliation?.finishSource ?? ''],
    ['Xác minh giờ gốc', showMissingTimeInDetails ? timeSummary ?? '' : ''],
    ['Mã thông tin còn thiếu', [...new Set([...(timing.missingReasons ?? []), ...(fastTrack?.reasons ?? [])])].join(', ')],
    ...(timing.attempt ? [
      ['Lượt nộp', timing.attempt.attemptId], ['Hồ sơ hiệu lực', timing.attempt.effectiveSubmissionId],
      ['Lượt nộp · bắt đầu', crewHistoryTime(timing.attempt.startedAt)],
      ['Lượt nộp · kết thúc', crewHistoryTime(timing.attempt.finishedAt)],
      ['Lượt nộp · nguồn giờ', timing.attempt.timeProvenance ?? 'Chưa có dữ liệu'],
    ] as [string, string][] : []),
    ...([['Bắt đầu', timing.start], ['Kết thúc', timing.finish]] as const).flatMap(([title, event]) => event ? [
      [title + ' · hiệu lực', event.effectId ?? ''], [title + ' · nguồn', event.originId ?? ''],
      [title + ' · người thực hiện', event.originalActorId ?? ''], [title + ' · hash', event.contentHash ?? ''],
      [title + ' · nguồn giờ', event.timeProvenance ?? ''],
      [title + ' · đối chiếu giờ', embedded && !fastTrack && event.timeAssessment?.status === 'METADATA_MISSING' ? assessmentLabels.METADATA_MISSING : ''],
      [title + ' · đồng bộ', event.sync ? `${event.sync.state ?? 'Chưa có biên nhận ký'} / ${event.sync.durableAcknowledgment === true ? 'durable' : 'chưa xác nhận'}` : ''],
    ] as [string, string][] : []),
  ].filter((row): row is [string, string] => !!row[1] && row[1] !== 'Chưa có dữ liệu');

  const extraReconciliation = !reconciliationSummary && fastTrack?.reconciliationMessage !== fastTrackSummary
    ? fastTrack?.reconciliationMessage : null;
  const reviewBlocks = fastTrack?.reviewBlocks.filter(message => message !== fastTrackSummary) ?? [];
  const showTechnicalRows = showTechnicalDetails && technicalRows.length > 0;
  const hasDetailContent = (embedded && variant === 'detail') || timing.start || timing.finish ||
    extraReconciliation || reviewBlocks.length || fastTrack?.signedSynced ||
    pmDecisionLine || finalDecisionLine || showTechnicalRows;
  const showDetailBody = (variant === 'detail' || (variant === 'collapsible' && expanded)) && !!hasDetailContent;

  const timeLines = showMissingTimeInDetails ? [] : embedded && timeSummary === 'Các mốc thao tác đã xác minh online. Chưa xác minh thời gian thi công thực tế.'
    ? ['Mốc thao tác đã xác minh online.', 'Chưa xác minh thời gian thi công thực tế.'] : timeSummary ? [timeSummary] : [];
  return <View style={embedded ? styles.embedded : styles.section}>
    {!embedded && variant !== 'detail' ? <Text accessibilityRole="header" style={styles.title}>Thời gian và kết quả duyệt</Text> : null}
    {!embedded ? <Text style={styles.eventTitle}>{summary}</Text> : null}
    {[...(reconciliationSummary ? [reconciliationSummary] : []), ...timeLines].map(line => embedded
      ? <View key={line} style={styles.fact}><MaterialIcons name="schedule" size={18} color={colors.secondary} accessible={false}/><Text style={[styles.detail, styles.factText]}>{line}</Text></View>
      : <Text key={line} style={styles.detail}>{line}</Text>)}
    {fastTrack && !timing.finish ? <Text style={styles.detail}>{fastTrack.window}</Text> : null}
    {variant === 'summary' && onOpenDetails ? (
      <CrewPressable style={styles.heading} accessibilityRole="button" accessibilityLabel="Xem chi tiết thời gian và đối chiếu" onPress={onOpenDetails}>
        <Text style={styles.detailLink}>Xem chi tiết thời gian và đối chiếu</Text>
        <MaterialIcons name="chevron-right" size={22} color={colors.primaryDark} accessible={false} />
      </CrewPressable>
    ) : null}
    {variant === 'collapsible' ? (
      <CrewPressable style={styles.heading} accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)}>
        <Text style={styles.toggle}>{expanded ? 'Thu gọn các mốc' : 'Xem các mốc và đối chiếu'}</Text>
        <MaterialIcons name={expanded ? 'expand-less' : 'expand-more'} size={22} color={colors.secondary} accessible={false} />
      </CrewPressable>
    ) : null}
    {showDetailBody ? <View style={styles.content}>
      {embedded && variant === 'detail' ? <Text style={styles.eventTitle}>{summary}</Text> : null}
      {timing.start || timing.finish ? <View style={styles.timelineBlock}>
        {variant === 'detail' ? <Text accessibilityRole="header" style={styles.subHeading}>Mốc thi công</Text> : null}
        {timing.start ? <EventTime title="Bắt đầu thi công" event={timing.start} strict={!!fastTrack} sourceKind={reconciliation?.startSource} compact={embedded} /> : null}
        {timing.finish ? <EventTime title="Kết thúc thi công" event={timing.finish} strict={!!fastTrack} sourceKind={reconciliation?.finishSource} compact={embedded} /> : null}
      </View> : null}
      {fastTrack ? <>
        {extraReconciliation ? <Text style={styles.detail}>{extraReconciliation}</Text> : null}
        {reviewBlocks.map(message =>
          <Text key={message} style={styles.detail}>{message}</Text>)}
        {fastTrack.signedSynced ? <Text style={styles.detail}>Máy chủ đã xác nhận thao tác ký.</Text> : null}
      </> : null}
      {pmDecisionLine || finalDecisionLine ? <View style={styles.decisionBlock}>
        {variant === 'detail' ? <Text accessibilityRole="header" style={styles.subHeading}>Quyết định và xác nhận</Text> : null}
        {pmDecisionLine ? <Text style={styles.detail}>{pmDecisionLine}</Text> : null}
        {finalDecisionLine ? <Text style={styles.detail}>{finalDecisionLine}</Text> : null}
      </View> : null}
      {showTechnicalRows ? <CrewTechnicalDetails rows={technicalRows} /> : null}
    </View> : null}
  </View>;
}

const useStyles = createCrewStyles(({ colors, tones }) => {
  const styles = StyleSheet.create({
    embedded: { gap: spacing.sm },
    fact: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
    factText: { flex: 1, minWidth: 0 },
    section: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, backgroundColor: colors.surfaceWarm, padding: spacing.md, gap: spacing.sm },
    heading: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, marginTop: spacing.xs, paddingTop: spacing.xs },
    title: { ...typography.titleMd, color: colors.neutral },
    subHeading: { ...typography.titleMd, color: colors.neutral },
    toggle: { ...typography.labelLg, flex: 1, color: colors.secondary },
    detailLink: { ...typography.labelLg, flex: 1, color: colors.primaryDark },
    content: { gap: spacing.md, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
    timelineBlock: { gap: spacing.md },
    decisionBlock: { gap: spacing.xs, paddingTop: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    group: { gap: spacing.xs, paddingLeft: spacing.sm, borderLeftWidth: 2, borderLeftColor: colors.accentBorder },
    compactEvent: { gap: spacing.sm },
    eventHeading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    timeRows: { gap: spacing.sm },
    timeRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: spacing.md, rowGap: spacing.xs },
    timeLabel: { ...typography.caption, color: colors.secondary, flexGrow: 1, flexBasis: 100 },
    timeValue: { ...typography.labelSm, color: colors.neutral, fontVariant: ['tabular-nums'] },
    eventTitle: { ...typography.labelLg, color: colors.neutral },
    detail: { ...typography.bodyMd, color: colors.secondary },
  });
  return { colors, styles };
});
