import { useLocalSearchParams } from 'expo-router';
import { CrewR4TaskWorkflowPanel } from '../../src/components/crew/CrewR4TaskWorkflowPanel';
import { CrewInspectionTaskReadPanel } from '../../src/components/crew/CrewInspectionTaskReadPanel';

export default function CrewWoDetailScreen() {
  const params = useLocalSearchParams<{ projectId?: string; id?: string; recoveryScope?: string; offline?: string; assignmentId?: string; snapshotId?: string; normalItemId?:string; normalPackageId?:string }>();
  const projectId = typeof params.projectId === 'string' ? params.projectId : '';
  const taskId = typeof params.id === 'string' ? params.id : '';
  const recoveryScope = typeof params.recoveryScope === 'string' ? params.recoveryScope : undefined;
  if (recoveryScope) {
    return <CrewR4TaskWorkflowPanel key={JSON.stringify([projectId, taskId, recoveryScope])}
      projectId={projectId} taskId={taskId} recoveryScope={recoveryScope} />;
  }
  if (params.offline === '1') {
    const { CrewOfflineFieldTask } = require('../../src/components/crew/CrewOfflineFieldTask') as typeof import('../../src/components/crew/CrewOfflineFieldTask');
    return <CrewOfflineFieldTask projectId={projectId} taskId={taskId} assignmentId={params.assignmentId} snapshotId={params.snapshotId} />;
  }
  return <CrewInspectionTaskReadPanel key={JSON.stringify([projectId, taskId, params.assignmentId, params.normalItemId, params.normalPackageId])}
    projectId={projectId} taskId={taskId} assignmentId={params.assignmentId}
    normalItemId={params.normalItemId} normalPackageId={params.normalPackageId} />;
}
