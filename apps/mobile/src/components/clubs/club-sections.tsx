import type { ClubDetail, CompetitionSummary, LiveEventSummary } from '@tuval/shared';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';

import { SalonColumns } from '@/components/art/hangings';
import { Button } from '@/components/button';
import { PostRow } from '@/components/post/post-row';
import { EmptyState, LoadError, Skeleton } from '@/components/states';
import { t } from '@/i18n';
import { formatDateTime, formatDay } from '@/lib/dates';
import { artworkHref } from '@/lib/navigation';
import {
  useClubArtworks,
  useClubCompetitions,
  useClubLiveEvents,
  useClubMembers,
  useClubPosts,
} from '@/lib/queries';
import { makeStyles, spacing, type, useColors } from '@/theme';

// The club page's four tabs (ROADMAP 8.7), each read a page at a time with "Daha fazla".

const GUTTER = spacing[3];

interface Paged {
  isError: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => Promise<unknown>;
  refetch: () => Promise<unknown>;
}

/** Loading, failure, the list, and "Daha fazla" while there is more. */
function PagedList({
  query,
  loaded,
  empty,
  children,
}: {
  query: Paged;
  loaded: boolean;
  empty: string | null;
  children: React.ReactNode;
}) {
  const styles = useStyles();

  if (!loaded) {
    return query.isError ? (
      <LoadError onRetry={() => void query.refetch()} />
    ) : (
      <Skeleton rows={2} />
    );
  }
  return (
    <View style={styles.list}>
      {empty ? <EmptyState>{empty}</EmptyState> : children}
      {query.hasNextPage ? (
        <Button
          variant="outline"
          disabled={query.isFetchingNextPage}
          onPress={() => void query.fetchNextPage()}
        >
          {t('clubs.page.more')}
        </Button>
      ) : null}
    </View>
  );
}

export function ClubPosts({ slug }: { slug: string }) {
  const posts = useClubPosts(slug);
  const items = posts.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <PagedList
      query={posts}
      loaded={Boolean(posts.data)}
      empty={items.length === 0 ? t('clubs.page.postsEmpty') : null}
    >
      {items.map((post) => (
        <PostRow key={post.id} post={post} />
      ))}
    </PagedList>
  );
}

export function ClubGallery({ club }: { club: ClubDetail }) {
  const styles = useStyles();
  const c = useColors();

  const { width } = useWindowDimensions();
  const gallery = useClubArtworks(club.slug);
  const artworks =
    gallery.data?.pages.flatMap((page) => page.items.map((item) => item.artwork)) ?? [];
  const member = club.viewer.role !== null && club.status !== 'suspended';
  return (
    <View style={styles.list}>
      {member ? (
        <View style={styles.list}>
          <Text style={styles.body}>{t('clubs.gallery.intro')}</Text>
          <Button
            variant="outline"
            onPress={() =>
              router.push({ pathname: '/kulupler/galeri/[slug]', params: { slug: club.slug } })
            }
          >
            {t('clubs.gallery.add')}
          </Button>
        </View>
      ) : null}
      <PagedList
        query={gallery}
        loaded={Boolean(gallery.data)}
        empty={
          artworks.length === 0
            ? t(member ? 'clubs.gallery.emptyMember' : 'clubs.gallery.empty')
            : null
        }
      >
        <SalonColumns
          artworks={artworks}
          width={width - GUTTER * 2}
          theme={c.wallTheme}
          label="minimal"
          onOpen={(artwork) => router.push(artworkHref(artwork))}
        />
      </PagedList>
    </View>
  );
}

/** A competition in a list: cover, phase, title, deadline. */
export function CompetitionRow({ competition }: { competition: CompetitionSummary }) {
  const styles = useStyles();

  return (
    <Pressable
      accessibilityRole="link"
      onPress={() =>
        router.push({ pathname: '/yarismalar/[slug]', params: { slug: competition.slug } })
      }
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.rowText}>
        <Text style={styles.kind}>{t(`competitions.phase.${competition.phase}`)}</Text>
        <Text style={styles.title}>{competition.title}</Text>
        {competition.submissionDeadline ? (
          <Text style={styles.meta}>
            {t('competitions.page.deadline')}: {formatDay(competition.submissionDeadline)}
          </Text>
        ) : null}
      </View>
      {competition.coverUrl ? (
        <Image
          source={{ uri: competition.coverUrl }}
          contentFit="cover"
          cachePolicy="disk"
          accessibilityIgnoresInvertColors
          style={styles.thumb}
        />
      ) : null}
    </Pressable>
  );
}

