import Feather from '@expo/vector-icons/Feather';
import type { OwnArtwork } from '@tuval/shared';
import { Image } from 'expo-image';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View, type AccessibilityActionEvent } from 'react-native';
import { Gesture, GestureDetector, ScrollView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { FormMessage } from '@/components/form';
import { EmptyState, LoadError, Skeleton } from '@/components/states';
import { dropIndex, planMove } from '@/features/manage/reorder';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { liftTap } from '@/lib/haptics';
import { refreshOwnWork, useOwnArtworks } from '@/lib/queries';
import { queryClient } from '@/lib/query';
import { makeStyles, spacing, type, useColors } from '@/theme';

const ROW = 80;
const QUERY_KEY = ['own-artworks'];

type Notice = { tone: 'success' | 'error'; text: string } | null;

function Thumbnail({ artwork }: { artwork: OwnArtwork }) {
  const styles = useStyles();

  const variant =
    artwork.image?.variants.find((v) => v.format === 'webp') ?? artwork.image?.variants[0];
  return (
    <View style={styles.thumb}>
      {variant ? (
        <Image
          source={{ uri: variant.url }}
          style={styles.thumbImage}
          contentFit="contain"
          accessibilityIgnoresInvertColors
        />
      ) : null}
    </View>
  );
}

interface RowProps {
  artwork: OwnArtwork;
  index: number;
  count: number;
  /** Where the row is drawn while another one is dragged: -1, 0 or +1 rows away. */
  shift: number;
  dragging: boolean;
  onDragStart: (index: number) => void;
  onDragMove: (index: number, dy: number) => void;
  onDrop: (index: number, dy: number) => void;
  onMove: (from: number, to: number) => void;
}

function Row({
  artwork,
  index,
  count,
  shift,
  dragging,
  onDragStart,
  onDragMove,
  onDrop,
  onMove,
}: RowProps) {
  const styles = useStyles();
  const c = useColors();

  const dy = useSharedValue(0);

  // JS callbacks: a move updates React state, and the list is short.
  const pan = Gesture.Pan()
    .runOnJS(true)
    .minDistance(0)
    .onStart(() => {
      dy.value = 0;
      liftTap();
      onDragStart(index);
    })
    .onUpdate((event) => {
      dy.value = event.translationY;
      onDragMove(index, event.translationY);
    })
    .onEnd((event) => {
      onDrop(index, event.translationY);
    })
    .onFinalize(() => {
      dy.value = 0;
    });

  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: dragging ? dy.value : shift * ROW }],
  }));

  const status =
    artwork.status === 'ready'
      ? t(`manage.artworks.visibility.${artwork.visibility}`)
      : t(`manage.artworks.status.${artwork.status}`);

  function onAccessibilityAction(event: AccessibilityActionEvent) {
    if (event.nativeEvent.actionName === 'moveUp') onMove(index, index - 1);
    if (event.nativeEvent.actionName === 'moveDown') onMove(index, index + 1);
  }

  return (
    <Animated.View style={[styles.row, dragging && styles.rowDragging, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('manage.artworks.edit', { title: artwork.title })}
        accessibilityHint={status}
        accessibilityActions={[
          ...(index > 0 ? [{ name: 'moveUp', label: t('manage.artworks.moveUp') }] : []),
          ...(index < count - 1
            ? [{ name: 'moveDown', label: t('manage.artworks.moveDown') }]
            : []),
        ]}
        onAccessibilityAction={onAccessibilityAction}
        onPress={() => router.push({ pathname: '/duzenle/eser/[id]', params: { id: artwork.id } })}
        style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}
      >
        <Thumbnail artwork={artwork} />
        <View style={styles.rowText}>
          <Text style={styles.title} numberOfLines={1}>
            {artwork.title}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {status}
          </Text>
        </View>
      </Pressable>
      <GestureDetector gesture={pan}>
        <View
          style={styles.handle}
          accessibilityLabel={t('manage.artworks.handle', { title: artwork.title })}
          importantForAccessibility="no-hide-descendants"
        >
          <Feather name="menu" size={22} color={c.muted} />
        </View>
      </GestureDetector>
    </Animated.View>
  );
}

