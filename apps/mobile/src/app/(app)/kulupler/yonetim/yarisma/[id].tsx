import {
  COMPETITION_DESCRIPTION_MAX,
  COMPETITION_ELIGIBILITIES,
  COMPETITION_ENTRIES_PER_USER_MAX,
  COMPETITION_ENTRIES_VISIBILITIES,
  COMPETITION_JUDGES_MAX,
  COMPETITION_PRIZES_MAX,
  COMPETITION_TITLE_MAX,
  MEDIUMS,
  type ManagedCompetition,
} from '@tuval/shared';
import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Checkbox, FormMessage, TextField } from '@/components/form';
import { Chip } from '@/components/chip';
import { Screen } from '@/components/screen';
import { EmptyState, LoadError, Skeleton } from '@/components/states';
import {
  checkCompetition,
  competitionPatch,
  competitionValuesOf,
  type CompetitionField,
  type CompetitionValues,
} from '@/features/clubs/competition-form';
import { pickImage, uploadImage } from '@/features/manage/image-upload';
import { t, type MessageKey } from '@/i18n';
import { api, errorCodeOf } from '@/lib/api';
import { queryClient } from '@/lib/query';
import { refreshClubManagement, useManagedCompetition, useManagedMembers } from '@/lib/queries';
import { colors, lines, spacing, type } from '@/theme';

type Notice = { tone: 'success' | 'error'; text: string } | null;

const CODES = [
  'COMPETITION_DATES_INVALID',
  'COMPETITION_LOCKED',
  'COMPETITION_INCOMPLETE',
  'CONFLICT',
  'VALIDATION_ERROR',
] as const;

function errorKey(code: string | null): MessageKey {
  const known = CODES.find((item) => item === code);
  return known
    ? `clubManage.competitionWizard.errors.${known}`
    : 'clubManage.competitionWizard.errors.generic';
}

