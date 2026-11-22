import { JOIN_REQUEST_MESSAGE_MAX, type ClubDetail } from '@tuval/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { FormMessage, TextField } from '@/components/form';
import { joinActionOf, joinErrorOf, type JoinError } from '@/features/clubs/club-state';
import { t, type MessageKey } from '@/i18n';
import { api, errorCodeOf } from '@/lib/api';
import { refreshClub } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { makeStyles, type } from '@/theme';

type Notice = { tone: 'success' | 'error'; text: string } | null;

/** What the join calls answer: a status and a body that may carry an error code. */
interface Answer {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

/**
 * How the viewer gets in or out of a club (ROADMAP 8.7), by its policy, as the web's
 * ClubJoin: an open club in one press, a request club with an optional note, an
 * invite-only club through a link or its QR code. Members may leave; the owner may not.
 */
export function ClubJoin({ club }: { club: ClubDetail }) {
  const styles = useStyles();

  const { refreshMe } = useSession();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState('');
  const [notice, setNotice] = useState<Notice>(null);
  const action = joinActionOf(club);

  async function settle(res: Answer, success: MessageKey | null): Promise<boolean> {
    if (res.ok) {
      setAsking(false);
      setMessage('');
      if (success) setNotice({ tone: 'success', text: t(success) });
      await Promise.all([refreshClub(club.slug), refreshMe()]);
      return true;
    }
    const error: JoinError | null = joinErrorOf(res.status, await errorCodeOf(res));
    if (error) setNotice({ tone: 'error', text: t(`clubs.join.errors.${error}`) });
    // Out of date (joined elsewhere, answered meanwhile): show the club as it is now.
    else await refreshClub(club.slug);
    return false;
  }

  async function run(send: () => Promise<Answer>, success: MessageKey | null) {
    setBusy(true);
    setNotice(null);
    try {
      return await settle(await send(), success);
    } catch {
      setNotice({ tone: 'error', text: t('clubs.join.errors.generic') });
      return false;
    } finally {
      setBusy(false);
    }
  }

  function join(note: string | null) {
    return run(
      () =>
        api.clubs[':slug']['join-requests'].$post({
          param: { slug: club.slug },
          json: { message: note },
        }),
      action === 'join' ? 'clubs.join.joined' : 'clubs.join.sent',
    );
  }

  function withdraw() {
    return run(
      () => api.clubs[':slug']['join-requests'].mine.$delete({ param: { slug: club.slug } }),
      null,
    );
  }

  async function leave() {
    const left = await run(
      () => api.clubs[':slug'].leave.$post({ param: { slug: club.slug } }),
      null,
    );
    // A private club is not to be seen once out of it.
    if (left && club.visibility === 'private') {
      if (router.canGoBack()) router.back();
      else router.replace('/kulupler');
    }
  }

  function confirmLeave() {
    Alert.alert(t('clubs.join.leaveTitle'), t('clubs.join.leaveConfirm'), [
      { text: t('clubs.join.cancel'), style: 'cancel' },
      { text: t('clubs.join.leave'), style: 'destructive', onPress: () => void leave() },
    ]);
  }

  const feedback = notice ? <FormMessage tone={notice.tone}>{notice.text}</FormMessage> : null;

  if (action === 'none') return feedback;

  if (action === 'inviteOnly') {
    return (
      <View style={styles.box}>
        <Text style={styles.note}>{t('clubs.page.inviteOnlyHint')}</Text>
        <Button variant="outline" onPress={() => router.push('/kod-okut')}>
          {t('clubs.scan.button')}
        </Button>
      </View>
    );
  }

  if (action === 'leave') {
    return (
      <View style={styles.box}>
        {feedback}
        <Button variant="link" disabled={busy} onPress={confirmLeave}>
          {busy ? t('clubs.join.leaving') : t('clubs.join.leave')}
        </Button>
      </View>
    );
  }

  if (action === 'pending') {
    return (
      <View style={styles.box}>
        {feedback}
        <Text style={styles.note}>{t('clubs.join.pending')}</Text>
        <Button variant="outline" disabled={busy} onPress={() => void withdraw()}>
          {busy ? t('clubs.join.withdrawing') : t('clubs.join.withdraw')}
        </Button>
      </View>
    );
  }

  if (action === 'ask' && asking) {
    return (
      <View style={styles.box}>
        {feedback}
        <TextField
          label={t('clubs.join.message')}
          hint={t('clubs.join.messageHint', { max: JOIN_REQUEST_MESSAGE_MAX })}
          value={message}
          onChangeText={setMessage}
          maxLength={JOIN_REQUEST_MESSAGE_MAX}
          multiline
        />
        <Button disabled={busy} onPress={() => void join(message.trim() || null)}>
          {busy ? t('clubs.join.sending') : t('clubs.join.send')}
        </Button>
        <Button variant="link" disabled={busy} onPress={() => setAsking(false)}>
          {t('clubs.join.cancel')}
        </Button>
      </View>
    );
  }

  return (
    <View style={styles.box}>
      {feedback}
      {action === 'join' ? (
        <Button disabled={busy} onPress={() => void join(null)}>
          {busy ? t('clubs.join.joining') : t('clubs.join.join')}
        </Button>
      ) : (
        <Button onPress={() => setAsking(true)}>{t('clubs.join.ask')}</Button>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  box: { gap: 8 },
  note: { ...type('body'), color: c.text },
}));
