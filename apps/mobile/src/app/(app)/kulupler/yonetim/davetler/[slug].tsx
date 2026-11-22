import {
  INVITE_DURATIONS,
  INVITE_LABEL_MAX,
  INVITE_MAX_USES_MAX,
  INVITE_ROLES,
  type ClubInvite,
  type InviteDuration,
  type InviteRole,
} from '@tuval/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Share, Text, useWindowDimensions, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { FormMessage, TextField } from '@/components/form';
import { QrCode } from '@/components/qr-code';
import { Screen } from '@/components/screen';
import { EmptyState, LoadError, Skeleton } from '@/components/states';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { webBaseUrl } from '@/lib/config';
import { formatDateTime, formatDay } from '@/lib/dates';
import { refreshClubManagement, useClub, useClubInvites } from '@/lib/queries';
import { makeStyles, spacing, type } from '@/theme';

type Notice = { tone: 'success' | 'error'; text: string } | null;

/** The invite's page on the web; the app opens it too (lib/app-link.ts). */
const inviteUrl = (token: string) => `${webBaseUrl()}/davet/${token}`;

function CreateForm({ slug, onDone }: { slug: string; onDone: (notice: Notice) => void }) {
  const styles = useStyles();

  const [label, setLabel] = useState('');
  const [role, setRole] = useState<InviteRole>('member');
  const [days, setDays] = useState<InviteDuration | null>(7);
  const [maxUses, setMaxUses] = useState('');
  const [error, setError] = useState<'label' | 'maxUses' | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const uses = maxUses.trim() === '' ? null : Number(maxUses.trim());
    if (uses !== null && !(Number.isInteger(uses) && uses >= 1 && uses <= INVITE_MAX_USES_MAX)) {
      setError('maxUses');
      return;
    }
    setError(null);
    setBusy(true);
    onDone(null);
    try {
      const res = await api.clubs[':slug'].invites.$post({
        param: { slug },
        json: { label: label.trim() || null, grantsRole: role, expiresInDays: days, maxUses: uses },
      });
      const status: number = res.status;
      if (status === 201) {
        setLabel('');
        setMaxUses('');
        onDone({ tone: 'success', text: t('clubManage.invites.form.created') });
      } else {
        onDone({
          tone: 'error',
          text: t(
            status === 429
              ? 'clubManage.invites.form.errors.tooMany'
              : 'clubManage.invites.form.errors.generic',
          ),
        });
      }
    } catch {
      onDone({ tone: 'error', text: t('clubManage.invites.form.errors.generic') });
    } finally {
      await refreshClubManagement();
      setBusy(false);
    }
  }

  return (
    <View style={styles.section}>
      <Text style={styles.heading} accessibilityRole="header">
        {t('clubManage.invites.create')}
      </Text>
      <TextField
        label={t('clubManage.invites.form.label')}
        hint={t('clubManage.invites.form.labelHint')}
        value={label}
        onChangeText={setLabel}
        maxLength={INVITE_LABEL_MAX}
      />
      <Text style={styles.label}>{t('clubManage.invites.form.role')}</Text>
      <View accessibilityRole="radiogroup" style={styles.chips}>
        {INVITE_ROLES.map((item) => (
          <Chip
            key={item}
            label={t(`clubs.roles.${item}`)}
            selected={role === item}
            onPress={() => setRole(item)}
          />
        ))}
      </View>
      <Text style={styles.hint}>{t(`clubManage.invites.form.roleHint.${role}`)}</Text>
      <Text style={styles.label}>{t('clubManage.invites.form.duration')}</Text>
      <View accessibilityRole="radiogroup" style={styles.chips}>
        {[...INVITE_DURATIONS, null].map((item) => (
          <Chip
            key={String(item)}
            label={t(`clubManage.invites.form.durations.${item === null ? 'none' : item}`)}
            selected={days === item}
            onPress={() => setDays(item)}
          />
        ))}
      </View>
      <TextField
        label={t('clubManage.invites.form.maxUses')}
        hint={t('clubManage.invites.form.maxUsesHint', { max: INVITE_MAX_USES_MAX })}
        error={
          error === 'maxUses'
            ? t('clubManage.invites.form.errors.maxUses', { max: INVITE_MAX_USES_MAX })
            : undefined
        }
        value={maxUses}
        onChangeText={setMaxUses}
        keyboardType="number-pad"
        maxLength={4}
      />
      <Button disabled={busy} onPress={() => void submit()}>
        {busy ? t('clubManage.invites.form.submitting') : t('clubManage.invites.form.submit')}
      </Button>
    </View>
  );
}

