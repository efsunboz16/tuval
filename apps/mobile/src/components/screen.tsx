import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { makeStyles, spacing } from '@/theme';

interface ScreenProps {
  children: ReactNode;
  /** Pinned to the bottom, in the thumb zone (DESIGN.md §5.4). */
  footer?: ReactNode;
  /** The stack header already covers the top inset. */
  underHeader?: boolean;
}

/** A scrolling page on titanyum that keeps fields above the keyboard. */
export function Screen({ children, footer, underHeader = false }: ScreenProps) {
  const styles = useStyles();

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

const useStyles = makeStyles((c) => ({
  page: { flex: 1, backgroundColor: c.paper },
  content: { flexGrow: 1, gap: spacing[4], padding: spacing[3] },
  footer: { gap: spacing[2], paddingHorizontal: spacing[3], paddingBottom: spacing[3] },
}));
