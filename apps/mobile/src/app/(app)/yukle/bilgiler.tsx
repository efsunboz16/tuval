import { Image } from 'expo-image';
import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { LabelFields } from '@/components/artwork/label-fields';
import { Button } from '@/components/button';
import { FormMessage } from '@/components/form';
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
import { makeStyles, spacing } from '@/theme';

/** The wall label: the same fields and rules as the web's edit form (shared schema). */
export default function DetailsScreen() {
  const styles = useStyles();

  const { user } = useSession();
  const { rendered } = useUploadFlow();
  const [values, setValues] = useState<DraftValues>(EMPTY_DRAFT);
  const [errors, setErrors] = useState<ReadonlySet<DraftField>>(new Set());
  const [saveFailed, setSaveFailed] = useState(false);

  if (!rendered || !user) return <Redirect href="/yukle" />;

  const set = <K extends keyof DraftValues>(key: K, value: DraftValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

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

      <LabelFields values={values} set={set} errors={errors} />
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  preview: { backgroundColor: c.wall, padding: spacing[3] },
}));
