import Feather from '@expo/vector-icons/Feather';
import type { DigitizeIssueCode } from '@tuval/shared';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BURST_FRAMES, type BurstStep } from '@/features/camera/burst';
import type { FrameMetrics, LiveIssueCode } from '@/features/camera/frame-quality';
import type { FramingCode } from '@/features/camera/framing';
import { LEVEL_TOLERANCE_DEGREES, type Level } from '@/features/camera/level';
import { t } from '@/i18n';
import { selectionTick } from '@/lib/haptics';
import { pigments, radius, spacing, studio, type } from '@/theme';

/** The meter's full width, in degrees: past this the tilt is simply "a lot". */
const METER_DEGREES = 20;

/**
 * The flatness indicator (DIGITIZATION.md §3.2): the pose it reads (wall or table), the
 * tilt in degrees and a short meter whose tolerance band is marked. Silent to screen
 * readers while within tolerance; a tilt is announced once it changes.
 */
export function LevelIndicator({ level }: { level: Level | null }) {
  if (!level) return null;
  const fill = Math.min(1, level.degrees / METER_DEGREES);
  const color = level.ok ? studio.status.krom : pigments.kadmiyum;
  const label = level.ok
    ? t(`upload.camera.level.ok.${level.mode}`)
    : t(`upload.camera.level.tilted.${level.mode}`, { degrees: level.degrees });

  return (
    <View
      style={styles.level}
      accessible
      accessibilityLabel={label}
      accessibilityLiveRegion={level.ok ? 'none' : 'polite'}
    >
      <Feather name={level.mode === 'wall' ? 'smartphone' : 'square'} size={16} color={color} />
      <View style={styles.meter}>
        <View
          style={[styles.band, { width: `${(LEVEL_TOLERANCE_DEGREES / METER_DEGREES) * 100}%` }]}
        />
        <View style={[styles.needle, { left: `${fill * 100}%`, backgroundColor: color }]} />
      </View>
      <Text style={[styles.levelText, { color }]}>{`${level.degrees}°`}</Text>
    </View>
  );
}

/** The live checks' findings, each with what to do about it; nothing when all is well. */
export function CheckList({
  issues,
  emphasis,
}: {
  issues: readonly LiveIssueCode[];
  /** The last shot's problems (a retake): shown first. */
  emphasis: readonly DigitizeIssueCode[];
}) {
  if (issues.length === 0) return null;
  const ordered = [
    ...issues.filter((code) => emphasis.includes(code)),
    ...issues.filter((code) => !emphasis.includes(code)),
  ];

  return (
    <View style={styles.checks} accessibilityLiveRegion="polite">
      {ordered.slice(0, 2).map((code) => (
        <View key={code} style={styles.check}>
          <Feather name="alert-circle" size={16} color={pigments.kadmiyum} />
          <Text style={styles.checkText}>{t(`upload.camera.checks.${code}`)}</Text>
        </View>
      ))}
    </View>
  );
}

/**
 * How to frame the work, from its live corners (ROADMAP 9.6a): closer, farther, face on;
 * or, without corners, to get all four edges in.
 */
export function FramingList({ issues, found }: { issues: readonly FramingCode[]; found: boolean }) {
  const lines = found
    ? issues.map((code) => t(`upload.camera.framing.${code}`))
    : [t('upload.camera.framing.NONE')];
  if (lines.length === 0) return null;
  return (
    <View style={styles.checks} accessibilityLiveRegion="polite">
      {lines.map((line) => (
        <View key={line} style={styles.check}>
          <Feather name="maximize" size={16} color={pigments.kadmiyum} />
          <Text style={styles.checkText}>{line}</Text>
        </View>
      ))}
    </View>
  );
}

/** The automatic shot on or off, beside the shutter (§3.5). */
export function AutoToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={t('upload.camera.auto')}
      accessibilityState={{ checked: on }}
      hitSlop={8}
      onPress={() => {
        selectionTick();
        onChange(!on);
      }}
      style={({ pressed }) => [styles.auto, on && styles.autoOn, pressed && styles.pressed]}
    >
      <Feather name="zap" size={16} color={on ? pigments.payne : studio.text} />
      <Text style={[styles.autoText, on && styles.autoTextOn]}>
        {on ? t('upload.camera.autoOn') : t('upload.camera.autoOff')}
      </Text>
    </Pressable>
  );
}

