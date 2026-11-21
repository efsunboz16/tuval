import { BRAND, POST_COVER_SIZE, type PostSummary } from '@tuval/shared';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { t } from '@/i18n';
import { formatDay } from '@/lib/dates';
import { colors, lines, spacing, type } from '@/theme';

/** Who published it: the club, or the platform's editorial desk. */
export function postSource(post: PostSummary): string {
  return post.club?.name ?? t('magazine.editorial', { brand: BRAND.name });
}

/** A post in a list (DESIGN.md §5.3, ruled rows): type, title, source and date, a small cover. */
export function PostRow({ post, lead = false }: { post: PostSummary; lead?: boolean }) {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push({ pathname: '/magazin/[slug]', params: { slug: post.slug } })}
      style={({ pressed }) => [styles.row, lead && styles.leadRow, pressed && styles.pressed]}
    >
      {lead && post.coverUrl ? (
        <Image
          source={{ uri: post.coverUrl }}
          contentFit="cover"
          cachePolicy="disk"
          accessibilityIgnoresInvertColors
          style={styles.leadCover}
        />
      ) : null}
      <View style={styles.text}>
        <Text style={styles.kind}>{t(`magazine.types.${post.type}`)}</Text>
        <Text style={lead ? styles.leadTitle : styles.title}>{post.title}</Text>
        {lead && post.excerpt ? <Text style={styles.excerpt}>{post.excerpt}</Text> : null}
        <Text style={styles.meta}>
          {postSource(post)} · {formatDay(post.publishedAt)}
        </Text>
      </View>
      {!lead && post.coverUrl ? (
        <Image
          source={{ uri: post.coverUrl }}
          contentFit="cover"
          cachePolicy="disk"
          accessibilityIgnoresInvertColors
          style={styles.thumb}
        />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: spacing[2],
    paddingVertical: spacing[2],
    borderTopWidth: 1,
    borderColor: lines.cetvel,
  },
  leadRow: { flexDirection: 'column', borderTopWidth: 0 },
  pressed: { opacity: 0.8 },
  text: { flex: 1, gap: spacing[0] },
  kind: { ...type('meta'), color: colors.grafit },
  title: { ...type('title'), color: colors.payne },
  leadTitle: { ...type('headline'), fontSize: 32, lineHeight: 36, color: colors.payne },
  excerpt: { ...type('body'), color: colors.payne },
  meta: { ...type('small'), color: colors.grafit },
  thumb: { width: 72, height: 72 },
  leadCover: { width: '100%', aspectRatio: POST_COVER_SIZE.width / POST_COVER_SIZE.height },
});
