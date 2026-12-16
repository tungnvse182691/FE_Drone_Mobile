import { useLocalSearchParams } from 'expo-router';
import { CrewTaskMap } from '../../src/components/crew/CrewTaskMap';

export default function CrewTaskMapScreen() {
  const params = useLocalSearchParams<{ projectId?: string; id?: string }>();
  const projectId = typeof params.projectId === 'string' ? params.projectId : '';
  const taskId = typeof params.id === 'string' ? params.id : '';
  return <CrewTaskMap key={JSON.stringify([projectId, taskId])} projectId={projectId} taskId={taskId} />;
}
