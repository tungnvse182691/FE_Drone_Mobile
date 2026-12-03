import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { CrewRepairContext, CrewRepairEventTime } from '../../api/crewApi';
import { warmColors as colors, radius, spacing, warmTypography as typography } from '../../design-tokens';
import { CrewPressable } from './CrewMotion';
import { crewHistoryTime } from './CrewTaskFacts';

const assessmentLabels: Record<string, string> = {
  METADATA_MISSING: 'Hồ sơ chưa có dữ liệu đối chiếu giờ.',
  INSUFFICIENT: 'Chưa đủ dữ liệu để ước tính giờ.',
  CONTRADICTORY: 'Dữ liệu đối chiếu giờ không nhất quán.',
  SOURCE_INVALID: 'Nguồn đối chiếu giờ không hợp lệ.',
};

function EventTime({ title, event }: { title: string; event: CrewRepairEventTime }) {
  const assessment = event.timeAssessment;
  const estimate = assessment?.status === 'CONSISTENT_UNDER_ASSUMPTIONS' ? assessment.estimatedAt : null;
  return <View style={styles.group}>
    <Text style={styles.eventTitle}>{title}</Text>
    {event.claimedAt ? <Text style={styles.detail}>Crew khai báo · {crewHistoryTime(event.claimedAt)}</Text> : null}
    {event.serverReceivedAt ? <Text style={styles.detail}>Máy chủ tiếp nhận · {crewHistoryTime(event.serverReceivedAt)}</Text> : null}
    {estimate ? <Text style={styles.detail}>Ước tính có điều kiện · {crewHistoryTime(estimate)}</Text> : null}
    <Text style={styles.detail}>{event.verifiedOriginalAt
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
  if (context.mode !== 'NORMAL' || !timing || timing.bindingId !== context.bindingId ||
    timing.taskId !== taskId || timing.assignmentId !== assignmentId || !(timing.start || timing.finish)) return null;

  const review = context.attempt?.review;
  const decision = timing.normalOfflineReview?.currentDecision;
  const evidenceAccepted = review?.decision === 'ACCEPT' && decision?.basis === 'NORMAL_OFFLINE_EVIDENCE_V1' &&
    decision.reviewId === review.reviewId && decision.attemptId === context.attempt?.attemptId &&
    decision.submissionId === context.attempt?.effectiveSubmissionId;
  const final = context.status === 'Confirmed' && context.finalDecision?.result === 'CONFIRMED' ? context.finalDecision : null;

  return <View style={styles.section}>
    <CrewPressable style={styles.heading} accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)}>
      <Text style={[typography.labelLg, styles.title]}>Thời gian và kết quả duyệt</Text>
      <MaterialIcons name={expanded ? 'expand-less' : 'expand-more'} size={24} color={colors.secondary} />
    </CrewPressable>
    {timing.finish ? <Text style={styles.detail}>{timing.finish.verifiedOriginalAt
      ? 'Đã tiếp nhận kết thúc thi công.'
      : 'Đã tiếp nhận kết thúc thi công · Giờ gốc chưa xác minh'}</Text> : null}
    {expanded ? <View style={styles.content}>
      {timing.start ? <EventTime title="Bắt đầu thi công" event={timing.start} /> : null}
      {timing.finish ? <EventTime title="Kết thúc thi công" event={timing.finish} /> : null}
      {evidenceAccepted ? <Text style={styles.detail}>PM chấp nhận theo chứng cứ · {crewHistoryTime(decision.reviewedAt)}</Text>
        : review?.decision === 'ACCEPT' ? <Text style={styles.detail}>PM đã chấp nhận hồ sơ.</Text> : null}
      {final ? <Text style={styles.detail}>Giám sát đã nghiệm thu · {crewHistoryTime(final.at)}</Text> : null}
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
