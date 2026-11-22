import { ARTWORK_VISIBILITIES, MEDIUMS, SURFACES, type ArtworkVisibility } from '@tuval/shared';
import { Image } from 'expo-image';
import { Redirect, router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { Checkbox, FormMessage, TextField } from '@/components/form';
import { Screen } from '@/components/screen';
import {
  checkDraft,
  EMPTY_DRAFT,
  type DraftField,
  type DraftValues,
} from '@/features/upload/draft-form';
import { useUploadFlow } from '@/features/upload/flow';
import { enqueue } from '@/features/upload/queue';
import { getWebSession } from '@/features/upload/web-session';
import { connectedSession } from '@/features/upload/web-session-state';
import { t } from '@/i18n';
import { useSession } from '@/lib/session';
import { colors, lines, radius, spacing, type } from '@/theme';

function Group({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <View style={styles.group} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.chips}>{children}</View>
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

function VisibilityOption({
  value,
  selected,
  onPress,
}: {
  value: ArtworkVisibility;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={[styles.visibility, selected && styles.visibilitySelected]}
    >
      <View style={[styles.radio, selected && styles.radioSelected]} />
      <View style={styles.visibilityText}>
        <Text style={styles.label}>{t(`upload.visibility.${value}.label`)}</Text>
        <Text style={styles.hint}>{t(`upload.visibility.${value}.hint`)}</Text>
      </View>
    </Pressable>
  );
}

/** The wall label: the same fields and rules as the web's edit form (shared schema). */
export default function DetailsScreen() {
  const { user } = useSession();
  const { rendered } = useUploadFlow();
  const [values, setValues] = useState<DraftValues>(EMPTY_DRAFT);
  const [errors, setErrors] = useState<ReadonlySet<DraftField>>(new Set());
  const [saveFailed, setSaveFailed] = useState(false);

  if (!rendered || !user) return <Redirect href="/yukle" />;

  const set = <K extends keyof DraftValues>(key: K, value: DraftValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));
  const errorOf = (field: DraftField) =>
    errors.has(field) ? t(`upload.details.errors.${field}`) : undefined;

  function submit() {
    if (!rendered || !user) return;
    setSaveFailed(false);
    const result = checkDraft(values);
    if (!result.ok) {
      setErrors(new Set(result.fields));
      return;
    }
    setErrors(new Set());
    try {
      // Connected to the web's "Eser ekle": the work shows up there too (ARCHITECTURE.md §8.2).
      const session = connectedSession(getWebSession(), user.id, new Date());
      const draft = session ? { ...result.draft, uploadSessionId: session.id } : result.draft;
      const item = enqueue({ ownerId: user.id, image: rendered, draft });
      router.replace({ pathname: '/yukle/gonder', params: { id: item.id } });
    } catch {
      setSaveFailed(true);
    }
  }

  return (
    <Screen underHeader footer={<Button onPress={submit}>{t('upload.details.submit')}</Button>}>
      <View style={styles.preview}>
        <Image
          source={{ uri: rendered.uri }}
          style={{ width: '100%', aspectRatio: rendered.width / rendered.height }}
          contentFit="contain"
          accessibilityIgnoresInvertColors
        />
      </View>

      {saveFailed ? (
        <FormMessage tone="error">{t('upload.details.errors.saveFailed')}</FormMessage>
      ) : null}
      {errors.size > 0 ? (
        <FormMessage tone="error">{t(`upload.details.errors.${[...errors][0]!}`)}</FormMessage>
      ) : null}

      <TextField
        label={t('upload.details.artworkTitle')}
        value={values.title}
        onChangeText={(text) => set('title', text)}
        maxLength={120}
        returnKeyType="next"
        error={errorOf('title')}
      />
      <TextField
        label={t('upload.details.year')}
        value={values.year}
        onChangeText={(text) => set('year', text)}
        keyboardType="number-pad"
        maxLength={4}
        error={errorOf('year')}
      />

      <Group label={t('upload.details.medium')} error={errorOf('medium')}>
        {MEDIUMS.map((medium) => (
          <Chip
            key={medium}
            label={t(`art.medium.${medium}`)}
            selected={values.medium === medium}
            onPress={() => set('medium', medium)}
          />
        ))}
      </Group>

      <Group label={t('upload.details.surface')}>
        <Chip
          label={t('upload.details.surfaceNone')}
          selected={values.surface === null}
          onPress={() => set('surface', null)}
        />
        {SURFACES.map((surface) => (
          <Chip
            key={surface}
            label={t(`art.surface.${surface}`)}
            selected={values.surface === surface}
            onPress={() => set('surface', surface)}
          />
        ))}
      </Group>

      <View style={styles.group}>
        <Text style={styles.label}>{t('upload.details.dimensions')}</Text>
        <View style={styles.pair}>
          <View style={styles.half}>
            <TextField
              label={t('upload.details.heightCm')}
              value={values.heightCm}
              onChangeText={(text) => set('heightCm', text)}
              keyboardType="decimal-pad"
              error={errorOf('heightCm')}
            />
          </View>
          <View style={styles.half}>
            <TextField
              label={t('upload.details.widthCm')}
              value={values.widthCm}
              onChangeText={(text) => set('widthCm', text)}
              keyboardType="decimal-pad"
              error={errorOf('widthCm')}
            />
          </View>
        </View>
        <Text style={styles.hint}>{t('upload.details.dimensionsHint')}</Text>
      </View>

      <TextField
        label={t('upload.details.tags')}
        hint={t('upload.details.tagsHint')}
        value={values.tags}
        onChangeText={(text) => set('tags', text)}
        autoCapitalize="none"
        error={errorOf('tags')}
      />

      <View
        style={styles.group}
        accessibilityRole="radiogroup"
        accessibilityLabel={t('upload.details.visibility')}
      >
        <Text style={styles.label}>{t('upload.details.visibility')}</Text>
        {ARTWORK_VISIBILITIES.map((visibility) => (
          <VisibilityOption
            key={visibility}
            value={visibility}
            selected={values.visibility === visibility}
            onPress={() => set('visibility', visibility)}
          />
        ))}
      </View>
      {values.visibility === 'public' ? (
        <Checkbox
          checked={values.publicConsent}
          onChange={(checked) => set('publicConsent', checked)}
          accessibilityLabel={t('upload.details.publicConsent')}
          error={errorOf('publicConsent')}
        >
          {t('upload.details.publicConsent')}
        </Checkbox>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  preview: { backgroundColor: colors.gesso, padding: spacing[3] },
  group: { gap: spacing[1] },
  label: { ...type('label'), color: colors.payne },
  hint: { ...type('small'), color: colors.grafit },
  error: { ...type('small'), color: colors.alizarin },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[1] },
  pair: { flexDirection: 'row', gap: spacing[2] },
  half: { flex: 1 },
  visibility: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    minHeight: 56,
    padding: spacing[2],
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: lines.cetvel,
  },
  visibilitySelected: { borderColor: colors.payne },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.grafit },
  radioSelected: { borderColor: colors.payne, borderWidth: 6 },
  visibilityText: { flex: 1, gap: spacing[0] },
});
