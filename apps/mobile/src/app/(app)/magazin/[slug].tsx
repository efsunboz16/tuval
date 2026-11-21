import { POST_COVER_SIZE, type PostDetail } from '@tuval/shared';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { PostBody } from '@/components/post/post-body';
import { postSource } from '@/components/post/post-row';
import { EmptyState, LoadError, OfflineNote, Skeleton } from '@/components/states';
import { t } from '@/i18n';
import { formatDateTime, formatDay } from '@/lib/dates';
import { artworkHref } from '@/lib/navigation';
import { usePost } from '@/lib/queries';
import { colors, lines, spacing, type } from '@/theme';

const GUTTER = spacing[3];

/** A magazine post: cover, Newsreader headline, the body drawn natively, event details. */
export default function PostScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const post = usePost(slug);

  return (
    <ScrollView
      style={styles.page}
      refreshControl={
        <RefreshControl refreshing={post.isRefetching} onRefresh={() => void post.refetch()} />
      }
    >
      {post.data ? (
        <>
          {post.isError ? (
            <View style={styles.pad}>
              <OfflineNote />
            </View>
          ) : null}
          <Article post={post.data} />
        </>
      ) : post.data === null ? (
        <View style={styles.pad}>
          <EmptyState>{t('common.notFound')}</EmptyState>
        </View>
      ) : post.isError ? (
        <View style={styles.pad}>
          <LoadError onRetry={() => void post.refetch()} />
        </View>
      ) : (
        <View style={styles.pad}>
          <Skeleton />
        </View>
      )}
    </ScrollView>
  );
}

function Article({ post }: { post: PostDetail }) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  return (
    <>
      <Stack.Screen options={{ title: t(`magazine.types.${post.type}`) }} />
      {post.coverUrl ? (
        <Image
          source={{ uri: post.coverUrl }}
          contentFit="cover"
          cachePolicy="disk"
          accessibilityIgnoresInvertColors
          style={{ width, height: width / (POST_COVER_SIZE.width / POST_COVER_SIZE.height) }}
        />
      ) : null}
      <View style={styles.pad}>
        <Text style={styles.kind}>{t(`magazine.types.${post.type}`)}</Text>
        <Text style={styles.title} accessibilityRole="header">
          {post.title}
        </Text>
        {post.excerpt ? <Text style={styles.excerpt}>{post.excerpt}</Text> : null}
        <Text style={styles.meta}>
          {[
            postSource(post),
            post.author ? `${post.author.firstName} ${post.author.lastName}`.trim() : null,
            formatDay(post.publishedAt),
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>

        {post.event ? (
          <View style={styles.event}>
            <Text style={styles.eventTitle}>{t('magazine.event.label')}</Text>
            <Text style={styles.body}>
              {t('magazine.event.when')}: {formatDateTime(post.event.startsAt)}
              {post.event.endsAt ? ` – ${formatDateTime(post.event.endsAt)}` : ''}
            </Text>
            {post.event.location ? (
              <Text style={styles.body}>
                {t('magazine.event.where')}: {post.event.location}
              </Text>
            ) : null}
          </View>
        ) : null}

        <PostBody
          html={post.contentHtml}
          artworks={post.artworks}
          width={width - GUTTER * 2}
          onOpenArtwork={(artwork) => router.push(artworkHref(artwork))}
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.titanyum },
  pad: { padding: GUTTER, gap: spacing[2], paddingBottom: spacing[6] },
  kind: { ...type('meta'), color: colors.grafit },
  title: { ...type('headline'), fontSize: 36, lineHeight: 40, color: colors.payne },
  excerpt: { ...type('title'), fontWeight: '400', color: colors.payne },
  meta: { ...type('small'), color: colors.grafit },
  event: {
    gap: spacing[0],
    paddingVertical: spacing[2],
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: lines.cetvel,
  },
  eventTitle: { ...type('label'), color: colors.payne },
  body: { ...type('body'), color: colors.payne },
});
