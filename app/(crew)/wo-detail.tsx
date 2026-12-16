import { useLocalSearchParams } from 'expo-router';
import { CrewR4TaskWorkflowPanel } from '../../src/components/crew/CrewR4TaskWorkflowPanel';

export default function CrewWoDetailScreen() {
  const params = useLocalSearchParams<{ projectId?: string; id?: string }>();
  const projectId = typeof params.projectId === 'string' ? params.projectId : '';
  const taskId = typeof params.id === 'string' ? params.id : '';
  return <CrewR4TaskWorkflowPanel key={JSON.stringify([projectId, taskId])} projectId={projectId} taskId={taskId} />;
}
