import {
  CLUB_POST_TYPES,
  POST_EVENT_LOCATION_MAX,
  POST_EXCERPT_MAX,
  POST_PIN_DAYS,
  POST_TITLE_MAX,
  POST_VISIBILITIES,
  type ClubPostType,
  type ManagedPost,
  type PostVisibility,
  type UpdatePostInput,
} from '@tuval/shared';
import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { FormMessage, TextField } from '@/components/form';
import { Screen } from '@/components/screen';
import { EmptyState, LoadError, Skeleton } from '@/components/states';
import { formatDateInput, parseDateInput } from '@/features/clubs/date-input';
import { docToText, textToDoc } from '@/features/clubs/post-text';
import { pickImage, uploadImage } from '@/features/manage/image-upload';
import { t, type MessageKey } from '@/i18n';
import { api, errorCodeOf } from '@/lib/api';
import { formatDateTime } from '@/lib/dates';
import { queryClient } from '@/lib/query';
import { refreshClubManagement, useManagedPost } from '@/lib/queries';
import { colors, lines, spacing, type } from '@/theme';

type Notice = { tone: 'success' | 'error'; text: string } | null;

interface Values {
  type: ManagedPost['type'];
  title: string;
  excerpt: string;
  /** null: the text is richer than plain text; the web edits it. */
  text: string | null;
  visibility: PostVisibility;
  eventStart: string;
  eventEnd: string;
  location: string;
}

function valuesOf(post: ManagedPost): Values {
  return {
    type: post.type,
    title: post.title,
    excerpt: post.excerpt ?? '',
    text: docToText(post.content),
    visibility: post.visibility,
    eventStart: formatDateInput(post.event?.startsAt ?? null),
    eventEnd: formatDateInput(post.event?.endsAt ?? null),
    location: post.event?.location ?? '',
  };
}

type Field = 'title' | 'eventStart' | 'eventEnd';

/** The changes to send, or the fields to fix first. */
function patchOf(
  post: ManagedPost,
  values: Values,
): { ok: true; patch: UpdatePostInput | null } | { ok: false; fields: Field[] } {
  const before = valuesOf(post);
  const fields: Field[] = [];
  if (values.title.trim() === '') fields.push('title');
  const patch: UpdatePostInput = { expectedUpdatedAt: post.updatedAt };
  if (values.type !== before.type && values.type !== 'competition' && values.type !== 'results') {
    patch.type = values.type;
  }
  if (values.title.trim() !== before.title) patch.title = values.title.trim();
  if (values.excerpt.trim() !== before.excerpt) patch.excerpt = values.excerpt.trim() || null;
  if (values.text !== null && values.text !== before.text) {
    patch.content = textToDoc(values.text);
  }
  if (values.visibility !== before.visibility) patch.visibility = values.visibility;

  if (values.type === 'event') {
    const eventChanged =
      values.eventStart !== before.eventStart ||
      values.eventEnd !== before.eventEnd ||
      values.location !== before.location ||
      before.type !== 'event';
    if (eventChanged && values.eventStart.trim() !== '') {
      const startsAt = parseDateInput(values.eventStart);
      const endsAt = values.eventEnd.trim() === '' ? null : parseDateInput(values.eventEnd);
      if (!startsAt) fields.push('eventStart');
      if (values.eventEnd.trim() !== '' && (!endsAt || (startsAt && endsAt < startsAt))) {
        fields.push('eventEnd');
      }
      if (startsAt && !fields.includes('eventEnd')) {
        patch.event = { startsAt, endsAt, location: values.location.trim() || null };
      }
    } else if (eventChanged && values.eventStart.trim() === '' && post.event) {
      patch.event = null;
    }
  } else if (post.event) {
    patch.event = null;
  }

  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, patch: Object.keys(patch).length > 1 ? patch : null };
}

const ERRORS: Record<string, MessageKey> = {
  POST_INCOMPLETE: 'clubManage.postEditor.publishing.errors.incomplete',
  POST_SCHEDULE_INVALID: 'clubManage.postEditor.publishing.errors.schedule',
  CONFLICT: 'clubManage.postEditor.conflict',
};