/** Why the last shot fell short (the review's issue codes), above the viewfinder. */
export function RetakeBanner({ issues }: { issues: readonly DigitizeIssueCode[] }) {
  return (
    <View style={styles.retake} accessible accessibilityRole="summary">
      <Text style={styles.retakeTitle}>{t('upload.retake.title')}</Text>
      {issues.map((code) => (
        <Text key={code} style={styles.retakeText}>
          {t(`upload.review.issues.${code}`)}
        </Text>
      ))}
    </View>
  );
}

/**
 * The burst for glare (ROADMAP 9.6b): which frame, which way to move the phone, how far
 * it has gone, and a way to go on without the rest.
 */
export function BurstBanner({
  step,
  frame,
  progress,
  onSkip,
}: {
  step: BurstStep;
  frame: number;
  progress: number;
  onSkip: () => void;
}) {
  return (
    <View style={[styles.retake, styles.burst]}>
      <View style={styles.burstText} accessible accessibilityLiveRegion="polite">
        <Text style={styles.retakeTitle}>
          {t('upload.camera.burst.title', { frame, total: BURST_FRAMES })}
        </Text>
        <Text style={styles.retakeText}>{t(`upload.camera.burst.${step}`)}</Text>
        <View style={styles.burstTrack} importantForAccessibility="no">
          <View style={[styles.burstFill, { width: `${Math.round(progress * 100)}%` }]} />
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        hitSlop={8}
        onPress={onSkip}
        style={({ pressed }) => [styles.auto, pressed && styles.pressed]}
      >
        <Text style={styles.autoText}>{t('upload.camera.burst.skip')}</Text>
      </Pressable>
    </View>
  );
}

/** Development only: the raw numbers behind the checks, for tuning the thresholds. */
export function DevMetrics({
  metrics,
  frameInfo,
}: {
  metrics: FrameMetrics | null;
  frameInfo: string | null;
}) {
  if (!__DEV__ || !metrics) return null;
  return (
    <Text style={styles.dev} accessibilityElementsHidden importantForAccessibility="no">
      {`sharp ${metrics.sharpness.toFixed(0)} · glare ${metrics.glarePct.toFixed(2)}% · ` +
        `bright ${metrics.brightPct.toFixed(1)}% · luma ${metrics.meanLuma.toFixed(0)}` +
        (frameInfo
          ? `
${frameInfo}`
          : '')}
    </Text>
  );
}

const veil = 'rgba(15, 34, 51, 0.72)';

const styles = StyleSheet.create({
  level: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    minHeight: 36,
    paddingHorizontal: spacing[3],
    borderRadius: 18,
    backgroundColor: veil,
  },
  meter: {
    width: 96,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(250, 250, 247, 0.2)',
    justifyContent: 'center',
  },
  band: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 3,
    backgroundColor: 'rgba(250, 250, 247, 0.35)',
  },
  needle: { position: 'absolute', width: 4, height: 14, marginLeft: -2, borderRadius: 2 },
  levelText: { ...type('meta'), minWidth: 28, textAlign: 'right' },
  checks: { gap: spacing[1], alignSelf: 'stretch' },
  check: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    paddingVertical: spacing[1],
    paddingHorizontal: spacing[3],
    borderRadius: radius.control,
    backgroundColor: veil,
  },
  checkText: { ...type('small'), color: studio.text, flex: 1 },
  retake: {
    gap: spacing[0],
    padding: spacing[3],
    borderRadius: radius.control,
    borderLeftWidth: 3,
    borderLeftColor: pigments.kadmiyum,
    backgroundColor: veil,
  },
  retakeTitle: { ...type('label'), color: studio.text },
  burst: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], alignSelf: 'stretch' },
  burstText: { flex: 1, gap: spacing[1] },
  burstTrack: { height: 4, borderRadius: 2, backgroundColor: studio.textSecondary },
  burstFill: { height: 4, borderRadius: 2, backgroundColor: pigments.kadmiyum },
  retakeText: { ...type('small'), color: studio.textSecondary },
  dev: { ...type('meta'), color: studio.textSecondary, textAlign: 'center' },
  auto: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    minHeight: 36,
    paddingHorizontal: spacing[3],
    borderRadius: 18,
    borderWidth: 1,
    borderColor: studio.text,
    backgroundColor: veil,
  },
  autoOn: { backgroundColor: pigments.kadmiyum, borderColor: pigments.kadmiyum },
  autoText: { ...type('small'), color: studio.text },
  autoTextOn: { color: pigments.payne },
  pressed: { opacity: 0.7 },
});
