import Feather from '@expo/vector-icons/Feather';
import { ASSIGNABLE_CLUB_ROLES, type ClubMember, type JoinRequest } from '@tuval/shared';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { FormMessage } from '@/components/form';
import { Screen } from '@/components/screen';
import { EmptyState, LoadError, Skeleton } from '@/components/states';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { formatDay } from '@/lib/dates';
import { refreshClubManagement, useClub, useJoinRequests, useManagedMembers } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { makeStyles, spacing, type, useColors } from '@/theme';

const nameOf = (person: { firstName: string; lastName: string }) =>
  `${person.firstName} ${person.lastName}`;

function Avatar({ url }: { url: string | null }) {
  const styles = useStyles();

  return url ? (
    <Image
      source={{ uri: url }}
      contentFit="cover"
      cachePolicy="disk"
      accessibilityIgnoresInvertColors
      style={styles.avatar}
    />
  ) : (
    <View style={[styles.avatar, styles.avatarBlank]} />
  );
}

/** A typed-client answer, read as plain status. */
interface Answer {
  ok: boolean;
  status: number;
}

/**
 * Üyeler (ROADMAP 8.7), the web's /yonetim/uyeler: waiting requests, the members with
 * their roles (change, remove, ban; the owner hands the club over), and the banned.
 */
