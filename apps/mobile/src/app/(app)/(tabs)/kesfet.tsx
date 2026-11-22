import { GALLERY_SORTS, MEDIUMS, type GallerySort, type Medium } from '@tuval/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SalonColumns } from '@/components/art/hangings';
import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { EmptyState, LoadError, OfflineNote, Skeleton } from '@/components/states';
import { t } from '@/i18n';
import { artworkHref } from '@/lib/navigation';
import { useGallery } from '@/lib/queries';
import { nearEnd } from '@/lib/scroll';
import { makeStyles, spacing, type, useColors } from '@/theme';

const GUTTER = spacing[3];

/** Keşfet: the public gallery, sorted and filtered by technique or tag, paged as you scroll. */
export default function ExploreScreen() {
  const styles = useStyles();
  const c = useColors();

  const router = useRouter();
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{ etiket?: string }>();
  const [sort, setSort] = useState<GallerySort>('recent');
  const [medium, setMedium] = useState<Medium | null>(null);
  const tag = params.etiket?.trim() || null;

  const gallery = useGallery({ sort, medium, tag });
  const artworks = gallery.data?.pages.flatMap((page) => page.items) ?? [];
  const filtered = medium !== null || tag !== null;

  return (
    <SafeAreaView style={styles.page} edges={['top']}>
      <ScrollView
        onScroll={(event) => {
          if (nearEnd(event) && gallery.hasNextPage && !gallery.isFetchingNextPage) {
            void gallery.fetchNextPage();
          }
        }}
        scrollEventThrottle={200}
        refreshControl={
          <RefreshControl
            refreshing={gallery.isRefetching && !gallery.isFetchingNextPage}
            onRefresh={() => void gallery.refetch()}
          />
        }
        contentContainerStyle={styles.content}
      >
        <Text style={styles.title} accessibilityRole="header">
          {t('explore.title')}
        </Text>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
          accessibilityRole="radiogroup"
        >
          {GALLERY_SORTS.map((value) => (
            <Chip
              key={value}
              label={t(`explore.sort.${value}`)}
              selected={sort === value}
              onPress={() => setSort(value)}
            />
          ))}
        </ScrollView>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
          accessibilityRole="radiogroup"
          accessibilityLabel={t('explore.medium.label')}
        >
          <Chip
            label={t('explore.medium.all')}
            selected={medium === null}
            onPress={() => setMedium(null)}
          />
          {MEDIUMS.map((value) => (
            <Chip
              key={value}
              label={t(`art.medium.${value}`)}
              selected={medium === value}
              onPress={() => setMedium(value)}
            />
          ))}
        </ScrollView>
        {tag ? (
          <View style={styles.tagRow}>
            <Text style={styles.tag}>{t('explore.tag', { tag })}</Text>
            <Button variant="link" onPress={() => router.setParams({ etiket: '' })}>
              {t('explore.removeTag')}
            </Button>
          </View>
        ) : null}

        {gallery.data ? (
          <>
            {gallery.isError ? <OfflineNote /> : null}
            {artworks.length > 0 ? (
              <SalonColumns
                artworks={artworks}
                width={width - GUTTER * 2}
                theme={c.wallTheme}
                label="minimal"
                onOpen={(artwork) => router.push(artworkHref(artwork))}
              />
            ) : (
              <EmptyState>{filtered ? t('explore.empty') : t('explore.emptyGallery')}</EmptyState>
            )}
            {gallery.isFetchingNextPage ? <Skeleton rows={1} /> : null}
          </>
        ) : gallery.isError ? (
          <LoadError onRetry={() => void gallery.refetch()} />
        ) : (
          <Skeleton shape="grid" />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((c) => ({
  page: { flex: 1, backgroundColor: c.paper },
  content: { padding: GUTTER, gap: spacing[3] },
  title: { ...type('h2'), color: c.text },
  chips: { gap: spacing[1] },
  tagRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], flexWrap: 'wrap' },
  tag: { ...type('label'), color: c.text },
}));