/**
 * Eserlerim (ROADMAP 8.6): every work in portfolio order, as the web's /panel/eserler.
 * Dragging a row by its handle moves it; only the moved work gets a new position. Screen
 * readers move works with the row's "Yukarı taşı" / "Aşağı taşı" actions.
 */
export default function ManageArtworksScreen() {
  const styles = useStyles();

  const artworks = useOwnArtworks();
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const [notice, setNotice] = useState<Notice>(null);

  const items = artworks.data ?? [];

  async function move(from: number, to: number) {
    const plan = planMove(items, from, to);
    if (!plan) return;
    const before = items;
    const title = items[from]?.title ?? '';
    setNotice(null);
    queryClient.setQueryData(QUERY_KEY, plan.items);
    try {
      const res = await api.me.artworks.order.$put({ json: [plan.change] });
      const status: number = res.status;
      if (status !== 204) throw new Error(`order ${status}`);
      setNotice({ tone: 'success', text: t('manage.artworks.moved', { title }) });
      void refreshOwnWork();
    } catch {
      queryClient.setQueryData(QUERY_KEY, before);
      setNotice({ tone: 'error', text: t('manage.artworks.moveFailed') });
    }
  }

  function shiftOf(index: number): number {
    if (!drag || index === drag.from) return 0;
    if (drag.from < index && index <= drag.over) return -1;
    if (drag.over <= index && index < drag.from) return 1;
    return 0;
  }

  let body;
  if (artworks.data) {
    body =
      items.length === 0 ? (
        <View style={styles.pad}>
          <EmptyState>{t('manage.artworks.empty')}</EmptyState>
          <Button onPress={() => router.push('/yukle')}>{t('manage.artworks.add')}</Button>
        </View>
      ) : (
        <View style={{ height: items.length * ROW }}>
          {items.map((artwork, index) => (
            <Row
              key={artwork.id}
              artwork={artwork}
              index={index}
              count={items.length}
              shift={shiftOf(index)}
              dragging={drag?.from === index}
              onDragStart={(from) => setDrag({ from, over: from })}
              onDragMove={(from, dy) => {
                const over = dropIndex(from, dy, ROW, items.length);
                setDrag((current) => (current && current.over !== over ? { from, over } : current));
              }}
              onDrop={(from, dy) => {
                setDrag(null);
                void move(from, dropIndex(from, dy, ROW, items.length));
              }}
              onMove={(from, to) => void move(from, to)}
            />
          ))}
        </View>
      );
  } else if (artworks.isError) {
    body = (
      <View style={styles.pad}>
        <LoadError onRetry={() => void artworks.refetch()} />
      </View>
    );
  } else {
    body = (
      <View style={styles.pad}>
        <Skeleton shape="list" rows={3} />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.page} edges={['bottom']}>
      <Stack.Screen options={{ title: t('manage.artworks.title') }} />
      <ScrollView
        scrollEnabled={drag === null}
        contentContainerStyle={styles.content}
        // A drop ends the drag; a cancelled touch must not leave rows shifted.
        onTouchCancel={() => setDrag(null)}
      >
        <View style={styles.pad}>
          <Text style={styles.intro}>{t('manage.artworks.intro')}</Text>
          {notice ? <FormMessage tone={notice.tone}>{notice.text}</FormMessage> : null}
        </View>
        {body}
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((c) => ({
  page: { flex: 1, backgroundColor: c.paper },
  content: { paddingBottom: spacing[4] },
  pad: { gap: spacing[3], padding: spacing[3] },
  intro: { ...type('body'), color: c.text },
  row: {
    height: ROW,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: spacing[3],
    borderBottomWidth: 1,
    borderColor: c.cetvel,
    backgroundColor: c.paper,
  },
  rowDragging: { zIndex: 1, backgroundColor: c.wall },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing[3], height: ROW },
  pressed: { opacity: 0.7 },
  thumb: {
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.wall,
  },
  thumbImage: { width: 52, height: 52 },
  rowText: { flex: 1, gap: spacing[0] },
  title: { ...type('label'), fontSize: 16, color: c.text },
  meta: { ...type('small'), color: c.muted },
  handle: { width: 56, height: ROW, alignItems: 'center', justifyContent: 'center' },
}));