export function ClubCompetitions({ slug }: { slug: string }) {
  const competitions = useClubCompetitions(slug);
  const items = competitions.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <PagedList
      query={competitions}
      loaded={Boolean(competitions.data)}
      empty={items.length === 0 ? t('clubs.page.competitionsEmpty') : null}
    >
      {items.map((competition) => (
        <CompetitionRow key={competition.id} competition={competition} />
      ))}
    </PagedList>
  );
}

/** A live event in a list: type and state, title, time and places (ROADMAP 11.1). */
export function LiveEventRow({ event }: { event: LiveEventSummary }) {
  const styles = useStyles();

  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push({ pathname: '/etkinlikler/[slug]', params: { slug: event.slug } })}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.rowText}>
        <Text style={styles.kind}>
          {t(`liveEvents.type.${event.type}`)} · {t(`liveEvents.status.${event.status}`)}
        </Text>
        <Text style={styles.title}>{event.title}</Text>
        <Text style={styles.meta}>
          {[
            event.scheduledAt ? formatDateTime(event.scheduledAt) : null,
            t('liveEvents.page.placesValue', {
              count: event.participantCount,
              capacity: event.capacity,
            }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      </View>
      {event.coverUrl ? (
        <Image
          source={{ uri: event.coverUrl }}
          contentFit="cover"
          cachePolicy="disk"
          accessibilityIgnoresInvertColors
          style={styles.thumb}
        />
      ) : null}
    </Pressable>
  );
}

export function ClubLiveEvents({ slug }: { slug: string }) {
  const events = useClubLiveEvents(slug);
  const items = events.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <PagedList
      query={events}
      loaded={Boolean(events.data)}
      empty={items.length === 0 ? t('clubs.page.liveEventsEmpty') : null}
    >
      {items.map((event) => (
        <LiveEventRow key={event.id} event={event} />
      ))}
    </PagedList>
  );
}

export function ClubMembers({ club }: { club: ClubDetail }) {
  const styles = useStyles();

  const member = club.viewer.role !== null;
  const members = useClubMembers(club.slug, member);
  if (!member) return <EmptyState>{t('clubs.page.membersHidden')}</EmptyState>;
  const items = members.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <PagedList query={members} loaded={Boolean(members.data)} empty={null}>
      {items.map((person) => (
        <Pressable
          key={person.userId}
          accessibilityRole="link"
          onPress={() =>
            router.push({ pathname: '/u/[username]', params: { username: person.username } })
          }
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        >
          {person.avatarUrl ? (
            <Image
              source={{ uri: person.avatarUrl }}
              contentFit="cover"
              cachePolicy="disk"
              accessibilityIgnoresInvertColors
              style={styles.avatar}
            />
          ) : (
            <View style={[styles.avatar, styles.avatarBlank]} />
          )}
          <View style={styles.rowText}>
            <Text style={styles.title}>
              {person.firstName} {person.lastName}
            </Text>
            <Text style={styles.meta}>
              {[t(`clubs.roles.${person.role}`), person.title].filter(Boolean).join(' · ')}
            </Text>
          </View>
        </Pressable>
      ))}
    </PagedList>
  );
}

const useStyles = makeStyles((c) => ({
  list: { gap: spacing[2] },
  body: { ...type('body'), color: c.text },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    minHeight: 56,
    paddingVertical: spacing[2],
    borderTopWidth: 1,
    borderColor: c.cetvel,
  },
  pressed: { opacity: 0.7 },
  rowText: { flex: 1, gap: 2 },
  kind: { ...type('meta'), color: c.muted },
  title: { ...type('title'), fontSize: 18, color: c.text },
  meta: { ...type('small'), color: c.muted },
  thumb: { width: 72, height: 72 },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  avatarBlank: { backgroundColor: c.wall },
}));
