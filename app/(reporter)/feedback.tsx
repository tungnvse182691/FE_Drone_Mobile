import { ReporterHeader } from '../../src/components/ReporterHeader';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../../src/components/reporter/Button';
import { Card } from '../../src/components/Card';
import { roadGuardThemes, type RoadGuardTheme, spacing, warmTypography as typography } from '../../src/design-tokens';
import { useRoadGuardTheme } from '../../src/hooks/useRoadGuardTheme';
import { REPORTER_HOME, REPORTER_TRACK } from '../../src/constants/routes';

export default function ReporterFeedbackScreen() {
  const theme = useRoadGuardTheme();
  const { isDark, tones } = theme;
  const styles = isDark ? darkStyles : lightStyles;
  const router = useRouter();

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ReporterHeader title="Đánh giá phản ánh" onBack={() => router.canGoBack() ? router.back() : router.replace(REPORTER_TRACK)} />
      <View style={styles.centered}>
        <Card style={styles.card}>
          <View style={styles.glyph}><MaterialIcons name="rate-review" size={22} color={tones.info.foreground} accessible={false} /></View>
          <Text style={[typography.titleMd, styles.title]}>Đánh giá chưa khả dụng</Text>
          <Text style={[typography.bodyMd, styles.body]}>
            Hệ thống chưa mở chức năng đánh giá chất lượng xử lý cho người dân. Vui lòng quay lại sau.
          </Text>
          <Button variant="primary" title="Về trang chủ" onPress={() => router.replace(REPORTER_HOME)} />
        </Card>
      </View>
    </SafeAreaView>
  );
}

function createStyles(theme: RoadGuardTheme) {
  const { colors, header, tones } = theme;
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: header.background },
    centered: { flex: 1, backgroundColor: colors.canvas, padding: spacing.screenMargin },
    card: { alignItems: 'flex-start', padding: spacing.cardPadding, gap: spacing.sm + spacing.xs, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    glyph: { width: 40, height: 40, borderRadius: 20, backgroundColor: tones.info.background, alignItems: 'center', justifyContent: 'center' },
    title: { color: colors.onSurface },
    body: { color: colors.secondary },
  });
}

const lightStyles = createStyles(roadGuardThemes.light);
const darkStyles = createStyles(roadGuardThemes.dark);
