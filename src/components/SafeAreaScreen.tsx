import React, { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View, useWindowDimensions, type LayoutChangeEvent, type ScrollViewInstance, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { spacing } from '../design-tokens';
import { useRoadGuardTheme } from '../hooks/useRoadGuardTheme';
import { crewAdaptiveLayout } from './crew/crewAdaptiveLayout';

interface SafeAreaScreenProps {
  children: ReactNode;
  scroll?: boolean;
  header?: ReactNode;
  keyboardAware?: boolean;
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

export function SafeAreaScreen({ children, scroll, header, keyboardAware = false, scrollRef, onScrollLayout, appearance = 'default', contentContainerStyle }: SafeAreaScreenProps) {
  const { colors, header: headerTheme } = useRoadGuardTheme();
  const brandedArea = appearance === 'reporter' || appearance === 'crew' || appearance === 'operator';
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
      style={[styles.safeArea, { backgroundColor: brandedArea ? headerTheme.background : colors.canvas }, useProviderPadding && {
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
          style={[styles.scroll, { backgroundColor: colors.canvas }]}
          contentContainerStyle={[styles.content, crewLayout?.compact && { padding: crewLayout.inset }, styles.scrollContent, brandedArea && { paddingBottom: spacing.lg }, contentContainerStyle]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets={keyboardAware}
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.content, crewLayout?.compact && { padding: crewLayout.inset }, { backgroundColor: colors.canvas }, contentContainerStyle]}>{children}</View>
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
  },
  content: {
    padding: spacing.screenMargin,
  },
  scrollContent: {
    paddingBottom: 96,
  },
});
