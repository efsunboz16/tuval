import { ARTWORK_VISIBILITIES, MEDIUMS, SURFACES, type ArtworkVisibility } from '@tuval/shared';
import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Chip } from '@/components/chip';
import { Checkbox, TextField } from '@/components/form';
import type { DraftField, DraftValues } from '@/features/upload/draft-form';
import { t } from '@/i18n';
import { makeStyles, radius, spacing, type } from '@/theme';

function Group({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  const styles = useStyles();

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
  const styles = useStyles();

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

interface LabelFieldsProps {
  values: DraftValues;
  set: <K extends keyof DraftValues>(key: K, value: DraftValues[K]) => void;
  errors: ReadonlySet<DraftField>;
}

/**
 * The wall label's fields and who may see the work: the upload flow's details step and
 * the edit screen (ROADMAP 8.4, 8.6) share them, with the web's edit form's rules.
 */
export function LabelFields({ values, set, errors }: LabelFieldsProps) {
  const styles = useStyles();

  const errorOf = (field: DraftField) =>
    errors.has(field) ? t(`upload.details.errors.${field}`) : undefined;

  return (
    <>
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
    </>
  );
}

const useStyles = makeStyles((c) => ({
  group: { gap: spacing[1] },
  label: { ...type('label'), color: c.text },
  hint: { ...type('small'), color: c.muted },
  error: { ...type('small'), color: c.danger },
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
    borderColor: c.cetvel,
  },
  visibilitySelected: { borderColor: c.text },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: c.muted },
  radioSelected: { borderColor: c.text, borderWidth: 6 },
  visibilityText: { flex: 1, gap: spacing[0] },
}));
