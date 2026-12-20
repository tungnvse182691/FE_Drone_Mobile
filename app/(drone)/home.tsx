import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaScreen } from '../../src/components/SafeAreaScreen';
import { AppHeader } from '../../src/components/AppHeader';
import { Card } from '../../src/components/Card';
import { OverviewRoadImage, homeOverviewStyles as overview } from '../../src/components/OverviewRoadImage';
import { AnimatedPressable } from '../../src/components/AnimatedPressable';
import { warmColors as colors, warmTypography as typography } from '../../src/design-tokens';
import { useAuthStore } from '../../src/store/auth';

export default function DroneHomeScreen() {
  const router = useRouter();
  const operator = useAuthStore(state => state.user);
  const firstName = operator?.full_name?.trim().split(/\s+/).at(-1);
  const [today] = useState(() => new Date());

  return (
    <SafeAreaScreen appearance="operator" scroll contentContainerStyle={styles.screenContent}
      header={<AppHeader title={firstName ? `Chào ${firstName}!` : 'Trang chủ'} variant="operatorCompact"
        subtitle={new Intl.DateTimeFormat('vi-VN', {
          weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh',
        }).format(today)} />}>
      <Card style={[overview.card, styles.overviewCard]}>
        <View testID="survey-v2-home-entry" style={overview.body}>
          <OverviewRoadImage testID="operator-home-progress-art" showDrone source={require('../../assets/drone/terrain-hero.jpg')} />
          <View style={[overview.heading, styles.overviewHeading]}>
            <Text style={overview.title}>Nhiệm vụ khảo sát</Text>
            <Text style={overview.description}>
              Mở danh sách nhiệm vụ Survey V2 để xem phạm vi, trạng thái và các bước tiếp theo.
            </Text>
          </View>
          <AnimatedPressable
            testID="open-survey-v2-tasks"
            onPress={() => router.push('/(drone)/requests')}
            accessibilityRole="button"
            accessibilityLabel="Mở nhiệm vụ khảo sát"
            android_ripple={{ color: colors.accentSoft }}
            pressedScale={0.98}
            style={styles.openTasksButton}
          >
            <Text style={styles.openTasksText}>Xem nhiệm vụ khảo sát</Text>
            <MaterialIcons name="arrow-forward" size={18} color={colors.onPrimary} />
          </AnimatedPressable>
        </View>
      </Card>
    </SafeAreaScreen>
  );
}

const styles = StyleSheet.create({
  screenContent: { padding: 0, paddingBottom: 36 },
  overviewCard: { marginHorizontal: 16, marginBottom: 10 },
  overviewHeading: { minHeight: 112 },
  openTasksButton: {
    minHeight: 48,
    borderRadius: 16,
    paddingHorizontal: 14,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  openTasksText: { ...typography.labelLg, color: colors.onPrimary },
});
