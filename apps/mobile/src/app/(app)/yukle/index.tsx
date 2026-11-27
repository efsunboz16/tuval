import Feather from '@expo/vector-icons/Feather';
import type { DigitizeIssueCode } from '@tuval/shared';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { router } from 'expo-router';
import { useState, type ComponentProps } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { FormMessage } from '@/components/form';
import { Screen } from '@/components/screen';
import { UploadRow } from '@/components/upload/upload-row';
import { useUploadFlow } from '@/features/upload/flow';
import { useUploadQueue } from '@/features/upload/queue';
import { normalizePhoto } from '@/features/upload/render';
import { finishWebSession, useWebSession } from '@/features/upload/web-session';
import { t } from '@/i18n';
import { useSession } from '@/lib/session';
import { makeStyles, radius, spacing, type, useColors } from '@/theme';

function SourceOption({
  icon,
  label,
  hint,
  onPress,
  disabled,
}: {
  icon: ComponentProps<typeof Feather>['name'];
  label: string;
  hint: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const styles = useStyles();
  const c = useColors();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.option, pressed && styles.pressed]}
    >
      <Feather name={icon} size={24} color={c.text} />
      <View style={styles.optionText}>
        <Text style={styles.optionLabel}>{label}</Text>
        <Text style={styles.optionHint}>{hint}</Text>
      </View>
    </Pressable>
  );
}

/** Connected to the web's "Eser ekle" (ARCHITECTURE.md §8.2), with the way to end it. */
function ConnectedNote() {
  const styles = useStyles();
  const c = useColors();

  return (
    <View style={styles.connected} accessibilityLiveRegion="polite">
      <Feather name="monitor" size={20} color={c.text} />
      <View style={styles.optionText}>
        <Text style={styles.optionLabel}>{t('upload.connected.title')}</Text>
        <Text style={styles.optionHint}>{t('upload.connected.body')}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityHint={t('upload.connected.finishHint')}
        hitSlop={12}
        onPress={() => {
          finishWebSession();
          router.dismissTo('/');
        }}
        style={({ pressed }) => [styles.finish, pressed && styles.pressed]}
      >
        <Text style={styles.finishText}>{t('upload.connected.finish')}</Text>
      </Pressable>
    </View>
  );
}

/** Why the last photo fell short, so the next one avoids it (ROADMAP 9.5). */
function RetakeNote({ issues }: { issues: DigitizeIssueCode[] }) {
  const styles = useStyles();
  const c = useColors();

  return (
    <View style={styles.connected} accessibilityLiveRegion="polite">
      <Feather name="rotate-ccw" size={20} color={c.text} />
      <View style={styles.optionText}>
        <Text style={styles.optionLabel}>{t('upload.retake.title')}</Text>
        {issues.map((code) => (
          <Text key={code} style={styles.optionHint}>
            {t(`upload.review.issues.${code}`)}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** Where the photo comes from: camera, gallery, or the web's QR code (ROADMAP 8.5). */
export default function UploadSourceScreen() {
  const styles = useStyles();
  const c = useColors();

  const { user } = useSession();
  const flow = useUploadFlow();
  const queue = useUploadQueue(user?.id ?? null);
  const webSession = useWebSession(user?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function pickFromGallery() {
    setFailed(false);
    const result = await launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (result.canceled || !result.assets[0]) return;
    setBusy(true);
    try {
      flow.setSource(await normalizePhoto(result.assets[0].uri), 'gallery');
      router.push('/yukle/bilgiler');
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen underHeader>
      {webSession ? <ConnectedNote /> : null}
      <Text style={styles.lead}>{t('upload.source.lead')}</Text>
      {flow.retake ? <RetakeNote issues={flow.retake.issues} /> : null}
      {failed ? <FormMessage tone="error">{t('upload.source.pickFailed')}</FormMessage> : null}

      <View style={styles.options}>
        <SourceOption
          icon="camera"
          label={t('upload.source.camera')}
          hint={t('upload.source.cameraHint')}
          disabled={busy}
          onPress={() => router.push('/yukle/kamera')}
        />
        <SourceOption
          icon="image"
          label={t('upload.source.gallery')}
          hint={t('upload.source.galleryHint')}
          disabled={busy}
          onPress={() => void pickFromGallery()}
        />
        {webSession ? null : (
          <SourceOption
            icon="monitor"
            label={t('upload.source.web')}
            hint={t('upload.source.webHint')}
            disabled={busy}
            onPress={() => router.push('/yukle/tara')}
          />
        )}
      </View>

      {busy ? (
        <View style={styles.busy} accessibilityLiveRegion="polite">
          <ActivityIndicator color={c.text} />
          <Text style={styles.optionHint}>{t('upload.source.preparing')}</Text>
        </View>
      ) : null}

      {queue.items.length > 0 ? (
        <View>
          <Text style={styles.heading} accessibilityRole="header">
            {t('upload.source.pending')}
          </Text>
          {queue.items.map((item) => (
            <UploadRow key={item.id} item={item} sent={queue.progress.get(item.id)} />
          ))}
        </View>
      ) : null}
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  lead: { ...type('body'), color: c.text },
  options: { gap: spacing[2] },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    minHeight: 72,
    padding: spacing[3],
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: c.cetvel,
    backgroundColor: c.paper,
  },
  pressed: { opacity: 0.7 },
  optionText: { flex: 1, gap: spacing[0] },
  optionLabel: { ...type('label'), fontSize: 16, color: c.text },
  optionHint: { ...type('small'), color: c.muted },
  busy: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  heading: { ...type('h3'), color: c.text },
  connected: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    padding: spacing[3],
    borderRadius: radius.control,
    backgroundColor: c.wall,
  },
  finish: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing[2] },
  finishText: { ...type('label'), color: c.text, textDecorationLine: 'underline' },
}));