function InviteRow({
  invite,
  clubName,
  busy,
  onRevoke,
}: {
  invite: ClubInvite;
  clubName: string;
  busy: boolean;
  onRevoke: (invite: ClubInvite) => void;
}) {
  const styles = useStyles();

  const { width } = useWindowDimensions();
  const [showQr, setShowQr] = useState(false);
  const active = invite.state === 'active';
  const url = inviteUrl(invite.token);

  return (
    <View style={styles.invite}>
      <Text style={styles.name}>{invite.label ?? t('clubManage.invites.list.untitled')}</Text>
      <Text style={active ? styles.stateActive : styles.state}>
        {t(`clubManage.invites.state.${invite.state}`)}
      </Text>
      <Text style={styles.meta}>
        {[
          `${t('clubManage.invites.list.role')}: ${t(`clubs.roles.${invite.grantsRole}`)}`,
          `${t('clubManage.invites.list.uses')}: ${
            invite.maxUses === null
              ? `${invite.useCount} / ${t('clubManage.invites.noLimit')}`
              : t('clubManage.invites.list.usesOf', { count: invite.useCount, max: invite.maxUses })
          }`,
          `${t('clubManage.invites.list.expires')}: ${
            invite.expiresAt
              ? formatDateTime(invite.expiresAt)
              : t('clubManage.invites.list.noExpiry')
          }`,
          `${t('clubManage.invites.list.created')}: ${formatDay(invite.createdAt)}`,
        ].join('\n')}
      </Text>
      {active ? (
        <>
          <Text selectable style={styles.url}>
            {url}
          </Text>
          <View style={styles.buttons}>
            <Button
              variant="link"
              onPress={() =>
                void Share.share({
                  message: t('clubManage.invites.shareMessage', { club: clubName, url }),
                })
              }
            >
              {t('clubManage.invites.share')}
            </Button>
            <Button variant="link" onPress={() => setShowQr(!showQr)}>
              {showQr ? t('clubManage.invites.hideQr') : t('clubManage.invites.showQr')}
            </Button>
            <Button variant="link" disabled={busy} onPress={() => onRevoke(invite)}>
              {t('clubManage.invites.revoke')}
            </Button>
          </View>
          {showQr ? (
            <View style={styles.qr}>
              <QrCode
                value={url}
                size={Math.min(width - spacing[3] * 2, 280)}
                label={t('clubManage.invites.qrAlt')}
              />
              <Text style={styles.hint}>{t('clubManage.invites.qrHint')}</Text>
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

/**
 * Davetler (ROADMAP 8.7), the web's /yonetim/davetler: make a link (label, role, how long,
 * how many uses), share it or show its QR code to scan, revoke it.
 */
export default function ManageInvitesScreen() {
  const styles = useStyles();

  const { slug } = useLocalSearchParams<{ slug: string }>();
  const club = useClub(slug);
  const invites = useClubInvites(slug);
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);

  async function revoke(invite: ClubInvite) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await api.clubs[':slug'].invites[':id'].$delete({
        param: { slug, id: invite.id },
      });
      if (!res.ok) setNotice({ tone: 'error', text: t('clubManage.invites.revokeFailed') });
    } catch {
      setNotice({ tone: 'error', text: t('clubManage.invites.revokeFailed') });
    } finally {
      await refreshClubManagement();
      setBusy(false);
    }
  }

  function confirmRevoke(invite: ClubInvite) {
    Alert.alert(t('clubManage.invites.revoke'), t('clubManage.invites.revokeConfirm'), [
      { text: t('clubManage.invites.cancel'), style: 'cancel' },
      {
        text: t('clubManage.invites.revoke'),
        style: 'destructive',
        onPress: () => void revoke(invite),
      },
    ]);
  }

  const items = invites.data?.items ?? [];

  return (
    <Screen underHeader>
      <Stack.Screen options={{ title: t('clubManage.invites.title') }} />
      <Text style={styles.body}>{t('clubManage.invites.intro')}</Text>
      {notice ? <FormMessage tone={notice.tone}>{notice.text}</FormMessage> : null}
      <CreateForm slug={slug} onDone={setNotice} />
      <View style={styles.section}>
        <Text style={styles.heading} accessibilityRole="header">
          {t('clubManage.invites.list.title')}
        </Text>
        {invites.data ? (
          items.length === 0 ? (
            <EmptyState>{t('clubManage.invites.list.empty')}</EmptyState>
          ) : (
            items.map((invite) => (
              <InviteRow
                key={invite.id}
                invite={invite}
                clubName={club.data?.name ?? ''}
                busy={busy}
                onRevoke={confirmRevoke}
              />
            ))
          )
        ) : invites.isError ? (
          <LoadError onRetry={() => void invites.refetch()} />
        ) : (
          <Skeleton shape="list" rows={2} />
        )}
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  body: { ...type('body'), color: c.text },
  section: { gap: spacing[2] },
  heading: {
    ...type('h3'),
    color: c.text,
    paddingBottom: spacing[1],
    borderBottomWidth: 1,
    borderColor: c.cetvel,
  },
  label: { ...type('label'), color: c.text },
  hint: { ...type('small'), color: c.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[1] },
  invite: {
    gap: spacing[1],
    paddingVertical: spacing[2],
    borderBottomWidth: 1,
    borderColor: c.cetvel,
  },
  name: { ...type('label'), fontSize: 16, color: c.text },
  state: { ...type('meta'), color: c.muted },
  stateActive: { ...type('meta'), color: c.text },
  meta: { ...type('small'), color: c.muted },
  url: {
    ...type('small'),
    color: c.text,
    backgroundColor: c.wall,
    padding: spacing[1],
  },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] },
  qr: { gap: spacing[1], alignItems: 'center' },
}));