export default function ManageMembersScreen() {
  const styles = useStyles();
  const c = useColors();

  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { user } = useSession();
  const club = useClub(slug);
  const requests = useJoinRequests(slug);
  const members = useManagedMembers(slug, 'active');
  const banned = useManagedMembers(slug, 'banned');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const owner = club.data?.viewer.role === 'owner';

  async function act(send: () => Promise<Answer>) {
    setBusy(true);
    setFailed(false);
    try {
      const res = await send();
      // 404: someone else got there first; the fresh list shows it.
      if (!res.ok && res.status !== 404) setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      await refreshClubManagement();
      setBusy(false);
    }
  }

  function review(request: JoinRequest, decision: 'approve' | 'reject') {
    void act(() =>
      api.clubs[':slug']['join-requests'][':id'].$patch({
        param: { slug, id: request.id },
        json: { decision },
      }),
    );
  }

  function confirm(title: string, body: string, label: string, run: () => void) {
    Alert.alert(title, body, [
      { text: t('clubManage.manageMembers.cancel'), style: 'cancel' },
      { text: label, style: 'destructive', onPress: run },
    ]);
  }

  function remove(member: ClubMember, ban: boolean) {
    const name = nameOf(member);
    const key = ban ? 'ban' : 'remove';
    confirm(
      t(`clubManage.manageMembers.${key}`),
      t(`clubManage.manageMembers.${key}Confirm`, { name }),
      t(`clubManage.manageMembers.${key}`),
      () =>
        void act(() =>
          api.clubs[':slug'].members[':userId'].$delete({
            param: { slug, userId: member.userId },
            query: { ban: ban ? 'true' : 'false' },
          }),
        ),
    );
  }

  function transfer(member: ClubMember) {
    confirm(
      t('clubManage.manageMembers.transfer'),
      t('clubManage.manageMembers.transferConfirm', { name: nameOf(member) }),
      t('clubManage.manageMembers.transfer'),
      () =>
        void act(() =>
          api.clubs[':slug']['transfer-ownership'].$post({
            param: { slug },
            json: { toUserId: member.userId },
          }),
        ),
    );
  }

  /** What may be done to one member, under their row. */
  function Actions({ member }: { member: ClubMember }) {
    return (
      <View style={styles.actions}>
        <Text style={styles.meta}>
          {t('clubManage.manageMembers.role', { name: nameOf(member) })}
        </Text>
        <View style={styles.chips}>
          {ASSIGNABLE_CLUB_ROLES.map((role) => (
            <Chip
              key={role}
              label={t(`clubs.roles.${role}`)}
              selected={member.role === role}
              onPress={() => {
                if (busy || member.role === role) return;
                void act(() =>
                  api.clubs[':slug'].members[':userId'].$patch({
                    param: { slug, userId: member.userId },
                    json: { role },
                  }),
                );
              }}
            />
          ))}
        </View>
        <View style={styles.buttons}>
          <Button variant="link" disabled={busy} onPress={() => remove(member, false)}>
            {t('clubManage.manageMembers.remove')}
          </Button>
          <Button variant="link" disabled={busy} onPress={() => remove(member, true)}>
            {t('clubManage.manageMembers.ban')}
          </Button>
          {owner ? (
            <Button variant="link" disabled={busy} onPress={() => transfer(member)}>
              {t('clubManage.manageMembers.transfer')}
            </Button>
          ) : null}
        </View>
      </View>
    );
  }

  const joinPolicy = club.data?.joinPolicy ?? 'invite_only';
  const waiting = requests.data?.items ?? [];

  return (
    <Screen underHeader>
      <Stack.Screen options={{ title: t('clubManage.manageMembers.title') }} />
      <Text style={styles.body}>{t(`clubManage.manageMembers.intro.${joinPolicy}`)}</Text>
      {failed ? (
        <FormMessage tone="error">{t('clubManage.manageMembers.failed')}</FormMessage>
      ) : null}

      {joinPolicy === 'request' || waiting.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.heading} accessibilityRole="header">
            {t('clubManage.manageMembers.requests')}
          </Text>
          {requests.data ? (
            waiting.length === 0 ? (
              <Text style={styles.note}>{t('clubManage.manageMembers.noRequests')}</Text>
            ) : (
              waiting.map((request) => (
                <View key={request.id} style={styles.request}>
                  <View style={styles.person}>
                    <Avatar url={request.avatarUrl} />
                    <View style={styles.personText}>
                      <Text style={styles.name}>{nameOf(request)}</Text>
                      <Text style={styles.meta}>
                        {t('clubManage.manageMembers.asked', {
                          date: formatDay(request.createdAt),
                        })}
                      </Text>
                    </View>
                  </View>
                  {request.message ? <Text style={styles.body}>{request.message}</Text> : null}
                  <View style={styles.buttons}>
                    <View style={styles.grow}>
                      <Button disabled={busy} onPress={() => review(request, 'approve')}>
                        {t('clubManage.manageMembers.approve')}
                      </Button>
                    </View>
                    <View style={styles.grow}>
                      <Button
                        variant="outline"
                        disabled={busy}
                        onPress={() => review(request, 'reject')}
                      >
                        {t('clubManage.manageMembers.reject')}
                      </Button>
                    </View>
                  </View>
                </View>
              ))
            )
          ) : requests.isError ? (
            <LoadError onRetry={() => void requests.refetch()} />
          ) : (
            <Skeleton shape="list" rows={1} />
          )}
        </View>
      ) : null}

      <View style={styles.section}>
        <Text style={styles.heading} accessibilityRole="header">
          {t('clubManage.manageMembers.members')}
        </Text>
        {members.data ? (
          members.data.map((member) => {
            const self = member.userId === user?.id;
            // The owner changes only by handing the club over; nobody acts on themselves.
            const editable = !self && member.role !== 'owner';
            return (
              <View key={member.userId} style={styles.row}>
                <Pressable
                  accessibilityRole={editable ? 'button' : undefined}
                  accessibilityState={editable ? { expanded: open === member.userId } : undefined}
                  accessibilityLabel={
                    editable
                      ? t('clubManage.manageMembers.actions', { name: nameOf(member) })
                      : undefined
                  }
                  disabled={!editable}
                  onPress={() => setOpen(open === member.userId ? null : member.userId)}
                  style={({ pressed }) => [styles.person, pressed && styles.pressed]}
                >
                  <Avatar url={member.avatarUrl} />
                  <View style={styles.personText}>
                    <Text style={styles.name}>
                      {nameOf(member)}
                      {self ? ` · ${t('clubManage.manageMembers.you')}` : ''}
                    </Text>
                    <Text style={styles.meta}>{t(`clubs.roles.${member.role}`)}</Text>
                  </View>
                  {editable ? (
                    <Feather
                      name={open === member.userId ? 'chevron-up' : 'chevron-down'}
                      size={20}
                      color={c.muted}
                    />
                  ) : null}
                </Pressable>
                {editable && open === member.userId ? <Actions member={member} /> : null}
              </View>
            );
          })
        ) : members.isError ? (
          <LoadError onRetry={() => void members.refetch()} />
        ) : (
          <Skeleton shape="list" rows={2} />
        )}
      </View>

      <View style={styles.section}>
        <Text style={styles.heading} accessibilityRole="header">
          {t('clubManage.manageMembers.banned')}
        </Text>
        {banned.data ? (
          banned.data.length === 0 ? (
            <EmptyState>{t('clubManage.manageMembers.noBanned')}</EmptyState>
          ) : (
            banned.data.map((member) => (
              <View key={member.userId} style={[styles.row, styles.person]}>
                <Avatar url={member.avatarUrl} />
                <Text style={[styles.name, styles.grow]}>{nameOf(member)}</Text>
                <Button
                  variant="link"
                  disabled={busy}
                  accessibilityLabel={t('clubManage.manageMembers.unbanName', {
                    name: nameOf(member),
                  })}
                  onPress={() =>
                    void act(() =>
                      api.clubs[':slug'].members[':userId'].$delete({
                        param: { slug, userId: member.userId },
                        query: { ban: 'false' },
                      }),
                    )
                  }
                >
                  {t('clubManage.manageMembers.unban')}
                </Button>
              </View>
            ))
          )
        ) : banned.isError ? (
          <LoadError onRetry={() => void banned.refetch()} />
        ) : (
          <Skeleton shape="list" rows={1} />
        )}
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  body: { ...type('body'), color: c.text },
  note: { ...type('body'), color: c.muted },
  section: { gap: spacing[1] },
  heading: {
    ...type('h3'),
    color: c.text,
    paddingBottom: spacing[1],
    borderBottomWidth: 1,
    borderColor: c.cetvel,
  },
  request: {
    gap: spacing[2],
    paddingVertical: spacing[2],
    borderBottomWidth: 1,
    borderColor: c.cetvel,
  },
  row: {
    minHeight: 56,
    paddingVertical: spacing[1],
    borderBottomWidth: 1,
    borderColor: c.cetvel,
  },
  person: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  personText: { flex: 1, gap: 2 },
  name: { ...type('label'), fontSize: 16, color: c.text },
  meta: { ...type('small'), color: c.muted },
  actions: { gap: spacing[1], paddingTop: spacing[1], paddingLeft: 48 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[1] },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  avatarBlank: { backgroundColor: c.wall },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] },
  grow: { flex: 1 },
  pressed: { opacity: 0.7 },
}));
