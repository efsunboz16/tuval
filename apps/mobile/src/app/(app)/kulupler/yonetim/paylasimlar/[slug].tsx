import { CLUB_POST_TYPES, POST_TITLE_MAX, type ClubPostType } from '@tuval/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { FormMessage, TextField } from '@/components/form';
import { Screen } from '@/components/screen';
import { EmptyState, LoadError, Skeleton } from '@/components/states';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/dates';
import { refreshClubManagement, useManagedPosts } from '@/lib/queries';
import { makeStyles, spacing, type } from '@/theme';

/**
 * Paylaşımlar (ROADMAP 8.7), the web's /yonetim/paylasimlar: start a draft with its type
 * and title, then write it in the editor; every post of the club, last changed first.
 */
export default function ManagePostsScreen() {
  const styles = useStyles();

  const { slug } = useLocalSearchParams<{ slug: string }>();
  const posts = useManagedPosts(slug);
  const [kind, setKind] = useState<ClubPostType>('news');
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function start() {
    if (title.trim() === '') {
      setError(t('clubManage.managePosts.form.titleRequired'));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await api.clubs[':slug'].posts.$post({
        param: { slug },
        json: { type: kind, title: title.trim() },
      });
      const status: number = res.status;
      if (status === 201) {
        const post = (await res.json()) as { id: string };
        setTitle('');
        await refreshClubManagement();
        router.push({ pathname: '/kulupler/yonetim/paylasim/[id]', params: { id: post.id } });
        return;
      }
      setError(
        t(
          status === 429
            ? 'clubManage.managePosts.errors.tooMany'
            : 'clubManage.managePosts.errors.generic',
        ),
      );
    } catch {
      setError(t('clubManage.managePosts.errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  const items = posts.data?.items ?? [];

  return (
    <Screen underHeader>
      <Stack.Screen options={{ title: t('clubManage.managePosts.title') }} />
      <Text style={styles.body}>{t('clubManage.managePosts.intro')}</Text>

      <View style={styles.section}>
        <Text style={styles.heading} accessibilityRole="header">
          {t('clubManage.managePosts.create')}
        </Text>
        {error ? <FormMessage tone="error">{error}</FormMessage> : null}
        <Text style={styles.label}>{t('clubManage.managePosts.form.type')}</Text>
        <View accessibilityRole="radiogroup" style={styles.chips}>
          {CLUB_POST_TYPES.map((item) => (
            <Chip
              key={item}
              label={t(`magazine.types.${item}`)}
              selected={kind === item}
              onPress={() => setKind(item)}
            />
          ))}
        </View>
        <Text style={styles.hint}>{t(`clubManage.managePosts.form.typeHint.${kind}`)}</Text>
        <TextField
          label={t('clubManage.managePosts.form.title')}
          value={title}
          onChangeText={setTitle}
          maxLength={POST_TITLE_MAX}
        />
        <Button disabled={busy} onPress={() => void start()}>
          {busy
            ? t('clubManage.managePosts.form.starting')
            : t('clubManage.managePosts.form.start')}
        </Button>
      </View>

      <View style={styles.section}>
        <Text style={styles.heading} accessibilityRole="header">
          {t('clubManage.managePosts.list.title')}
        </Text>
        {posts.data ? (
          items.length === 0 ? (
            <EmptyState>{t('clubManage.managePosts.list.empty')}</EmptyState>
          ) : (
            items.map((post) => {
              const when =
                post.status === 'scheduled' && post.publishAt
                  ? t('clubManage.managePosts.list.publishAt', {
                      date: formatDateTime(post.publishAt),
                    })
                  : post.status === 'published' && post.publishedAt
                    ? t('clubManage.managePosts.list.publishedAt', {
                        date: formatDateTime(post.publishedAt),
                      })
                    : t('clubManage.managePosts.list.updated', {
                        date: formatDateTime(post.updatedAt),
                      });
              return (
                <Pressable
                  key={post.id}
                  accessibilityRole="link"
                  accessibilityLabel={t('clubManage.managePosts.list.editName', {
                    title: post.title,
                  })}
                  onPress={() =>
                    router.push({
                      pathname: '/kulupler/yonetim/paylasim/[id]',
                      params: { id: post.id },
                    })
                  }
                  style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                >
                  <Text style={styles.kind}>
                    {[
                      t(`magazine.types.${post.type}`),
                      t(`clubManage.managePosts.status.${post.status}`),
                      post.visibility === 'members'
                        ? t('clubManage.managePosts.list.membersOnly')
                        : null,
                      post.pinnedUntil ? t('clubManage.managePosts.list.pinned') : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                  <Text style={styles.title}>{post.title}</Text>
                  <Text style={styles.meta}>{when}</Text>
                </Pressable>
              );
            })
          )
        ) : posts.isError ? (
          <LoadError onRetry={() => void posts.refetch()} />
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
  row: { gap: 2, paddingVertical: spacing[2], borderBottomWidth: 1, borderColor: c.cetvel },
  kind: { ...type('meta'), color: c.muted },
  title: { ...type('title'), fontSize: 18, color: c.text },
  meta: { ...type('small'), color: c.muted },
  pressed: { opacity: 0.7 },
}));
