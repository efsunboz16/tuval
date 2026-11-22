import type { ArtworkSummary } from '@tuval/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';

import { ArtworkPicker } from '@/components/clubs/artwork-picker';
import { FormMessage } from '@/components/form';
import { Screen } from '@/components/screen';
import { EmptyState, LoadError, Skeleton } from '@/components/states';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { refreshClub, useClubArtworkCandidates } from '@/lib/queries';
import { makeStyles, type } from '@/theme';

/**
 * Galeriye eser ekle (ROADMAP 8.7): a member's own ready, visible works; a press puts one
 * in the club's gallery or takes it out, as the web's picker.
 */
export default function ClubGalleryPickerScreen() {
  const styles = useStyles();

  const { slug } = useLocalSearchParams<{ slug: string }>();
  const candidates = useClubArtworkCandidates(slug);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function toggle(artwork: ArtworkSummary, added: boolean) {
    setBusy(artwork.id);
    setError(null);
    try {
      const res = added
        ? await api.clubs[':slug'].artworks[':artworkId'].$delete({
            param: { slug, artworkId: artwork.id },
          })
        : await api.clubs[':slug'].artworks.$post({
            param: { slug },
            json: { artworkId: artwork.id },
          });
      const status: number = res.status;
      if (status !== 204) {
        setError(
          t(status === 429 ? 'clubs.gallery.errors.tooMany' : 'clubs.gallery.errors.generic'),
        );
      }
    } catch {
      setError(t('clubs.gallery.errors.generic'));
    } finally {
      await Promise.all([candidates.refetch(), refreshClub(slug)]);
      setBusy(null);
    }
  }

  const items = candidates.data?.items ?? [];

  return (
    <Screen underHeader>
      <Stack.Screen options={{ title: t('clubs.gallery.pickerTitle') }} />
      <Text style={styles.hint}>{t('clubs.gallery.pickerHint')}</Text>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      {candidates.data ? (
        items.length === 0 ? (
          <EmptyState
            action={{ label: t('manage.artworks.add'), onPress: () => router.push('/yukle') }}
          >
            {t('clubs.gallery.noCandidates')}
          </EmptyState>
        ) : (
          <ArtworkPicker
            items={items.map(({ artwork, added }) => ({
              artwork,
              chosen: added,
              disabled: busy !== null,
              note: t(added ? 'clubs.gallery.inGallery' : 'clubs.gallery.notInGallery'),
              label: t(added ? 'clubs.gallery.takeOutName' : 'clubs.gallery.putInName', {
                title: artwork.title,
              }),
            }))}
            onPress={(artwork) =>
              void toggle(
                artwork,
                items.find((item) => item.artwork.id === artwork.id)?.added ?? false,
              )
            }
          />
        )
      ) : candidates.isError ? (
        <LoadError onRetry={() => void candidates.refetch()} />
      ) : (
        <Skeleton shape="grid" />
      )}
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  hint: { ...type('body'), color: c.text },
}));
