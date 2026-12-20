import React from 'react';
import { useRouter } from 'expo-router';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { DRONE_REQUESTS } from '../../src/constants/routes';
import { EmptyState } from '../../src/components/EmptyState';

export default function DroneUploadRoute() {
  const router = useRouter();
  const openRequests = () => router.replace(DRONE_REQUESTS);
  return (
    <SafeAreaScreen appearance="operator" header={
      <AppHeader title="Tải dữ liệu khảo sát" subtitle="" variant="operatorCompact" showBack onBack={openRequests} />
    }>
      <EmptyState icon="cloud-upload" title="Mở chuyến bay để tải dữ liệu"
        message="Chọn chuyến bay từ danh sách hiện tại." actionLabel="Mở danh sách" onAction={openRequests} />
    </SafeAreaScreen>
  );
}