function Editor({ initial }: { initial: ManagedPost }) {
  const [post, setPost] = useState(initial);
  const [values, setValues] = useState<Values>(() => valuesOf(initial));
  const [fields, setFields] = useState<ReadonlySet<Field>>(new Set());
  const [publishAt, setPublishAt] = useState('');
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Values>(key: K, value: Values[K]) =>
    setValues((current) => ({ ...current, [key]: value }));
  const handWritten = post.type !== 'competition' && post.type !== 'results';

  /** A post the server answered with: it becomes the version the form edits. */
  function accept(next: ManagedPost, keepValues = true) {
    setPost(next);
    queryClient.setQueryData(['club-manage-post', next.id], next);
    if (!keepValues) setValues(valuesOf(next));
  }

  async function failure(res: { status: number; json(): Promise<unknown> }, fallback: MessageKey) {
    const code = await errorCodeOf(res);
    const known = code ? ERRORS[code] : undefined;
    const key: MessageKey =
      known ?? (res.status === 429 ? 'clubManage.postEditor.publishing.errors.tooMany' : fallback);
    setNotice({ tone: 'error', text: t(key) });
  }

  /** Saves the form; true when there was nothing to save or it saved. */
  async function save(): Promise<boolean> {
    const result = patchOf(post, values);
    if (!result.ok) {
      setFields(new Set(result.fields));
      setNotice({ tone: 'error', text: t('clubManage.postEditor.save.invalid') });
      return false;
    }
    setFields(new Set());
    if (!result.patch) return true;
    const res = await api.posts[':id'].$patch({ param: { id: post.id }, json: result.patch });
    const status: number = res.status;
    if (status !== 200) {
      await failure(res, 'clubManage.postEditor.save.error');
      return false;
    }
    accept((await res.json()) as ManagedPost, false);
    return true;
  }

  async function run(
    action: () => Promise<{ status: number; json(): Promise<unknown> } | null>,
    done?: MessageKey,
  ) {
    setBusy(true);
    setNotice(null);
    try {
      if (!(await save())) return;
      const res = await action();
      if (res) {
        const status: number = res.status;
        if (status !== 200) {
          await failure(res, 'clubManage.postEditor.publishing.errors.generic');
          return;
        }
        accept((await res.json()) as ManagedPost, false);
      }
      if (done) setNotice({ tone: 'success', text: t(done) });
      await refreshClubManagement();
    } catch {
      setNotice({ tone: 'error', text: t('clubManage.postEditor.publishing.errors.generic') });
    } finally {
      setBusy(false);
    }
  }

  const param = { param: { id: post.id } };

  function schedule() {
    const at = parseDateInput(publishAt);
    if (!at) {
      setNotice({ tone: 'error', text: t('clubManage.postEditor.dateInvalid') });
      return;
    }
    void run(() => api.posts[':id'].schedule.$post({ ...param, json: { publishAt: at } }));
  }

  async function changeCover() {
    const uri = await pickImage([16, 10]);
    if (!uri) return;
    setBusy(true);
    setNotice(null);
    try {
      await uploadImage(uri, {
        ticket: ({ mime, bytes }) =>
          api.posts[':id'].media['upload-url'].$post({
            ...param,
            json: { purpose: 'cover', mime, bytes },
          }),
        complete: (key) =>
          api.posts[':id'].media.complete.$post({ ...param, json: { purpose: 'cover', key } }),
      });
      const fresh = await api.posts[':id'].edit.$get(param);
      if (fresh.status === 200) accept(await fresh.json());
      await refreshClubManagement();
    } catch {
      setNotice({ tone: 'error', text: t('clubManage.postEditor.cover.errors.failed') });
    } finally {
      setBusy(false);
    }
  }

  function confirmDelete() {
    Alert.alert(
      t('clubManage.postEditor.publishing.delete'),
      t('clubManage.postEditor.publishing.deleteConfirm'),
      [
        { text: t('clubManage.postEditor.publishing.cancel'), style: 'cancel' },
        {
          text: t('clubManage.postEditor.publishing.delete'),
          style: 'destructive',
          onPress: () =>
            void (async () => {
              setBusy(true);
              try {
                const res = await api.posts[':id'].$delete(param);
                if (res.ok || res.status === 404) {
                  await refreshClubManagement();
                  router.back();
                  return;
                }
                setNotice({
                  tone: 'error',
                  text: t('clubManage.postEditor.publishing.errors.generic'),
                });
              } catch {
                setNotice({
                  tone: 'error',
                  text: t('clubManage.postEditor.publishing.errors.generic'),
                });
              } finally {
                setBusy(false);
              }
            })(),
        },
      ],
    );
  }

  const state =
    post.status === 'scheduled' && post.publishAt
      ? t('clubManage.postEditor.publishing.state.scheduled', {
          date: formatDateTime(post.publishAt),
        })
      : post.status === 'published' && post.publishedAt
        ? t('clubManage.postEditor.publishing.state.published', {
            date: formatDateTime(post.publishedAt),
          })
        : t('clubManage.postEditor.publishing.state.draft');

  return (
    <Screen
      underHeader
      footer={
        <Button
          disabled={busy}
          onPress={() => void run(() => Promise.resolve(null), 'clubManage.postEditor.savedNote')}
        >
          {busy ? t('clubManage.postEditor.save.saving') : t('clubManage.postEditor.saveButton')}
        </Button>
      }
    >
      <Stack.Screen options={{ title: t('clubManage.postEditor.title') }} />
      {notice ? <FormMessage tone={notice.tone}>{notice.text}</FormMessage> : null}

      {handWritten ? (
        <View style={styles.group}>
          <Text style={styles.label}>{t('clubManage.postEditor.type')}</Text>
          <View accessibilityRole="radiogroup" style={styles.chips}>
            {CLUB_POST_TYPES.map((item: ClubPostType) => (
              <Chip
                key={item}
                label={t(`magazine.types.${item}`)}
                selected={values.type === item}
                onPress={() => set('type', item)}
              />
            ))}
          </View>
        </View>
      ) : null}
      <TextField
        label={t('clubManage.postEditor.postTitle')}
        error={fields.has('title') ? t('clubManage.postEditor.titleRequired') : undefined}
        value={values.title}
        onChangeText={(text) => set('title', text)}
        maxLength={POST_TITLE_MAX}
      />
      <TextField
        label={t('clubManage.postEditor.excerpt')}
        hint={t('clubManage.postEditor.excerptHint', {
          count: values.excerpt.length,
          max: POST_EXCERPT_MAX,
        })}
        value={values.excerpt}
        onChangeText={(text) => set('excerpt', text)}
        maxLength={POST_EXCERPT_MAX}
        multiline
      />
      {values.text !== null ? (
        <TextField
          label={t('clubManage.postEditor.content')}
          hint={t('clubManage.postEditor.textOnly')}
          value={values.text}
          onChangeText={(text) => set('text', text)}
          multiline
        />
      ) : (
        <View style={styles.group}>
          <Text style={styles.label}>{t('clubManage.postEditor.content')}</Text>
          <Text style={styles.note}>{t('clubManage.postEditor.richText')}</Text>
        </View>
      )}

      {values.type === 'event' ? (
        <View style={styles.group}>
          <Text style={styles.heading} accessibilityRole="header">
            {t('clubManage.postEditor.event.title')}
          </Text>
          <TextField
            label={t('clubManage.postEditor.event.startsAt')}
            hint={t('clubManage.postEditor.dateHint')}
            error={fields.has('eventStart') ? t('clubManage.postEditor.dateInvalid') : undefined}
            value={values.eventStart}
            onChangeText={(text) => set('eventStart', text)}
            keyboardType="numbers-and-punctuation"
          />
          <TextField
            label={t('clubManage.postEditor.event.endsAt')}
            error={
              fields.has('eventEnd') ? t('clubManage.postEditor.event.endsBeforeStart') : undefined
            }
            value={values.eventEnd}
            onChangeText={(text) => set('eventEnd', text)}
            keyboardType="numbers-and-punctuation"
          />
          <TextField
            label={t('clubManage.postEditor.event.location')}
            value={values.location}
            onChangeText={(text) => set('location', text)}
            maxLength={POST_EVENT_LOCATION_MAX}
          />
        </View>
      ) : null}

      <View style={styles.group}>
        <Text style={styles.label}>{t('clubManage.postEditor.visibility.title')}</Text>
        <View accessibilityRole="radiogroup" style={styles.chips}>
          {POST_VISIBILITIES.map((item) => (
            <Chip
              key={item}
              label={t(`clubManage.postEditor.visibility.${item}`)}
              selected={values.visibility === item}
              onPress={() => set('visibility', item)}
            />
          ))}
        </View>
        <Text style={styles.hint}>
          {t(`clubManage.postEditor.visibility.${values.visibility}Hint`)}
        </Text>
      </View>

      <View style={styles.group}>
        <Text style={styles.label}>{t('clubManage.postEditor.cover.label')}</Text>
        {post.coverUrl ? (
          <Image
            source={{ uri: post.coverUrl }}
            contentFit="cover"
            accessibilityLabel={t('clubManage.postEditor.cover.previewAlt')}
            accessibilityIgnoresInvertColors
            style={styles.cover}
          />
        ) : null}
        <Text style={styles.hint}>{t('clubManage.postEditor.cover.hint')}</Text>
        <View style={styles.buttons}>
          <Button variant="link" disabled={busy} onPress={() => void changeCover()}>
            {post.coverUrl
              ? t('clubManage.postEditor.cover.change')
              : t('clubManage.postEditor.cover.choose')}
          </Button>
          {post.coverUrl ? (
            <Button
              variant="link"
              disabled={busy}
              onPress={() =>
                void run(() =>
                  api.posts[':id'].$patch({
                    ...param,
                    json: { expectedUpdatedAt: post.updatedAt, cover: null },
                  }),
                )
              }
            >
              {t('clubManage.postEditor.cover.remove')}
            </Button>
          ) : null}
        </View>
      </View>

      <View style={styles.group}>
        <Text style={styles.heading} accessibilityRole="header">
          {t('clubManage.postEditor.publishing.title')}
        </Text>
        <Text style={styles.body}>{state}</Text>
        {post.status === 'published' ? (
          <Text style={styles.hint}>
            {post.visibility === 'members'
              ? t('clubManage.postEditor.publishing.liveMembers')
              : t('clubManage.postEditor.publishing.livePublic')}
          </Text>
        ) : null}
        {post.status !== 'published' ? (
          <Button
            variant="outline"
            disabled={busy}
            onPress={() => void run(() => api.posts[':id'].publish.$post(param))}
          >
            {t('clubManage.postEditor.publishing.publishNow')}
          </Button>
        ) : null}
        {post.status !== 'published' ? (
          <>
            <TextField
              label={t('clubManage.postEditor.publishing.publishAt')}
              hint={t('clubManage.postEditor.publishing.publishAtHint')}
              value={publishAt}
              onChangeText={setPublishAt}
              keyboardType="numbers-and-punctuation"
            />
            <Button variant="outline" disabled={busy} onPress={schedule}>
              {post.status === 'scheduled'
                ? t('clubManage.postEditor.publishing.reschedule')
                : t('clubManage.postEditor.publishing.schedule')}
            </Button>
          </>
        ) : null}
        {post.status !== 'draft' ? (
          <Button
            variant="link"
            disabled={busy}
            onPress={() => void run(() => api.posts[':id'].unpublish.$post(param))}
          >
            {post.status === 'scheduled'
              ? t('clubManage.postEditor.publishing.cancelSchedule')
              : t('clubManage.postEditor.publishing.unpublish')}
          </Button>
        ) : null}
        {post.status === 'published' ? (
          <View style={styles.group}>
            <Text style={styles.label}>{t('clubManage.postEditor.publishing.pin.title')}</Text>
            <Text style={styles.hint}>
              {post.pinnedUntil
                ? t('clubManage.postEditor.publishing.pin.until', {
                    date: formatDateTime(post.pinnedUntil),
                  })
                : t('clubManage.postEditor.publishing.pin.none')}
            </Text>
            <View style={styles.buttons}>
              {POST_PIN_DAYS.map((days) => (
                <Button
                  key={days}
                  variant="link"
                  disabled={busy}
                  onPress={() =>
                    void run(() => api.posts[':id'].pin.$post({ ...param, json: { days } }))
                  }
                >
                  {t('clubManage.postEditor.publishing.pin.days', { days })}
                </Button>
              ))}
              {post.pinnedUntil ? (
                <Button
                  variant="link"
                  disabled={busy}
                  onPress={() =>
                    void run(() => api.posts[':id'].pin.$post({ ...param, json: { days: null } }))
                  }
                >
                  {t('clubManage.postEditor.publishing.pin.lift')}
                </Button>
              ) : null}
            </View>
          </View>
        ) : null}
        {post.status === 'published' ? (
          <Button
            variant="link"
            onPress={() =>
              router.push({ pathname: '/magazin/[slug]', params: { slug: post.slug } })
            }
          >
            {t('clubManage.postEditor.view')}
          </Button>
        ) : null}
        <Button variant="link" disabled={busy} onPress={confirmDelete}>
          {t('clubManage.postEditor.publishing.delete')}
        </Button>
      </View>
      <View style={styles.rule} />
    </Screen>
  );
}

/** Paylaşımı düzenle (ROADMAP 8.7): the web's post editor, for a phone keyboard. */
export default function PostEditorScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const post = useManagedPost(id);

  if (post.data) return <Editor key={post.data.id} initial={post.data} />;
  return (
    <Screen underHeader>
      <Stack.Screen options={{ title: t('clubManage.postEditor.title') }} />
      {post.data === null ? (
        <EmptyState>{t('clubManage.managePosts.errors.generic')}</EmptyState>
      ) : post.isError ? (
        <LoadError onRetry={() => void post.refetch()} />
      ) : (
        <Skeleton rows={3} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing[1] },
  heading: {
    ...type('h3'),
    color: colors.payne,
    paddingBottom: spacing[1],
    borderBottomWidth: 1,
    borderColor: lines.cetvel,
  },
  label: { ...type('label'), color: colors.payne },
  body: { ...type('body'), color: colors.payne },
  note: {
    ...type('body'),
    color: colors.grafit,
    backgroundColor: colors.gesso,
    padding: spacing[2],
  },
  hint: { ...type('small'), color: colors.grafit },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[1] },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] },
  cover: { width: '100%', aspectRatio: 16 / 10 },
  rule: { height: spacing[2] },
});
