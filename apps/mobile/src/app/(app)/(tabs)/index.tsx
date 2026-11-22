import type { Home, NewArtist } from '@tuval/shared';
import { Link, useRouter } from 'expo-router';
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ArtworkImage } from '@/components/art/artwork-image';
import { SalonColumns } from '@/components/art/hangings';
import { Button } from '@/components/button';
import { PostRow } from '@/components/post/post-row';
import { EmptyState, LoadError, OfflineNote, Skeleton } from '@/components/states';
import { t } from '@/i18n';
import { altText, artistName } from '@/lib/artwork-text';
import { artworkHref, portfolioHref } from '@/lib/navigation';
import { useHome } from '@/lib/queries';
import { makeStyles, spacing, type, walls } from '@/theme';

const GUTTER = spacing[3];

/** Akış: today's wall, then the magazine, club posts and new artists (DESIGN.md §5.3). */
export default function FeedScreen() {
  const styles = useStyles();

  const home = useHome();
  return (
    <SafeAreaView style={styles.page} edges={['top']}>
      <ScrollView
        refreshControl={
          <RefreshControl refreshing={home.isRefetching} onRefresh={() => void home.refetch()} />
        }
      >
        {home.data ? (
          <>
            {home.isError ? (
              <View style={styles.section}>
                <OfflineNote />
              </View>
            ) : null}
            <Feed home={home.data} />
          </>
        ) : home.isError ? (
          <View style={styles.section}>
            <LoadError onRetry={() => void home.refetch()} />
          </View>
        ) : (
          <View style={styles.section}>
            <Skeleton />
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Feed({ home }: { home: Home }) {
  const styles = useStyles();

  const router = useRouter();
  const { width } = useWindowDimensions();
  const inner = width - GUTTER * 2;
  const wall = walls.prusya;

  return (
    <>
      <View style={[styles.wall, { backgroundColor: wall.background }]}>
        {home.wall.artworks.length > 0 ? (
          <SalonColumns
            artworks={home.wall.artworks}
            width={inner}
            theme={wall}
            label="minimal"
            onOpen={(artwork) => router.push(artworkHref(artwork))}
          />
        ) : (
          <Text style={[styles.caption, { color: wall.text }]}>{t('feed.wallEmpty')}</Text>
        )}
        <View style={styles.wallFoot}>
          <Text style={[styles.caption, { color: wall.text }]}>
            {t('feed.wallCaption', {
              artists: home.wall.artistCount,
              works: home.wall.artworkCount,
            })}
          </Text>
          <Link href="/kesfet" asChild>
            <Button variant="outline">{t('feed.explore')}</Button>
          </Link>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.heading} accessibilityRole="header">
          {t('feed.magazine')}
        </Text>
        {home.headline ? <PostRow post={home.headline} lead /> : null}
        {home.magazine.map((post) => (
          <PostRow key={post.id} post={post} />
        ))}
        {home.headline || home.magazine.length > 0 ? (
          <Link href="/magazin" asChild>
            <Button variant="link">{t('feed.allPosts')}</Button>
          </Link>
        ) : (
          <EmptyState>{t('magazine.empty')}</EmptyState>
        )}
      </View>

      {home.clubPosts.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.heading} accessibilityRole="header">
            {t('feed.clubPosts')}
          </Text>
          {home.clubPosts.map((post) => (
            <PostRow key={post.id} post={post} />
          ))}
        </View>
      ) : null}

      {home.newArtists.length > 0 ? (
        <View style={[styles.section, styles.lastSection]}>
          <Text style={styles.heading} accessibilityRole="header">
            {t('feed.newArtists')}
          </Text>
          <FlatList
            horizontal
            data={home.newArtists}
            keyExtractor={(artist) => artist.username}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: spacing[3] }}
            renderItem={({ item }) => <ArtistCard artist={item} />}
          />
        </View>
      ) : null}
    </>
  );
}

const CARD_HEIGHT = 180;

/** One new artist: their first work at a fixed height, never cropped, and the name. */
function ArtistCard({ artist }: { artist: NewArtist }) {
  const styles = useStyles();

  const router = useRouter();
  const [artwork] = artist.artworks;
  if (!artwork) return null;
  const width = Math.min(260, CARD_HEIGHT * artwork.image.aspectRatio);
  return (
    <View style={[styles.card, { width }]}>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={altText(artwork)}
        onPress={() => router.push(artworkHref(artwork))}
      >
        <ArtworkImage
          image={artwork.image}
          alt={altText(artwork)}
          width={width}
          height={CARD_HEIGHT}
        />
      </Pressable>
      <Text style={styles.cardTitle} numberOfLines={1}>
        {artwork.title}
      </Text>
      <Link href={portfolioHref(artist.username)} asChild>
        <Pressable accessibilityRole="link" hitSlop={8}>
          <Text style={styles.cardArtist}>{artistName(artwork)}</Text>
        </Pressable>
      </Link>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  page: { flex: 1, backgroundColor: c.paper },
  wall: { paddingHorizontal: GUTTER, paddingVertical: spacing[4], gap: spacing[4] },
  wallFoot: { gap: spacing[2] },
  caption: { ...type('label') },
  section: {
    paddingHorizontal: GUTTER,
    paddingTop: spacing[4],
    gap: spacing[1],
  },
  lastSection: { paddingBottom: spacing[5] },
  heading: {
    ...type('h3'),
    color: c.text,
    paddingBottom: spacing[1],
    borderBottomWidth: 1,
    borderColor: c.cetvel,
  },
  card: { gap: 2 },
  cardTitle: { ...type('artwork-title'), fontSize: 16, lineHeight: 21, color: c.text },
  cardArtist: { ...type('label-info'), color: c.muted },
}));
