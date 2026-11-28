import Feather from '@expo/vector-icons/Feather';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, type ComponentProps } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { TIPS_SEEN_KEY } from '@/features/camera/tips';
import { t } from '@/i18n';
import { webBaseUrl } from '@/lib/config';
import { spacing, studio, type } from '@/theme';

const TIPS = [
  ['flash', 'zap-off'],
  ['light', 'sun'],
  ['lamp', 'slash'],
  ['parallel', 'smartphone'],
  ['frame', 'maximize'],
  ['glare', 'eye'],
  ['steady', 'anchor'],
] as const satisfies readonly (readonly [string, ComponentProps<typeof Feather>['name']])[];

/**
 * Light and framing tips (DIGITIZATION.md §3.7), on the dark studio. Opens by itself the
 * first time the camera does, and from the camera's "?" after that. Last, the optional
 * calibration card (ROADMAP 9.6c), printed from the website.
 */
export default function TipsScreen() {
  useEffect(() => {
    void AsyncStorage.setItem(TIPS_SEEN_KEY, '1').catch(() => undefined);
  }, []);

  return (
    <SafeAreaView style={styles.page} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.lead}>{t('upload.tips.lead')}</Text>
        {TIPS.map(([key, icon]) => (
          <View key={key} style={styles.tip}>
            <Feather name={icon} size={22} color={studio.text} />
            <View style={styles.tipText}>
              <Text style={styles.tipTitle} accessibilityRole="header">
                {t(`upload.tips.items.${key}.title`)}
              </Text>
              <Text style={styles.tipBody}>{t(`upload.tips.items.${key}.body`)}</Text>
            </View>
          </View>
        ))}
        <View style={styles.tip}>
          <Feather name="grid" size={22} color={studio.text} />
          <View style={styles.tipText}>
            <Text style={styles.tipTitle} accessibilityRole="header">
              {t('upload.tips.card.title')}
            </Text>
            <Text style={styles.tipBody}>{t('upload.tips.card.body')}</Text>
            <Pressable
              accessibilityRole="link"
              hitSlop={8}
              onPress={() => void WebBrowser.openBrowserAsync(`${webBaseUrl()}/kalibrasyon-karti`)}
              style={({ pressed }) => [styles.link, pressed && styles.pressed]}
            >
              <Text style={styles.linkText}>{t('upload.tips.card.open')}</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
      <View style={styles.footer}>
        <Button onPress={() => router.back()}>{t('upload.tips.ok')}</Button>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: studio.background },
  content: { gap: spacing[4], padding: spacing[4] },
  lead: { ...type('body'), color: studio.textSecondary },
  tip: { flexDirection: 'row', gap: spacing[3], alignItems: 'flex-start' },
  tipText: { flex: 1, gap: spacing[0] },
  tipTitle: { ...type('label'), fontSize: 16, color: studio.text },
  tipBody: { ...type('body'), color: studio.textSecondary },
  link: { alignSelf: 'flex-start', paddingVertical: spacing[1] },
  pressed: { opacity: 0.6 },
  linkText: { ...type('label'), color: studio.text, textDecorationLine: 'underline' },
  footer: { padding: spacing[4] },
});
