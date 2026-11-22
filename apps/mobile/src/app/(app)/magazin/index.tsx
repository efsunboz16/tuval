import { Stack } from 'expo-router';
import { FlatList, RefreshControl, View } from 'react-native';

import { PostRow } from '@/components/post/post-row';
import { EmptyState, LoadError, OfflineNote, Skeleton } from '@/components/states';
import { t } from '@/i18n';
import { usePosts } from '@/lib/queries';
import { makeStyles, spacing } from '@/theme';

/** Magazin: every published post, newest first, paged as you scroll. */
export default function MagazineScreen() {
  const styles = useStyles();

  const posts = usePosts();
  const items = posts.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <>
      <Stack.Screen options={{ title: t('magazine.title') }} />
      <FlatList
        style={styles.page}
        contentContainerStyle={styles.content}
        data={items}
        keyExtractor={(post) => post.id}
        renderItem={({ item }) => <PostRow post={item} />}
        onEndReached={() => {
          if (posts.hasNextPage && !posts.isFetchingNextPage) void posts.fetchNextPage();
        }}
        onEndReachedThreshold={0.5}
        refreshControl={
          <RefreshControl
            refreshing={posts.isRefetching && !posts.isFetchingNextPage}
            onRefresh={() => void posts.refetch()}
          />
        }
        ListHeaderComponent={posts.data && posts.isError ? <OfflineNote /> : undefined}
        ListEmptyComponent={
          posts.data ? (
            <EmptyState>{t('magazine.empty')}</EmptyState>
          ) : posts.isError ? (
            <LoadError onRetry={() => void posts.refetch()} />
          ) : (
            <Skeleton shape="list" />
          )
        }
        ListFooterComponent={
          posts.isFetchingNextPage ? (
            <View style={styles.more}>
              <Skeleton shape="list" rows={1} />
            </View>
          ) : undefined
        }
      />
    </>
  );
}

const useStyles = makeStyles((c) => ({
  page: { flex: 1, backgroundColor: c.paper },
  content: { padding: spacing[3] },
  more: { paddingTop: spacing[2] },
}));
