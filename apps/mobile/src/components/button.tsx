import type { ReactNode } from 'react';
import { Pressable, Text, type PressableProps } from 'react-native';

import { CONTROL_HEIGHT, makeStyles, radius, spacing, type } from '@/theme';

type Variant = 'primary' | 'outline' | 'link';

interface ButtonProps extends Omit<PressableProps, 'children' | 'style'> {
  variant?: Variant;
  children: ReactNode;
}

/** The app's button: payne fill, an outline variant and a text link (DESIGN.md §6). */
export function Button({ variant = 'primary', disabled, children, ...props }: ButtonProps) {
  const styles = useStyles();

  return (
    <Pressable
      accessibilityRole={variant === 'link' ? 'link' : 'button'}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      hitSlop={variant === 'link' ? 8 : 0}
      style={({ pressed }) => [styles.base, styles[variant], (pressed || disabled) && styles.dim]}
      {...props}
    >
      <Text style={[styles.text, variant === 'primary' ? styles.textOnFill : styles.textPlain]}>
        {children}
      </Text>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  base: { alignItems: 'center', justifyContent: 'center' },
  primary: {
    minHeight: CONTROL_HEIGHT,
    paddingHorizontal: spacing[3],
    borderRadius: radius.control,
    backgroundColor: c.text,
  },
  outline: {
    minHeight: CONTROL_HEIGHT,
    paddingHorizontal: spacing[3],
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: c.cetvel,
    backgroundColor: c.paper,
  },
  link: { minHeight: 44, alignSelf: 'flex-start' },
  dim: { opacity: 0.7 },
  text: { ...type('label'), fontSize: 16 },
  textOnFill: { color: c.paper },
  textPlain: { color: c.text, textDecorationLine: 'none' },
}));
