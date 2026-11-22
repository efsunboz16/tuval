import type { ComponentRef, ReactNode, Ref } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { colors, CONTROL_HEIGHT, lines, radius, spacing, type } from '@/theme';

interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  ref?: Ref<ComponentRef<typeof TextInput>>;
}

/** Labelled input with hint and error; an error shows as an alizarin edge only (§6). */
export function TextField({ label, hint, error, ref, ...props }: TextFieldProps) {
  return (
    <View style={styles.field}>
      <Text style={styles.label} nativeID={`${label}-label`}>
        {label}
      </Text>
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        accessibilityHint={error ?? hint}
        placeholderTextColor={colors.grafit}
        style={[
          styles.input,
          props.multiline ? styles.inputMultiline : null,
          error ? styles.inputError : null,
        ]}
        {...props}
      />
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : hint ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}
    </View>
  );
}

interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Read by screen readers; the visible label may hold a link. */
  accessibilityLabel: string;
  error?: string | undefined;
  children: ReactNode;
}

/** A checkbox row; the whole row toggles, links inside it open their page. */
export function Checkbox({
  checked,
  onChange,
  accessibilityLabel,
  error,
  children,
}: CheckboxProps) {
  return (
    <View style={styles.checkboxBlock}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        accessibilityLabel={accessibilityLabel}
        onPress={() => onChange(!checked)}
        style={styles.checkboxRow}
      >
        <View style={[styles.box, checked && styles.boxChecked, error ? styles.inputError : null]}>
          {checked ? <Text style={styles.tick}>✓</Text> : null}
        </View>
        <Text style={styles.checkboxText}>{children}</Text>
      </Pressable>
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

/** A form-level message, announced when it appears. */
export function FormMessage({ tone, children }: { tone: 'error' | 'success'; children: string }) {
  return (
    <View
      accessibilityLiveRegion="assertive"
      style={[styles.message, tone === 'error' ? styles.messageError : styles.messageSuccess]}
    >
      <Text
        style={[styles.messageText, { color: tone === 'error' ? colors.alizarin : colors.krom }]}
      >
        {children}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing[0] },
  label: { ...type('label'), color: colors.payne },
  input: {
    ...type('body'),
    minHeight: CONTROL_HEIGHT,
    paddingHorizontal: spacing[2],
    paddingVertical: 0,
    borderWidth: 1,
    borderColor: lines.input,
    borderRadius: radius.control,
    backgroundColor: colors.titanyum,
    color: colors.payne,
  },
  inputMultiline: { minHeight: 120, paddingVertical: spacing[2], textAlignVertical: 'top' },
  inputError: { borderColor: colors.alizarin, borderWidth: 2 },
  hint: { ...type('small'), color: colors.grafit },
  error: { ...type('small'), color: colors.alizarin },
  checkboxBlock: { gap: spacing[0] },
  checkboxRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing[2], minHeight: 44 },
  box: {
    width: 24,
    height: 24,
    marginTop: 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: lines.input,
    borderRadius: 4,
    backgroundColor: colors.titanyum,
  },
  boxChecked: { backgroundColor: colors.payne, borderColor: colors.payne },
  tick: { color: colors.titanyum, fontSize: 16, lineHeight: 18, fontWeight: '700' },
  checkboxText: { ...type('body'), color: colors.payne, flex: 1 },
  message: { padding: spacing[2], borderRadius: radius.control, borderWidth: 1 },
  messageError: { borderColor: colors.alizarin },
  messageSuccess: { borderColor: colors.krom },
  messageText: { ...type('body') },
});
