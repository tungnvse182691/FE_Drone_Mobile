import { useLocalSearchParams } from 'expo-router';
import { CrewR4TaskWorkflowPanel } from '../../src/components/crew/CrewR4TaskWorkflowPanel';
import { CrewInspectionTaskReadPanel } from '../../src/components/crew/CrewInspectionTaskReadPanel';

export default function CrewWoDetailScreen() {
  const params = useLocalSearchParams<{ projectId?: string; id?: string; recoveryScope?: string }>();
  const projectId = typeof params.projectId === 'string' ? params.projectId : '';
  const taskId = typeof params.id === 'string' ? params.id : '';
  const recoveryScope = typeof params.recoveryScope === 'string' ? params.recoveryScope : undefined;
  if (recoveryScope) {
    return <CrewR4TaskWorkflowPanel key={JSON.stringify([projectId, taskId, recoveryScope])}
      projectId={projectId} taskId={taskId} recoveryScope={recoveryScope} />;
  }
  return <CrewInspectionTaskReadPanel key={JSON.stringify([projectId, taskId])} projectId={projectId} taskId={taskId} />;
}
