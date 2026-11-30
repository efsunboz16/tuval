import type { ClubDetail } from '@tuval/shared';
import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { ClubJoin } from '@/components/clubs/club-join';
import {
  ClubCompetitions,
  ClubGallery,
  ClubLiveEvents,
  ClubMembers,
  ClubPosts,
} from '@/components/clubs/club-sections';
import { EmptyState, LoadError, OfflineNote, Skeleton } from '@/components/states';
import { t } from '@/i18n';
import { formatDay } from '@/lib/dates';
import { refreshClub, useClub } from '@/lib/queries';
import { makeStyles, spacing, type } from '@/theme';

const TABS = ['paylasimlar', 'galeri', 'yarismalar', 'etkinlikler', 'uyeler'] as const;
type Tab = (typeof TABS)[number];

/** Cover 3:1, as the web's club header (DESIGN.md §5.3). */
const COVER_RATIO = 3;

function Header({ club }: { club: ClubDetail }) {
  const styles = useStyles();

  const place = [club.schoolName, club.city].filter(Boolean).join(' · ');
  const badges = [
    club.status === 'pending' ? t('clubs.page.status.pending') : null,
    club.status === 'suspended' ? t('clubs.page.status.suspended') : null,
    club.visibility === 'private' ? t('clubs.page.status.private') : null,
  ].filter((badge) => badge !== null);

  return (
    <View style={styles.header}>
      {club.coverUrl ? (
        <Image
          source={{ uri: club.coverUrl }}
          contentFit="cover"
          cachePolicy="disk"
          accessibilityIgnoresInvertColors
          style={styles.cover}
        />
      ) : null}
      <View style={styles.identity}>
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
        <View style={styles.identityText}>
          <Text style={styles.name} accessibilityRole="header">
            {club.name}
          </Text>
          <Text style={styles.meta}>{place}</Text>
        </View>
      </View>
      {badges.length > 0 ? <Text style={styles.badges}>{badges.join(' · ')}</Text> : null}
      <Text style={styles.meta}>
        {[
          t('clubs.members', { count: club.memberCount }),
          club.verified ? t('clubs.verified') : null,
          t(`clubs.page.joinPolicy.${club.joinPolicy}`),
        ]
          .filter(Boolean)
          .join(' · ')}
      </Text>
      {club.viewer.role ? (
        <Text style={styles.role}>
          {t('clubs.page.yourRole', { role: t(`clubs.roles.${club.viewer.role}`) })}
        </Text>
      ) : null}
      {club.status === 'pending' ? (
        <Text style={styles.notice}>{t('clubs.page.pendingNotice')}</Text>
      ) : null}
      {club.status === 'suspended' ? (
        <Text style={styles.notice}>{t('clubs.page.suspendedNotice')}</Text>
      ) : null}
    </View>
  );
}

function About({ club }: { club: ClubDetail }) {
  const styles = useStyles();

  const fields = [
    {
      name: t('clubs.page.school'),
      value: `${club.schoolName} · ${t(`clubs.schoolType.${club.schoolType}`)}`,
    },
    club.city ? { name: t('clubs.page.city'), value: club.city } : null,
    { name: t('clubs.page.founded'), value: formatDay(club.createdAt) },
  ].filter((field) => field !== null);
  return (
    <View style={styles.about}>
      {club.description ? (
        <View style={styles.cell}>
          <Text style={styles.cellName}>{t('clubs.page.about')}</Text>
          <Text style={styles.body}>{club.description}</Text>
        </View>
      ) : null}
      {fields.map((field) => (
        <View key={field.name} style={styles.cell}>
          <Text style={styles.cellName}>{field.name}</Text>
          <Text style={styles.body}>{field.value}</Text>
        </View>
      ))}
    </View>
  );
}

/**
 * A club's page (ROADMAP 8.7), as the web's /kulupler/[slug]: header, the way in or out,
 * what it is about, then Paylaşımlar · Galeri · Yarışmalar · Üyeler. The API decides who
 * sees the club at all (private and pending clubs are 404 to outsiders) and what inside.
 */
export default function ClubScreen() {
  const styles = useStyles();

  const { slug } = useLocalSearchParams<{ slug: string }>();
  const club = useClub(slug);
  const [tab, setTab] = useState<Tab>('paylasimlar');
  const [refreshing, setRefreshing] = useState(false);

  async function refresh() {
    setRefreshing(true);
    await refreshClub(slug);
    setRefreshing(false);
  }

  let body;
  if (club.data) {
    const data = club.data;
    body = (
      <>
        {club.isError ? <OfflineNote /> : null}
        <Header club={data} />
        {data.viewer.role && data.viewer.role !== 'member' ? (
          <Button
            variant="outline"
            onPress={() =>
              router.push({ pathname: '/kulupler/yonetim/[slug]', params: { slug: data.slug } })
            }
          >
            {t('clubs.page.manage')}
          </Button>
        ) : null}
        <ClubJoin club={data} />
        <About club={data} />
        <View accessibilityRole="tablist" style={styles.tabs}>
          {TABS.map((item) => (
            <Chip
              key={item}
              label={t(`clubs.page.tabs.${item}`)}
              selected={item === tab}
              onPress={() => setTab(item)}
            />
          ))}
        </View>
        {tab === 'paylasimlar' ? <ClubPosts slug={data.slug} /> : null}
        {tab === 'galeri' ? <ClubGallery club={data} /> : null}
        {tab === 'yarismalar' ? <ClubCompetitions slug={data.slug} /> : null}
        {tab === 'etkinlikler' ? <ClubLiveEvents slug={data.slug} /> : null}
        {tab === 'uyeler' ? <ClubMembers club={data} /> : null}
      </>
    );
  } else if (club.data === null) {
    body = <EmptyState>{t('clubs.page.notFound')}</EmptyState>;
  } else if (club.isError) {
    body = <LoadError onRetry={() => void club.refetch()} />;
  } else {
    body = <Skeleton rows={3} />;
  }

  return (
    <SafeAreaView style={styles.page} edges={['bottom']}>
      <Stack.Screen options={{ title: club.data?.name ?? t('clubs.title') }} />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
      >
        {body}
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((c) => ({
  page: { flex: 1, backgroundColor: c.paper },
  content: { gap: spacing[4], padding: spacing[3], paddingBottom: spacing[5] },
  header: { gap: spacing[1] },
  cover: { width: '100%', aspectRatio: COVER_RATIO, marginBottom: spacing[2] },
  identity: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  identityText: { flex: 1, gap: 2 },
  logo: { width: 56, height: 56, borderRadius: 28 },
  logoBlank: { backgroundColor: c.wall },
  name: { ...type('h2'), color: c.text },
  meta: { ...type('small'), color: c.muted },
  badges: { ...type('label'), color: c.warning },
  role: { ...type('label'), color: c.text },
  notice: {
    ...type('body'),
    color: c.text,
    backgroundColor: c.wall,
    padding: spacing[2],
  },
  about: { borderTopWidth: 1, borderLeftWidth: 1, borderColor: c.cetvel },
  cell: {
    gap: 2,
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[2],
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: c.cetvel,
  },
  cellName: { ...type('meta'), color: c.muted },
  body: { ...type('body'), color: c.text },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[1] },
}));
