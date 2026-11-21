import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, spacing } from '@/theme';

interface ScreenProps {
  children: ReactNode;
  /** Pinned to the bottom, in the thumb zone (DESIGN.md §5.4). */
  footer?: ReactNode;
  /** The stack header already covers the top inset. */
  underHeader?: boolean;
}

/** A scrolling page on titanyum that keeps fields above the keyboard. */
export function Screen({ children, footer, underHeader = false }: ScreenProps) {
  return (
    <SafeAreaView style={styles.page} edges={underHeader ? ['bottom'] : ['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.page}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.titanyum },
  content: { flexGrow: 1, gap: spacing[4], padding: spacing[3] },
  footer: { gap: spacing[2], paddingHorizontal: spacing[3], paddingBottom: spacing[3] },
});
