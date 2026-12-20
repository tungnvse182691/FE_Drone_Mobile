import { useLocalSearchParams } from 'expo-router';
import { CrewTaskMap } from '../../src/components/crew/CrewTaskMap';
import { useAuthStore } from '../../src/store/auth';
import { currentQueueIdentity } from '../../src/offline/upload-queue';

export default function CrewTaskMapScreen() {
  useAuthStore(state => state.token);
  useAuthStore(state => state.user);
  useAuthStore(state => state.status);
  const owner = currentQueueIdentity();
  const params = useLocalSearchParams<{ projectId?: string; id?: string }>();
  const projectId = typeof params.projectId === 'string' ? params.projectId : '';
  const taskId = typeof params.id === 'string' ? params.id : '';
  if (owner?.role !== 'REPAIR_CREW') return null;
  return <CrewTaskMap inspectionRead key={JSON.stringify([owner.scope, owner.environment, projectId, taskId])}
    projectId={projectId} taskId={taskId} />;
}
