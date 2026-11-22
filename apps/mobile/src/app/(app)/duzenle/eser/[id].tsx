import type { OwnArtwork } from '@tuval/shared';
import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { LabelFields } from '@/components/artwork/label-fields';
import { Button } from '@/components/button';
import { FormMessage } from '@/components/form';
import { Screen } from '@/components/screen';
import { EmptyState, LoadError, Skeleton } from '@/components/states';
import {
  checkDraft,
  draftValuesOf,
  type DraftField,
  type DraftValues,
} from '@/features/upload/draft-form';
import { t, type MessageKey } from '@/i18n';
import { api, errorCodeOf } from '@/lib/api';
import { refreshOwnWork, useOwnArtwork } from '@/lib/queries';
import { makeStyles, spacing } from '@/theme';

type Notice = { tone: 'success' | 'error'; text: string } | null;

function failureOf(status: number, code: string | null, deleting: boolean): MessageKey {
  if (code === 'ARTWORK_IN_COMPETITION') return 'manage.artwork.errors.inCompetition';
  if (code === 'PUBLIC_CONSENT_REQUIRED') return 'manage.artwork.errors.publicConsent';
  if (status === 404) return 'manage.artwork.errors.notFound';
  if (status === 429) return 'manage.artwork.errors.tooMany';
  return deleting ? 'manage.artwork.errors.deleteFailed' : 'manage.artwork.errors.generic';
}

function Preview({ artwork }: { artwork: OwnArtwork }) {
  const styles = useStyles();

  const variant =
    artwork.image?.variants.find((v) => v.format === 'webp' && v.width >= 640) ??
    artwork.image?.variants.find((v) => v.format === 'webp');
  if (!artwork.image || !variant) return null;
  return (
    <View style={styles.preview}>
      <Image
        source={{ uri: variant.url }}
        placeholder={artwork.image.thumbhash ? { thumbhash: artwork.image.thumbhash } : undefined}
        style={{ width: '100%', aspectRatio: artwork.image.aspectRatio }}
        contentFit="contain"
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}

function EditForm({ artwork }: { artwork: OwnArtwork }) {
  const [values, setValues] = useState<DraftValues>(() => draftValuesOf(artwork));
  const [errors, setErrors] = useState<ReadonlySet<DraftField>>(new Set());
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);

  const set = <K extends keyof DraftValues>(key: K, value: DraftValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

  async function save() {
    setNotice(null);
    const result = checkDraft(values);
    if (!result.ok) {
      setErrors(new Set(result.fields));
      return;
    }
    setErrors(new Set());
    setBusy('save');
    try {
      const res = await api.artworks[':id'].$patch({
        param: { id: artwork.id },
        json: result.draft,
      });
      const status: number = res.status;
      if (status === 200) {
        void refreshOwnWork();
        // Back to where the edit was opened from (Eserlerim, or the work's page).
        if (router.canGoBack()) router.back();
        else router.replace('/duzenle/eserler');
        return;
      }
      setNotice({ tone: 'error', text: t(failureOf(status, await errorCodeOf(res), false)) });
    } catch {
      setNotice({ tone: 'error', text: t('manage.artwork.errors.generic') });
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setNotice(null);
    setBusy('delete');
    try {
      const res = await api.artworks[':id'].$delete({ param: { id: artwork.id } });
      const status: number = res.status;
      if (status === 204 || status === 200) {
        void refreshOwnWork();
        router.back();
        return;
      }
      setNotice({ tone: 'error', text: t(failureOf(status, await errorCodeOf(res), true)) });
    } catch {
      setNotice({ tone: 'error', text: t('manage.artwork.errors.deleteFailed') });
    } finally {
      setBusy(null);
    }
  }

  function confirmRemove() {
    Alert.alert(
      t('manage.artwork.deleteTitle', { title: artwork.title }),
      t('manage.artwork.deleteBody'),
      [
        { text: t('manage.artwork.deleteCancel'), style: 'cancel' },
        {
          text: t('manage.artwork.deleteConfirm'),
          style: 'destructive',
          onPress: () => void remove(),
        },
      ],
    );
  }

  return (
    <Screen
      underHeader
      footer={
        <>
          <Button disabled={busy !== null} onPress={() => void save()}>
            {busy === 'save' ? t('manage.artwork.saving') : t('manage.artwork.save')}
          </Button>
          <Button variant="link" disabled={busy !== null} onPress={confirmRemove}>
            {t('manage.artwork.delete')}
          </Button>
        </>
      }
    >
      <Preview artwork={artwork} />
      {notice ? <FormMessage tone={notice.tone}>{notice.text}</FormMessage> : null}
      {errors.size > 0 ? (
        <FormMessage tone="error">{t(`upload.details.errors.${[...errors][0]!}`)}</FormMessage>
      ) : null}
      <LabelFields values={values} set={set} errors={errors} />
    </Screen>
  );
}

/** Eseri düzenle (ROADMAP 8.6): the wall label, who may see it, and deleting it. */
export default function EditArtworkScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const artwork = useOwnArtwork(id);

  return (
    <>
      <Stack.Screen options={{ title: t('manage.artwork.title') }} />
      {artwork.data ? (
        <EditForm key={artwork.data.id} artwork={artwork.data} />
      ) : (
        <Screen underHeader>
          {artwork.data === null ? (
            <EmptyState>{t('manage.artwork.errors.notFound')}</EmptyState>
          ) : artwork.isError ? (
            <LoadError onRetry={() => void artwork.refetch()} />
          ) : (
            <Skeleton rows={2} />
          )}
        </Screen>
      )}
    </>
  );
}

const useStyles = makeStyles((c) => ({
  preview: { backgroundColor: c.wall, padding: spacing[3] },
}));
