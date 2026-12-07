import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { CrewRepairContext, CrewRepairEventTime } from '../../api/crewApi';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../design-tokens';
import { CrewPressable } from './CrewMotion';
import { crewHistoryTime } from './CrewTaskFacts';
import { CrewTechnicalDetails } from './CrewTechnicalDetails';

import { fastTrackTimeReadback } from '../../api/crewFastTrackFeedback';

const validTime = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
const verifiedTime = (event: CrewRepairEventTime) => validTime(event.verifiedOriginalAt) &&
  ['VERIFIED_ONLINE', 'VERIFIED_OFFLINE'].includes(event.timeProvenance ?? '');

const assessmentLabels: Record<string, string> = {
  METADATA_MISSING: 'Hồ sơ chưa có dữ liệu đối chiếu giờ.',
  INSUFFICIENT: 'Chưa đủ dữ liệu để ước tính giờ.',
  CONTRADICTORY: 'Dữ liệu đối chiếu giờ không nhất quán.',
  SOURCE_INVALID: 'Nguồn đối chiếu giờ không hợp lệ.',
};

function EventTime({ title, event, strict = false }: { title: string; event: CrewRepairEventTime; strict?: boolean }) {
  const assessment = event.timeAssessment;
  const estimate = assessment?.status === 'CONSISTENT_UNDER_ASSUMPTIONS' ? assessment.estimatedAt : null;
  return <View style={styles.group}>
    <Text style={styles.eventTitle}>{title}</Text>
    {event.claimedAt ? <Text style={styles.detail}>Crew khai báo · {crewHistoryTime(event.claimedAt)}</Text> : null}
    {event.serverReceivedAt ? <Text style={styles.detail}>Máy chủ tiếp nhận · {crewHistoryTime(event.serverReceivedAt)}</Text> : null}
    {estimate ? <Text style={styles.detail}>Ước tính có điều kiện · {crewHistoryTime(estimate)}</Text> : null}
    <Text style={styles.detail}>{(strict ? verifiedTime(event) : validTime(event.verifiedOriginalAt))
      ? `Giờ gốc đã xác minh · ${crewHistoryTime(event.verifiedOriginalAt)}`
      : 'Giờ gốc chưa được xác minh.'}</Text>
    {!estimate && assessment ? <Text style={styles.detail}>{assessmentLabels[assessment.status] ?? 'Chưa có kết quả đối chiếu giờ.'}</Text> : null}
  </View>;
}

