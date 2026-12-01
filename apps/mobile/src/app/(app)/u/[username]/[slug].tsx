import type { ArtworkDetail } from '@tuval/shared';
import { Link, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { ArtworkImage } from '@/components/art/artwork-image';
import { Lightbox } from '@/components/art/lightbox';
import { WallLabel } from '@/components/art/wall-label';
import { Button } from '@/components/button';
import { EmptyState, LoadError, OfflineNote, Skeleton } from '@/components/states';
import { t } from '@/i18n';
import { altText, artistName } from '@/lib/artwork-text';
import { portfolioHref } from '@/lib/navigation';
import { useArtwork } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { makeStyles, spacing, type, useColors } from '@/theme';

const GUTTER = spacing[3];

/** Eser detay: the work uncropped on its wall tint, the full label, and pinch zoom. */
export default function ArtworkScreen() {
  const styles = useStyles();

  const { username, slug } = useLocalSearchParams<{ username: string; slug: string }>();
  const artwork = useArtwork(username, slug);

  return (
    <ScrollView
      style={styles.page}
      refreshControl={
        <RefreshControl
          refreshing={artwork.isRefetching}
          onRefresh={() => void artwork.refetch()}
        />
      }
    >
      {artwork.data ? (
        <>
          {artwork.isError ? (
            <View style={styles.pad}>
              <OfflineNote />
            </View>
          ) : null}
          <Detail artwork={artwork.data} />
        </>
      ) : artwork.data === null ? (
        <View style={styles.pad}>
          <EmptyState>{t('common.notFound')}</EmptyState>
        </View>
      ) : artwork.isError ? (
        <View style={styles.pad}>
          <LoadError onRetry={() => void artwork.refetch()} />
        </View>
      ) : (
        <View style={styles.pad}>
          <Skeleton rows={2} />
        </View>
      )}
    </ScrollView>
  );
}

function Detail({ artwork }: { artwork: ArtworkDetail }) {
  const styles = useStyles();
  const c = useColors();

  const { width, height } = useWindowDimensions();
  const [zoomed, setZoomed] = useState(false);
  const { me } = useSession();
  const own = me?.profile.username === artwork.artist.username;
  const alt = altText(artwork);
  const tint = artwork.wallTint ?? c.wallTheme.background;
  const inner = width - GUTTER * 2;

  return (
    <>
      <Stack.Screen options={{ title: artwork.title }} />
      <View style={[styles.wall, { backgroundColor: tint }]}>
        <Pressable
          accessibilityRole="imagebutton"
          accessibilityLabel={t('artwork.zoom', { title: artwork.title })}
          accessibilityHint={t('artwork.zoomHint')}
          onPress={() => setZoomed(true)}
        >
          <ArtworkImage
            image={artwork.image}
            alt={alt}
            width={inner}
            height={Math.min(inner / artwork.image.aspectRatio, height * 0.65)}
          />
        </Pressable>
      </View>
      <Lightbox image={artwork.image} alt={alt} visible={zoomed} onClose={() => setZoomed(false)} />

      <View style={styles.pad}>
        {artwork.featured ? <Text style={styles.badge}>{t('artwork.featured')}</Text> : null}
        <WallLabel artwork={artwork} theme={c.wallTheme} />
        {own ? (
          <Link href={{ pathname: '/duzenle/eser/[id]', params: { id: artwork.id } }} asChild>
            <Button variant="outline">{t('manage.editArtwork')}</Button>
          </Link>
        ) : null}
        <Link href={portfolioHref(artwork.artist.username)} asChild>
          <Button variant="link">
            {t('artwork.artistPortfolio', { name: artistName(artwork) })}
          </Button>
        </Link>

        {artwork.liveEvent ? (
          <Section title={t('artwork.liveEvent')}>
            <Link
              href={{ pathname: '/etkinlikler/[slug]', params: { slug: artwork.liveEvent.slug } }}
              asChild
            >
              <Pressable accessibilityRole="link">
                <Text style={[styles.body, { textDecorationLine: 'underline' }]}>
                  {artwork.liveEvent.rank
                    ? t('artwork.liveEventPlace', {
                        title: artwork.liveEvent.title,
                        rank: artwork.liveEvent.rank,
                      })
                    : artwork.liveEvent.title}
                </Text>
              </Pressable>
            </Link>
          </Section>
        ) : null}

        {artwork.awards.length > 0 ? (
          <Section title={t('artwork.awards')}>
            {artwork.awards.map((award) => (
              <Text key={`${award.competitionSlug}-${award.rank}`} style={styles.body}>
                {award.award} · {award.competitionTitle}
              </Text>
            ))}
          </Section>
        ) : null}

        {artwork.description ? (
          <Section title={t('artwork.description')}>
            <Text style={styles.prose}>{artwork.description}</Text>
          </Section>
        ) : null}

        {artwork.tags.length > 0 ? (
          <Section title={t('artwork.tags')}>
            <View style={styles.tags}>
              {artwork.tags.map((tag) => (
                <Link key={tag} href={{ pathname: '/kesfet', params: { etiket: tag } }} asChild>
                  <Pressable accessibilityRole="link" style={styles.tag}>
                    <Text style={styles.tagText}>#{tag}</Text>
                  </Pressable>
                </Link>
              ))}
            </View>
          </Section>
        ) : null}
      </View>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const styles = useStyles();

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  page: { flex: 1, backgroundColor: c.paper },
  wall: { alignItems: 'center', padding: GUTTER, paddingVertical: spacing[5] },
  pad: { padding: GUTTER, gap: spacing[2] },
  badge: {
    ...type('small'),
    alignSelf: 'flex-start',
    paddingHorizontal: spacing[1],
    paddingVertical: 2,
    borderRadius: 999,
    color: c.onAccent,
    backgroundColor: c.accent,
  },
  section: {
    gap: spacing[1],
    paddingTop: spacing[2],
    borderTopWidth: 1,
    borderColor: c.cetvel,
  },
  sectionTitle: { ...type('label'), color: c.muted },
  body: { ...type('body'), color: c.text },
  prose: { ...type('prose'), fontSize: 18, lineHeight: 29, color: c.text },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[1] },
  tag: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing[2],
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.input,
  },
  tagText: { ...type('label'), color: c.text },
}));
