import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { EmptyState, LoadError, OfflineNote, Skeleton } from '@/components/states';
import { t } from '@/i18n';
import { artworkHref } from '@/lib/navigation';
import { useProfile, useProfileArtworks } from '@/lib/queries';
import { spacing, useColors, walls } from '@/theme';

import { PortfolioView } from './portfolio-view';

/** A portfolio page with loading, error and offline states; shared by /u/:username and Profil. */
export function PortfolioScreen({
  username,
  header,
  footer,
}: {
  username: string;
  /** Above the page (the owner's edit buttons on the Profil tab). */
  header?: ReactNode;
  footer?: ReactNode;
}) {
  const c = useColors();

  const router = useRouter();
  const { width } = useWindowDimensions();
  const profile = useProfile(username);
  const artworks = useProfileArtworks(username);
  const refreshing = profile.isRefetching || artworks.isRefetching;
  const background = profile.data ? walls[profile.data.wall].background : c.paper;

  const refresh = () => {
    void profile.refetch();
    void artworks.refetch();
  };

  let body: ReactNode;
  if (profile.data && artworks.data) {
    body = (
      <>
        {profile.isError || artworks.isError ? (
          <View style={styles.note}>
            <OfflineNote />
          </View>
        ) : null}
        <PortfolioView
          profile={profile.data}
          artworks={artworks.data}
          width={width - spacing[3] * 2}
          onOpen={(artwork) => router.push(artworkHref(artwork))}
          footer={footer}
        />
      </>
    );
  } else if (profile.data === null) {
    body = (
      <View style={styles.note}>
        <EmptyState>{t('common.notFound')}</EmptyState>
      </View>
    );
  } else if (profile.isError || artworks.isError) {
    body = (
      <View style={styles.note}>
        <LoadError onRetry={refresh} />
      </View>
    );
  } else {
    body = (
      <View style={styles.note}>
        <Skeleton shape="grid" />
      </View>
    );
  }

  return (
    <ScrollView
      style={{ backgroundColor: background }}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
    >
      {header}
      {body}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1 },
  note: { padding: spacing[3] },
});