export function CrewRepairExecutionReadback({ context, taskId, assignmentId }: {
  context: CrewRepairContext; taskId: string; assignmentId?: string | null;
}) {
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

  return <View style={styles.section}>
    <CrewPressable style={styles.heading} accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)}>
      <Text style={[typography.labelLg, styles.title]}>Thời gian và kết quả duyệt</Text>
      <MaterialIcons name={expanded ? 'expand-less' : 'expand-more'} size={24} color={colors.secondary} />
    </CrewPressable>
    {fastTrack ? <>
      <Text style={styles.detail}>{fastTrackSummary}</Text>
      {fastTrack.signedSynced && !fastTrackSummary?.includes('xác nhận thao tác ký')
        ? <Text style={styles.detail}>Máy chủ đã xác nhận thao tác ký.</Text> : null}
      {fastTrack.unverified ? <Text style={styles.detail}>Giờ thi công gốc chưa được xác minh.</Text> : null}
      {!timing.finish ? <Text style={styles.detail}>{fastTrack.window}</Text> : null}
    </> : timing.finish ? <Text style={styles.detail}>{timing.finish.verifiedOriginalAt
      ? 'Đã tiếp nhận kết thúc thi công.'
      : 'Đã tiếp nhận kết thúc thi công · Giờ gốc chưa xác minh'}</Text> : null}
    {expanded ? <View style={styles.content}>
      {timing.start ? <EventTime title="Bắt đầu thi công" event={timing.start} strict={!!fastTrack} /> : null}
      {timing.finish ? <EventTime title="Kết thúc thi công" event={timing.finish} strict={!!fastTrack} /> : null}
      {fastTrack ? <>
        {fastTrack.reconciliationMessage && fastTrack.reconciliationMessage !== fastTrackSummary
          ? <Text style={styles.detail}>{fastTrack.reconciliationMessage}</Text> : null}
        {fastTrack.reviewBlocks.filter(message => message !== fastTrackSummary).map(message =>
          <Text key={message} style={styles.detail}>{message}</Text>)}
        <CrewTechnicalDetails rows={[
          ['Quy trình', fastTrack.ft.supportedWorkflow ?? ''],
          ['Ủy quyền', fastTrack.ft.authorizationId ?? 'Chưa có dữ liệu'],
          ['Giờ máy chủ', crewHistoryTime(fastTrack.ft.serverNow)],
          ['Nguồn thời gian', fastTrack.ft.timeReadiness ?? 'Chưa có dữ liệu'],
          ['Khả năng xác minh', timing.reconciliationAvailability ?? 'Chưa có dữ liệu'],
          ['Dữ liệu còn thiếu', fastTrack.reasons.join(', ') || 'Không có mã được cung cấp'],
          ...(timing.attempt ? [
            ['Lượt nộp', timing.attempt.attemptId], ['Hồ sơ hiệu lực', timing.attempt.effectiveSubmissionId],
            ['Lượt nộp · bắt đầu', crewHistoryTime(timing.attempt.startedAt)],
            ['Lượt nộp · kết thúc', crewHistoryTime(timing.attempt.finishedAt)],
            ['Lượt nộp · nguồn giờ', timing.attempt.timeProvenance ?? 'Chưa có dữ liệu'],
          ] as [string,string][] : []),
          ...([['Bắt đầu', timing.start], ['Kết thúc', timing.finish]] as const).flatMap(([title,event]) => event ? [
            [title + ' · hiệu lực', event.effectId ?? ''], [title + ' · nguồn', event.originId ?? ''],
            [title + ' · người thực hiện', event.originalActorId ?? ''], [title + ' · hash', event.contentHash ?? ''],
            [title + ' · đồng bộ', `${event.sync?.state ?? 'Chưa có biên nhận ký'} / ${event.sync?.durableAcknowledgment === true ? 'durable' : 'chưa xác nhận'}`],
          ] as [string,string][] : []),
        ]}/>
      </> : null}
      {fastTrackDecision ? <Text style={styles.detail}>PM chấp nhận theo chứng cứ · {crewHistoryTime(fastTrackDecision.reviewedAt)}</Text>
        : evidenceAccepted ? <Text style={styles.detail}>PM chấp nhận theo chứng cứ · {crewHistoryTime(decision.reviewedAt)}</Text>
        : (fastTrack ? reviewed : review?.decision === 'ACCEPT') ? <Text style={styles.detail}>PM đã chấp nhận hồ sơ.</Text> : null}
      {final ? <Text style={styles.detail}>{context.mode === 'FAST_TRACK' ? 'PM đã xác nhận đóng hạng mục' : 'Giám sát đã nghiệm thu'} · {crewHistoryTime(final.at)}</Text> : null}
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
  section: { borderWidth: 1, borderColor: colors.border, borderRadius:radius.lg,backgroundColor:colors.surfaceWarm,padding:spacing.md,gap: spacing.sm },
  heading: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: spacing.sm },
  title: { ...typography.titleMd,flex: 1,minWidth:0,color: colors.neutral },
  content: { gap: spacing.md, paddingTop: spacing.sm,borderTopWidth:1,borderTopColor:colors.border },
  group: { gap: spacing.sm,paddingLeft:spacing.sm,borderLeftWidth:2,borderLeftColor:colors.accentBorder },
  eventTitle: { ...typography.labelLg,color:colors.neutral },
  detail: { ...typography.bodyMd, color: colors.secondary },
});
