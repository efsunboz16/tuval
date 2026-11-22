import type { InvitePreview } from '@tuval/shared';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { Button } from '@/components/button';
import { FormMessage } from '@/components/form';
import { Screen } from '@/components/screen';
import { EmptyState, LoadError, Skeleton } from '@/components/states';
import { t, type MessageKey } from '@/i18n';
import { api, errorCodeOf } from '@/lib/api';
import { useInvite } from '@/lib/queries';
import { queryClient } from '@/lib/query';
import { useSession } from '@/lib/session';
import { makeStyles, radius, spacing, type } from '@/theme';

type Joined = { slug: string };

const clubHref = (slug: string) => ({ pathname: '/kulupler/[slug]' as const, params: { slug } });

/** Why joining failed (the web's invite page says the same, messages/tr.json `invite`). */
function failureOf(status: number, code: string | null): MessageKey {
  switch (code) {
    case 'CLUB_INVITE_EXPIRED':
      return 'invite.state.expired';
    case 'CLUB_INVITE_EXHAUSTED':
      return 'invite.state.exhausted';
    case 'CLUB_INVITE_REVOKED':
      return 'invite.state.revoked';
    case 'CLUB_MEMBER_BANNED':
      return 'invite.errors.banned';
    case 'CLUB_ALREADY_MEMBER':
      return 'invite.alreadyMember';
  }
  return status === 429 ? 'invite.errors.tooMany' : 'invite.errors.generic';
}

function ClubCard({ invite }: { invite: InvitePreview }) {
  const styles = useStyles();

  const { club } = invite;
  const place = [club.schoolName, club.city].filter(Boolean).join(' · ');
  return (
    <View style={styles.card}>
      {club.logoUrl ? (
        <Image
          source={{ uri: club.logoUrl }}
          style={styles.logo}
          accessibilityIgnoresInvertColors
        />
      ) : (
        <View style={[styles.logo, styles.logoBlank]} />
      )}
      <View style={styles.cardText}>
        <Text style={styles.name} accessibilityRole="header">
          {club.name}
        </Text>
        <Text style={styles.small}>{place}</Text>
        <Text style={styles.small}>{t('invite.members', { count: club.memberCount })}</Text>
      </View>
    </View>
  );
}

/**
 * A club invite opened in the app (ARCHITECTURE.md §8.4, step 6): the club's preview and an
 * explicit "Kulübe katıl", never joining by just opening the link.
 */
export default function InviteScreen() {
  const styles = useStyles();

  const { token } = useLocalSearchParams<{ token: string }>();
  const { refreshMe } = useSession();
  const invite = useInvite(token);
  const [joining, setJoining] = useState(false);
  const [joined, setJoined] = useState<Joined | null>(null);
  const [failure, setFailure] = useState<MessageKey | null>(null);

  async function join() {
    setJoining(true);
    setFailure(null);
    try {
      const res = await api.invites[':token'].accept.$post({ param: { token } });
      const status: number = res.status;
      if (status === 200) {
        const body = (await res.json()) as Joined;
        setJoined(body);
        // Memberships show in /me and on the club screens.
        void refreshMe();
        void queryClient.invalidateQueries();
      } else {
        setFailure(failureOf(status, await errorCodeOf(res)));
      }
    } catch {
      setFailure('invite.errors.generic');
    } finally {
      setJoining(false);
    }
  }

  if (invite.data === undefined) {
    return (
      <Screen underHeader>
        {invite.isError ? (
          <LoadError onRetry={() => void invite.refetch()} />
        ) : (
          <Skeleton rows={2} />
        )}
      </Screen>
    );
  }

  if (invite.data === null) {
    return (
      <Screen underHeader>
        <EmptyState>{t('invite.notFound')}</EmptyState>
      </Screen>
    );
  }

  const data = invite.data;
  const member = data.viewer.role !== null;
  const slug = joined?.slug ?? data.club.slug;
  const openState = data.state === 'active';

  const footer =
    joined || member ? (
      <Button onPress={() => router.replace(clubHref(slug))}>{t('invite.goToClub')}</Button>
    ) : openState && failure !== 'invite.errors.banned' ? (
      <Button disabled={joining} onPress={() => void join()}>
        {joining ? t('invite.joining') : t('invite.join')}
      </Button>
    ) : null;

  return (
    <Screen underHeader footer={footer}>
      <ClubCard invite={data} />
      {joined ? (
        <FormMessage tone="success">{t('invite.joined', { club: data.club.name })}</FormMessage>
      ) : member ? (
        <Text style={styles.body}>{t('invite.alreadyMember')}</Text>
      ) : data.state !== 'active' ? (
        <FormMessage tone="error">{t(`invite.state.${data.state}`)}</FormMessage>
      ) : (
        <View style={styles.text}>
          <Text style={styles.body}>
            {t('invite.lead', { role: t(`invite.roles.${data.grantsRole}`) })}
          </Text>
          <Text style={styles.small}>{t('invite.visible')}</Text>
        </View>
      )}
      {failure ? <FormMessage tone="error">{t(failure)}</FormMessage> : null}
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  logo: { width: 64, height: 64, borderRadius: radius.control },
  logoBlank: { backgroundColor: c.wall },
  cardText: { flex: 1, gap: spacing[0] },
  name: { ...type('h2'), color: c.text },
  text: { gap: spacing[2] },
  body: { ...type('body'), color: c.text },
  small: { ...type('small'), color: c.muted },
}));
