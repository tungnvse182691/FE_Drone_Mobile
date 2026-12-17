import { useLocalSearchParams } from 'expo-router';
import { CrewR4TaskWorkflowPanel } from '../../src/components/crew/CrewR4TaskWorkflowPanel';

export default function CrewWoDetailScreen() {
  const params = useLocalSearchParams<{ projectId?: string; id?: string; recoveryScope?: string }>();
  const projectId = typeof params.projectId === 'string' ? params.projectId : '';
  const taskId = typeof params.id === 'string' ? params.id : '';
  const recoveryScope = typeof params.recoveryScope === 'string' ? params.recoveryScope : undefined;
  return <CrewR4TaskWorkflowPanel key={JSON.stringify([projectId, taskId, recoveryScope])}
    projectId={projectId} taskId={taskId} recoveryScope={recoveryScope} />;
}