function Editor({ initial }: { initial: ManagedCompetition }) {
  const [competition, setCompetition] = useState(initial);
  const [values, setValues] = useState<CompetitionValues>(() => competitionValuesOf(initial));
  const [fields, setFields] = useState<ReadonlySet<CompetitionField>>(new Set());
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  const admins = useManagedMembers(competition.club.slug, 'active');
  const set = <K extends keyof CompetitionValues>(key: K, value: CompetitionValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));
  const finished = competition.status === 'results_published' || competition.status === 'cancelled';
  const locked = competition.status !== 'draft' && !finished;
  const param = { param: { id: competition.id } };

  function accept(next: ManagedCompetition) {
    setCompetition(next);
    setValues(competitionValuesOf(next));
    queryClient.setQueryData(['club-manage-competition', next.id], next);
  }

  /** Saves what changed; true when there was nothing to save or it saved. */
  async function save(): Promise<boolean> {
    const check = checkCompetition(values);
    if (!check.ok) {
      setFields(new Set(check.fields));
      setNotice({ tone: 'error', text: t('clubManage.competitionWizard.errors.VALIDATION_ERROR') });
      return false;
    }
    setFields(new Set());
    const patch = competitionPatch(competition, check.input);
    if (Object.keys(patch).length === 1) return true;
    const res = await api.competitions[':id'].$patch({ ...param, json: patch });
    if (res.status !== 200) {
      setNotice({ tone: 'error', text: t(errorKey(await errorCodeOf(res))) });
      return false;
    }
    accept(await res.json());
    return true;
  }

  async function run(
    action: (() => Promise<{ status: number; json(): Promise<unknown> }>) | null,
    done: MessageKey | null,
    after?: () => void,
  ) {
    setBusy(true);
    setNotice(null);
    try {
      if (!finished && !(await save())) return;
      if (action) {
        const res = await action();
        if (res.status !== 200 && res.status !== 204) {
          setNotice({ tone: 'error', text: t(errorKey(await errorCodeOf(res))) });
          return;
        }
        if (res.status === 200) accept((await res.json()) as ManagedCompetition);
      }
      if (done) setNotice({ tone: 'success', text: t(done) });
      await refreshClubManagement();
      after?.();
    } catch {
      setNotice({ tone: 'error', text: t('clubManage.competitionWizard.errors.generic') });
    } finally {
      setBusy(false);
    }
  }

  function confirm(title: string, body: string, label: string, onPress: () => void) {
    Alert.alert(title, body, [
      { text: t('clubManage.competitionWizard.keep'), style: 'cancel' },
      { text: label, style: 'destructive', onPress },
    ]);
  }

  async function changeCover() {
    const uri = await pickImage([16, 10]);
    if (!uri) return;
    setBusy(true);
    setNotice(null);
    try {
      await uploadImage(uri, {
        ticket: ({ mime, bytes }) =>
          api.competitions[':id'].media['upload-url'].$post({ ...param, json: { mime, bytes } }),
        complete: (key) =>
          api.competitions[':id'].media.complete.$post({ ...param, json: { key } }),
      });
      const fresh = await api.competitions[':id'].manage.$get(param);
      if (fresh.status === 200) accept(await fresh.json());
      await refreshClubManagement();
    } catch {
      setNotice({ tone: 'error', text: t('clubManage.competitionWizard.cover.errors.failed') });
    } finally {
      setBusy(false);
    }
  }

  const judgeOptions = (admins.data ?? []).filter(
    (member) => member.role === 'owner' || member.role === 'admin',
  );
  const error = (field: CompetitionField) =>
    fields.has(field) ? t(`clubManage.competitionWizard.fieldErrors.${field}`) : undefined;

  return (
    <Screen
      underHeader
      footer={
        finished ? null : (
          <Button
            disabled={busy}
            onPress={() => void run(null, 'clubManage.competitionWizard.saved')}
          >
            {busy
              ? t('clubManage.competitionWizard.saving')
              : t('clubManage.competitionWizard.save')}
          </Button>
        )
      }
    >
      <Stack.Screen options={{ title: competition.title }} />
      <Text style={styles.kind}>
        {t(`clubManage.competitionWizard.status.${competition.status}`)}
      </Text>
      {notice ? <FormMessage tone={notice.tone}>{notice.text}</FormMessage> : null}
      {locked ? (
        <Text style={styles.note}>{t('clubManage.competitionWizard.lockedNote')}</Text>
      ) : null}
      {finished ? (
        <Text style={styles.note}>{t('clubManage.competitionWizard.finishedNote')}</Text>
      ) : null}

      <TextField
        label={t('clubManage.competitionWizard.fields.title')}
        error={error('title')}
        value={values.title}
        onChangeText={(text) => set('title', text)}
        maxLength={COMPETITION_TITLE_MAX}
        editable={!finished}
      />
      <TextField
        label={t('clubManage.competitionWizard.fields.description')}
        hint={t('clubManage.competitionWizard.fields.descriptionHint')}
        error={error('description')}
        value={values.description}
        onChangeText={(text) => set('description', text)}
        maxLength={COMPETITION_DESCRIPTION_MAX}
        multiline
        editable={!finished}
      />
      <TextField
        label={t('clubManage.competitionWizard.fields.rules')}
        hint={t('clubManage.competitionWizard.fields.rulesHint')}
        error={error('rules')}
        value={values.rules}
        onChangeText={(text) => set('rules', text)}
        multiline
        editable={!finished}
      />
      <TextField
        label={t('clubManage.competitionWizard.fields.prizes')}
        hint={t('clubManage.competitionWizard.fields.prizesHint')}
        error={error('prizes')}
        value={values.prizes}
        onChangeText={(text) => set('prizes', text)}
        maxLength={COMPETITION_PRIZES_MAX}
        editable={!finished}
      />

      <View style={styles.group}>
        <Text style={styles.heading}>{t('clubManage.competitionWizard.fields.timezone')}</Text>
        {(['startsAt', 'submissionDeadline', 'resultsAt'] as const).map((field) => (
          <TextField
            key={field}
            label={t(
              field === 'startsAt'
                ? 'clubManage.competitionWizard.fields.startsAt'
                : field === 'submissionDeadline'
                  ? 'clubManage.competitionWizard.fields.deadline'
                  : 'clubManage.competitionWizard.fields.resultsAt',
            )}
            hint={t('clubManage.competitionWizard.dateHint')}
            error={error(field)}
            value={values[field]}
            onChangeText={(text) => set(field, text)}
            keyboardType="numbers-and-punctuation"
            editable={!finished}
          />
        ))}
      </View>

      <View style={styles.group}>
        <Text style={styles.label}>{t('clubManage.competitionWizard.fields.eligibility')}</Text>
        <View accessibilityRole="radiogroup" style={styles.chips}>
          {COMPETITION_ELIGIBILITIES.map((item) => (
            <Chip
              key={item}
              label={t(`clubManage.competitionWizard.fields.eligibilityOptions.${item}`)}
              selected={values.eligibility === item}
              onPress={() => !finished && set('eligibility', item)}
            />
          ))}
        </View>
      </View>

      <View style={styles.group}>
        <Text style={styles.label}>{t('clubManage.competitionWizard.fields.media')}</Text>
        {error('allowedMedia') ? <Text style={styles.error}>{error('allowedMedia')}</Text> : null}
        <Checkbox
          accessibilityLabel={t('clubManage.competitionWizard.fields.anyMedium')}
          checked={values.allowedMedia === null}
          onChange={(checked) => !finished && set('allowedMedia', checked ? null : [])}
        >
          {t('clubManage.competitionWizard.fields.anyMedium')}
        </Checkbox>
        {values.allowedMedia !== null ? (
          <View style={styles.chips}>
            {MEDIUMS.map((medium) => {
              const chosen = values.allowedMedia?.includes(medium) ?? false;
              return (
                <Chip
                  key={medium}
                  label={t(`art.medium.${medium}`)}
                  selected={chosen}
                  onPress={() =>
                    !finished &&
                    set(
                      'allowedMedia',
                      chosen
                        ? (values.allowedMedia ?? []).filter((item) => item !== medium)
                        : [...(values.allowedMedia ?? []), medium],
                    )
                  }
                />
              );
            })}
          </View>
        ) : null}
      </View>

      <View style={styles.group}>
        <Text style={styles.label}>{t('clubManage.competitionWizard.fields.perUser')}</Text>
        <View accessibilityRole="radiogroup" style={styles.chips}>
          {Array.from({ length: COMPETITION_ENTRIES_PER_USER_MAX }, (_, index) => index + 1).map(
            (count) => (
              <Chip
                key={count}
                label={String(count)}
                selected={values.maxEntriesPerUser === count}
                onPress={() => !finished && set('maxEntriesPerUser', count)}
              />
            ),
          )}
        </View>
      </View>

      <View style={styles.group}>
        <Text style={styles.label}>
          {t('clubManage.competitionWizard.fields.entriesVisibility')}
        </Text>
        <View accessibilityRole="radiogroup" style={styles.chips}>
          {COMPETITION_ENTRIES_VISIBILITIES.map((item) => (
            <Chip
              key={item}
              label={t(`clubManage.competitionWizard.fields.visibilityOptions.${item}`)}
              selected={values.entriesVisibility === item}
              onPress={() => !finished && set('entriesVisibility', item)}
            />
          ))}
        </View>
      </View>

      <Checkbox
        accessibilityLabel={t('clubManage.competitionWizard.fields.adminsCanEnter')}
        checked={values.adminsCanEnter}
        onChange={(checked) => !finished && set('adminsCanEnter', checked)}
      >
        {t('clubManage.competitionWizard.fields.adminsCanEnter')}
      </Checkbox>

      <View style={styles.group}>
        <Text style={styles.label}>{t('clubManage.competitionWizard.fields.judges')}</Text>
        <Text style={styles.hint}>{t('clubManage.competitionWizard.fields.judgesHint')}</Text>
        {error('judges') ? <Text style={styles.error}>{error('judges')}</Text> : null}
        {admins.data && judgeOptions.length === 0 ? (
          <Text style={styles.hint}>{t('clubManage.competitionWizard.noJudgesYet')}</Text>
        ) : null}
        <View style={styles.chips}>
          {judgeOptions.map((member) => {
            const chosen = values.judges.includes(member.userId);
            return (
              <Chip
                key={member.userId}
                label={`${member.firstName} ${member.lastName}`}
                selected={chosen}
                onPress={() => {
                  if (finished) return;
                  if (!chosen && values.judges.length >= COMPETITION_JUDGES_MAX) return;
                  set(
                    'judges',
                    chosen
                      ? values.judges.filter((id) => id !== member.userId)
                      : [...values.judges, member.userId],
                  );
                }}
              />
            );
          })}
        </View>
      </View>

      <View style={styles.group}>
        <Text style={styles.label}>{t('clubManage.competitionWizard.cover.label')}</Text>
        {competition.coverUrl ? (
          <Image
            source={{ uri: competition.coverUrl }}
            contentFit="cover"
            accessibilityLabel={t('clubManage.competitionWizard.cover.previewAlt')}
            accessibilityIgnoresInvertColors
            style={styles.cover}
          />
        ) : null}
        <Text style={styles.hint}>{t('clubManage.competitionWizard.cover.hint')}</Text>
        {!finished ? (
          <View style={styles.buttons}>
            <Button variant="link" disabled={busy} onPress={() => void changeCover()}>
              {competition.coverUrl
                ? t('clubManage.competitionWizard.cover.change')
                : t('clubManage.competitionWizard.cover.choose')}
            </Button>
            {competition.coverUrl ? (
              <Button
                variant="link"
                disabled={busy}
                onPress={() =>
                  void run(
                    () =>
                      api.competitions[':id'].$patch({
                        ...param,
                        json: { expectedUpdatedAt: competition.updatedAt, cover: null },
                      }),
                    null,
                  )
                }
              >
                {t('clubManage.competitionWizard.cover.remove')}
              </Button>
            ) : null}
          </View>
        ) : null}
      </View>

      <View style={styles.group}>
        {competition.status === 'draft' ? (
          <Button
            variant="outline"
            disabled={busy}
            onPress={() =>
              void run(
                () => api.competitions[':id'].publish.$post(param),
                'clubManage.competitionWizard.published',
              )
            }
          >
            {busy
              ? t('clubManage.competitionWizard.publishing')
              : t('clubManage.competitionWizard.publish')}
          </Button>
        ) : null}
        {competition.status !== 'draft' ? (
          <Button
            variant="link"
            onPress={() =>
              router.push({ pathname: '/yarismalar/[slug]', params: { slug: competition.slug } })
            }
          >
            {t('clubManage.competitionWizard.view')}
          </Button>
        ) : null}
        {['judging', 'results'].includes(competition.phase) ? (
          <Button
            variant="link"
            onPress={() =>
              router.push({
                pathname: '/kulupler/yonetim/juri/[id]',
                params: { id: competition.id },
              })
            }
          >
            {t('clubManage.competitionWizard.jury')}
          </Button>
        ) : null}
        {locked ? (
          <Button
            variant="link"
            disabled={busy}
            onPress={() =>
              confirm(
                t('clubManage.competitionWizard.cancel'),
                t('clubManage.competitionWizard.cancelConfirm'),
                t('clubManage.competitionWizard.cancel'),
                () => void run(() => api.competitions[':id'].cancel.$post(param), null),
              )
            }
          >
            {t('clubManage.competitionWizard.cancel')}
          </Button>
        ) : null}
        {competition.status === 'draft' ? (
          <Button
            variant="link"
            disabled={busy}
            onPress={() =>
              confirm(
                t('clubManage.competitionWizard.delete'),
                t('clubManage.competitionWizard.deleteConfirm'),
                t('clubManage.competitionWizard.delete'),
                () =>
                  void run(
                    () => api.competitions[':id'].$delete(param),
                    null,
                    () => router.back(),
                  ),
              )
            }
          >
            {t('clubManage.competitionWizard.delete')}
          </Button>
        ) : null}
      </View>
    </Screen>
  );
}

/** Yarışmayı düzenle (ROADMAP 8.7): the web's four-step wizard on one page. */
export default function CompetitionEditorScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const competition = useManagedCompetition(id);

  if (competition.data) return <Editor key={competition.data.id} initial={competition.data} />;
  return (
    <Screen underHeader>
      <Stack.Screen options={{ title: t('clubManage.manageCompetitions.title') }} />
      {competition.data === null ? (
        <EmptyState>{t('competitions.page.notFound')}</EmptyState>
      ) : competition.isError ? (
        <LoadError onRetry={() => void competition.refetch()} />
      ) : (
        <Skeleton rows={3} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing[1] },
  heading: {
    ...type('label'),
    color: colors.grafit,
    paddingBottom: spacing[1],
    borderBottomWidth: 1,
    borderColor: lines.cetvel,
  },
  kind: { ...type('meta'), color: colors.okr },
  label: { ...type('label'), color: colors.payne },
  hint: { ...type('small'), color: colors.grafit },
  error: { ...type('small'), color: colors.alizarin },
  note: {
    ...type('body'),
    color: colors.payne,
    backgroundColor: colors.gesso,
    padding: spacing[2],
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[1] },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] },
  cover: { width: '100%', aspectRatio: 16 / 10 },
});
