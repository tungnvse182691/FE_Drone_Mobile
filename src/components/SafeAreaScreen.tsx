import React, { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View, useWindowDimensions, type LayoutChangeEvent, type ScrollViewInstance, type ScrollViewProps, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, spacing, warmColors } from '../design-tokens';
import { crewAdaptiveLayout } from './crew/crewAdaptiveLayout';

interface SafeAreaScreenProps {
  children: ReactNode;
  scroll?: boolean;
  header?: ReactNode;
  keyboardAware?: boolean;
  keyboardDismissMode?: ScrollViewProps['keyboardDismissMode'];
  scrollRef?: React.Ref<ScrollViewInstance>;
  onScrollLayout?: (event: LayoutChangeEvent) => void;
  appearance?: 'default' | 'warm' | 'reporter' | 'crew' | 'operator';
  contentContainerStyle?: StyleProp<ViewStyle>;
}

const ProviderInsetsContext = React.createContext(false);

/** Opt in at a route-group boundary; this does not create a SafeAreaProvider. */
export function ProviderInsetScreens({ children }: { children: ReactNode }) {
  return <ProviderInsetsContext.Provider value={true}>{children}</ProviderInsetsContext.Provider>;
}

export function SafeAreaScreen({ children, scroll, header, keyboardAware = false, keyboardDismissMode, scrollRef, onScrollLayout, appearance = 'default', contentContainerStyle }: SafeAreaScreenProps) {
  const providerInsets = React.useContext(ProviderInsetsContext);
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const crewLayout = (appearance === 'crew' || appearance === 'operator') ? crewAdaptiveLayout(width, fontScale) : null;
  // Crew Android native-stack reattachment can render native SafeAreaView with
  // zero padding while the provider already has valid insets. Commit the screen
  // and its padding together instead. Read the nearest provider (also in modals).
  const useProviderPadding = providerInsets && Platform.OS === 'android';
  const Container = useProviderPadding ? View : SafeAreaView;
  const screen = (
    <Container
      style={[styles.safeArea, appearance === 'warm' && { backgroundColor: warmColors.background }, (appearance === 'reporter' || appearance === 'crew' || appearance === 'operator') && { backgroundColor: warmColors.background }, useProviderPadding && {
        paddingTop: insets.top,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }]}
      {...(useProviderPadding ? {} : { edges: ['top', 'left', 'right'] as const })}
    >
      {header}
      {scroll ? (
        <ScrollView
          ref={scrollRef}
          onLayout={onScrollLayout}
          style={[styles.scroll, (appearance === 'reporter' || appearance === 'crew' || appearance === 'operator') && { backgroundColor: warmColors.background }]}
          contentContainerStyle={[styles.content, crewLayout?.compact && { padding: crewLayout.inset }, styles.scrollContent, (appearance === 'reporter' || appearance === 'crew' || appearance === 'operator') && { paddingBottom: spacing.lg }, contentContainerStyle]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets={keyboardAware}
          keyboardDismissMode={keyboardDismissMode ?? (Platform.OS === 'ios' ? 'interactive' : 'on-drag')}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.content, crewLayout?.compact && { padding: crewLayout.inset }, (appearance === 'reporter' || appearance === 'crew' || appearance === 'operator') && { backgroundColor: warmColors.background }, contentContainerStyle]}>{children}</View>
      )}
    </Container>
  );
  // ScrollView keyboard insets are iOS-only. Android full-screen modals can
  // keep their full height above the IME, so resize this opt-in screen instead.
  // Include the safe-area/header here so keyboard coordinates share its origin.
  return keyboardAware && scroll && Platform.OS === 'android'
    ? <KeyboardAvoidingView style={styles.scroll} behavior="height">{screen}</KeyboardAvoidingView>
    : screen;
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  safeArea: {
    flex: 1,
    backgroundColor: colors.surfaceAlt,
  },
  content: {
    padding: spacing.screenMargin,
  },
  scrollContent: {
    paddingBottom: 96,
  },
});
