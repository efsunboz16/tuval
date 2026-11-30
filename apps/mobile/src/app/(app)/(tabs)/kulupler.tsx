import Feather from '@expo/vector-icons/Feather';
import type { ClubSummary } from '@tuval/shared';
import { Image } from 'expo-image';
import { Link, useRouter } from 'expo-router';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LiveEventRow } from '@/components/clubs/club-sections';
import { EmptyState, LoadError, OfflineNote, Skeleton } from '@/components/states';
import { t } from '@/i18n';
import { useClubs, useLiveEvents } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { makeStyles, radius, spacing, type, useColors } from '@/theme';

/**
 * Kulüpler: your clubs first (from /me), the upcoming live events open to everyone and
 * joining one by its code (ROADMAP 11.1), then the directory.
 */
export default function ClubsScreen() {
  const styles = useStyles();
  const c = useColors();

  const { me, refreshMe } = useSession();
  const clubs = useClubs();
  const events = useLiveEvents();
  const upcoming = events.data?.items.slice(0, 3) ?? [];
  const items = clubs.data?.pages.flatMap((page) => page.items) ?? [];
  const mine = me?.clubs ?? [];

  return (
    <SafeAreaView style={styles.page} edges={['top']}>
      <FlatList
        contentContainerStyle={styles.content}
        data={items}
        keyExtractor={(club) => club.slug}
        renderItem={({ item }) => <ClubRow club={item} />}
        onEndReached={() => {
          if (clubs.hasNextPage && !clubs.isFetchingNextPage) void clubs.fetchNextPage();
        }}
        onEndReachedThreshold={0.5}
        refreshControl={
          <RefreshControl
            refreshing={clubs.isRefetching && !clubs.isFetchingNextPage}
            onRefresh={() => {
              void refreshMe();
              void clubs.refetch();
              void events.refetch();
            }}
          />
        }
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.title} accessibilityRole="header">
              {t('clubs.title')}
            </Text>
            <Text style={styles.heading} accessibilityRole="header">
              {t('clubs.mine')}
            </Text>
            {mine.length > 0 ? (
              mine.map((club) => (
                <Link
                  key={club.slug}
                  href={{ pathname: '/kulupler/[slug]', params: { slug: club.slug } }}
                  asChild
                >
                  <Pressable accessibilityRole="link" style={styles.row}>
                    <Text style={styles.name}>{club.name}</Text>
                    <Text style={styles.meta}>{t(`clubs.roles.${club.role}`)}</Text>
                  </Pressable>
                </Link>
              ))
            ) : (
              <Text style={styles.body}>{t('clubs.noneMine')}</Text>
            )}
            <Link href="/kod-okut" asChild>
              <Pressable
                accessibilityRole="button"
                accessibilityHint={t('clubs.scan.buttonHint')}
                style={({ pressed }) => [styles.scan, pressed && styles.pressed]}
              >
                <Feather name="camera" size={18} color={c.text} />
                <Text style={styles.scanText}>{t('clubs.scan.button')}</Text>
              </Pressable>
            </Link>
            <Text style={[styles.heading, styles.directory]} accessibilityRole="header">
              {t('liveEvents.upcoming')}
            </Text>
            {upcoming.map((event) => (
              <LiveEventRow key={event.id} event={event} />
            ))}
            <Link href="/etkinlikler/kod" asChild>
              <Pressable
                accessibilityRole="button"
                style={({ pressed }) => [styles.scan, pressed && styles.pressed]}
              >
                <Feather name="hash" size={18} color={c.text} />
                <Text style={styles.scanText}>{t('liveEvents.codeButton')}</Text>
              </Pressable>
            </Link>
            <Text style={[styles.heading, styles.directory]} accessibilityRole="header">
              {t('clubs.directory')}
            </Text>
            {clubs.data && clubs.isError ? <OfflineNote /> : null}
          </View>
        }
        ListEmptyComponent={
          clubs.data ? (
            <EmptyState>{t('clubs.empty')}</EmptyState>
          ) : clubs.isError ? (
            <LoadError onRetry={() => void clubs.refetch()} />
          ) : (
            <Skeleton shape="list" rows={2} />
          )
        }
      />
    </SafeAreaView>
  );
}

function ClubRow({ club }: { club: ClubSummary }) {
  const styles = useStyles();

  const router = useRouter();
  const place = [club.schoolName, club.city].filter(Boolean).join(', ');
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push({ pathname: '/kulupler/[slug]', params: { slug: club.slug } })}
      style={[styles.row, styles.clubRow]}
    >
      {club.logoUrl ? (
        <Image
          source={{ uri: club.logoUrl }}
          contentFit="cover"
          cachePolicy="disk"
          accessibilityIgnoresInvertColors
          style={styles.logo}
        />
      ) : (
        <View style={[styles.logo, styles.logoBlank]} />
      )}
      <View style={styles.rowText}>
        <Text style={styles.name}>
          {club.name}
          {club.verified ? <Text style={styles.meta}> · {t('clubs.verified')}</Text> : null}
        </Text>
        <Text style={styles.meta}>
          {place} · {t(`clubs.schoolType.${club.schoolType}`)} ·{' '}
          {t('clubs.members', { count: club.memberCount })}
        </Text>
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  scan: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing[1],
    minHeight: 44,
    paddingHorizontal: spacing[3],
    marginTop: spacing[2],
    borderWidth: 1,
    borderColor: c.text,
    borderRadius: radius.control,
  },
  scanText: { ...type('label'), color: c.text },
  pressed: { opacity: 0.7 },
  page: { flex: 1, backgroundColor: c.paper },
  content: { padding: spacing[3] },
  header: { gap: spacing[1] },
  title: { ...type('h2'), color: c.text, marginBottom: spacing[2] },
  heading: {
    ...type('h3'),
    color: c.text,
    paddingBottom: spacing[1],
    borderBottomWidth: 1,
    borderColor: c.cetvel,
  },
  directory: { marginTop: spacing[4] },
  row: {
    minHeight: 56,
    justifyContent: 'center',
    paddingVertical: spacing[1],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: c.input,
  },
  clubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    justifyContent: 'flex-start',
  },
  rowText: { flex: 1, gap: 2 },
  logo: { width: 44, height: 44, borderRadius: 22 },
  logoBlank: { backgroundColor: c.wall },
  name: { ...type('title'), fontSize: 18, color: c.text },
  meta: { ...type('small'), color: c.muted },
  body: { ...type('body'), color: c.text },
}));
