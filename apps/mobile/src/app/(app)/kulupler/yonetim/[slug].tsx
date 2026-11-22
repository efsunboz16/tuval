import Feather from '@expo/vector-icons/Feather';
import type { Href } from 'expo-router';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { Screen } from '@/components/screen';
import { EmptyState, LoadError, Skeleton } from '@/components/states';
import { managesClub } from '@/features/clubs/club-state';
import { t } from '@/i18n';
import { useClub, useJoinRequests } from '@/lib/queries';
import { makeStyles, spacing, type, useColors } from '@/theme';

function Row({ label, note, href }: { label: string; note?: string | null; href: Href }) {
  const styles = useStyles();
  const c = useColors();

  return (
    <Pressable
      accessibilityRole="link"
      accessibilityHint={note ?? undefined}
      onPress={() => router.push(href)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.rowText}>
        <Text style={styles.label}>{label}</Text>
        {note ? <Text style={styles.note}>{note}</Text> : null}
      </View>
      <Feather name="chevron-right" size={20} color={c.muted} />
    </Pressable>
  );
}

/**
 * Kulübü yönet (ROADMAP 8.7), the web's /kulupler/[slug]/yonetim on the phone. Admins and
 * the owner run the whole club; editors write its posts. The API checks every action.
 */
export default function ClubManageScreen() {
  const styles = useStyles();

  const { slug } = useLocalSearchParams<{ slug: string }>();
  const club = useClub(slug);
  const admin = club.data ? managesClub(club.data) : false;
  const requests = useJoinRequests(slug, admin && club.data?.joinPolicy === 'request');
  const pending = requests.data?.items.length ?? 0;

  let body;
  if (club.data) {
    body = (
      <>
        <Text style={styles.intro}>
          {admin ? t('clubManage.hub.intro') : t('clubManage.hub.editorIntro')}
        </Text>
        <View style={styles.list}>
          <Row
            label={t('clubManage.hub.posts')}
            href={{ pathname: '/kulupler/yonetim/paylasimlar/[slug]', params: { slug } }}
          />
          {admin ? (
            <>
              <Row
                label={t('clubManage.hub.competitions')}
                href={{ pathname: '/kulupler/yonetim/yarismalar/[slug]', params: { slug } }}
              />
              <Row
                label={t('clubManage.hub.members')}
                note={pending > 0 ? t('clubManage.hub.pending', { count: pending }) : null}
                href={{ pathname: '/kulupler/yonetim/uyeler/[slug]', params: { slug } }}
              />
              <Row
                label={t('clubManage.hub.invites')}
                href={{ pathname: '/kulupler/yonetim/davetler/[slug]', params: { slug } }}
              />
              <Row
                label={t('clubManage.hub.settings')}
                href={{ pathname: '/kulupler/yonetim/ayarlar/[slug]', params: { slug } }}
              />
            </>
          ) : null}
        </View>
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
    <Screen underHeader>
      <Stack.Screen options={{ title: club.data?.name ?? t('clubManage.hub.title') }} />
      {body}
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  intro: { ...type('body'), color: c.text },
  list: { borderTopWidth: 1, borderColor: c.cetvel },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    minHeight: 56,
    paddingVertical: spacing[2],
    borderBottomWidth: 1,
    borderColor: c.cetvel,
  },
  rowText: { flex: 1, gap: 2 },
  label: { ...type('title'), fontSize: 18, color: c.text },
  note: { ...type('label'), color: c.warning },
  pressed: { opacity: 0.7 },
}));
