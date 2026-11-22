import { PROFILE_BIO_MAX, PROFILE_LINKS_MAX } from '@tuval/shared';
import { Image } from 'expo-image';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { FormMessage, TextField } from '@/components/form';
import { Screen } from '@/components/screen';
import { uploadAvatar } from '@/features/manage/avatar';
import {
  checkProfile,
  profileValuesOf,
  type ProfileField,
  type ProfileValues,
} from '@/features/manage/profile-form';
import { t, type MessageKey } from '@/i18n';
import { api } from '@/lib/api';
import { refreshOwnWork } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { makeStyles, spacing, type, useColors } from '@/theme';

type Notice = { tone: 'success' | 'error'; key: MessageKey } | null;

function AvatarPicker({ url, onSaved }: { url: string | null; onSaved: (notice: Notice) => void }) {
  const styles = useStyles();
  const c = useColors();

  const [busy, setBusy] = useState(false);

  async function pick() {
    const result = await launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 1,
    });
    if (result.canceled || !result.assets[0]) return;
    setBusy(true);
    onSaved(null);
    try {
      await uploadAvatar(result.assets[0].uri);
      onSaved({ tone: 'success', key: 'manage.profile.avatarSaved' });
    } catch {
      onSaved({ tone: 'error', key: 'manage.profile.avatarFailed' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.avatarRow}>
      {url ? (
        <Image
          source={{ uri: url }}
          style={styles.avatar}
          accessibilityLabel={t('manage.profile.avatar')}
        />
      ) : (
        <View style={[styles.avatar, styles.avatarBlank]} />
      )}
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        accessibilityState={{ disabled: busy, busy }}
        onPress={() => void pick()}
        style={({ pressed }) => [styles.avatarButton, pressed && styles.pressed]}
      >
        {busy ? <ActivityIndicator color={c.text} /> : null}
        <Text style={styles.avatarText}>
          {busy
            ? t('manage.profile.avatarUploading')
            : url
              ? t('manage.profile.avatarChange')
              : t('manage.profile.avatarAdd')}
        </Text>
      </Pressable>
    </View>
  );
}

/** Profili düzenle (ROADMAP 8.6): the photo and the fields of the web's /panel/profil. */
export default function EditProfileScreen() {
  const styles = useStyles();

  const { me, refreshMe } = useSession();
  const [values, setValues] = useState<ProfileValues | null>(
    me ? profileValuesOf(me.profile) : null,
  );
  const [errors, setErrors] = useState<ReadonlySet<ProfileField>>(new Set());
  const [notice, setNotice] = useState<Notice>(null);
  const [saving, setSaving] = useState(false);

  if (!me || !values) return null;

  const set = <K extends keyof ProfileValues>(key: K, value: ProfileValues[K]) =>
    setValues((current) => (current ? { ...current, [key]: value } : current));
  const setLink = (index: number, key: 'label' | 'url', text: string) =>
    set(
      'links',
      values.links.map((link, i) => (i === index ? { ...link, [key]: text } : link)),
    );
  const errorOf = (field: ProfileField, key: MessageKey) =>
    errors.has(field) ? t(key) : undefined;

  async function save() {
    if (!values) return;
    setNotice(null);
    const result = checkProfile(values);
    if (!result.ok) {
      setErrors(result.fields);
      setNotice({ tone: 'error', key: 'manage.profile.errors.invalid' });
      return;
    }
    setErrors(new Set());
    setSaving(true);
    try {
      const res = await api.me.profile.$patch({ json: result.body });
      const status: number = res.status;
      if (status === 200) {
        setNotice({ tone: 'success', key: 'manage.profile.saved' });
        void refreshMe();
        void refreshOwnWork();
      } else {
        setNotice({
          tone: 'error',
          key: status === 429 ? 'manage.profile.errors.tooMany' : 'manage.profile.errors.generic',
        });
      }
    } catch {
      setNotice({ tone: 'error', key: 'manage.profile.errors.generic' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen
      underHeader
      footer={
        <Button disabled={saving} onPress={() => void save()}>
          {saving ? t('manage.profile.saving') : t('manage.profile.save')}
        </Button>
      }
    >
      <Stack.Screen options={{ title: t('manage.profile.title') }} />
      <AvatarPicker
        url={me.profile.avatarUrl}
        onSaved={(next) => {
          setNotice(next);
          if (next?.tone === 'success') {
            void refreshMe();
            void refreshOwnWork();
          }
        }}
      />
      {notice ? <FormMessage tone={notice.tone}>{t(notice.key)}</FormMessage> : null}

      <TextField
        label={t('manage.profile.firstName')}
        value={values.firstName}
        onChangeText={(text) => set('firstName', text)}
        maxLength={60}
        autoComplete="given-name"
        error={errorOf('firstName', 'manage.profile.errors.firstName')}
      />
      <TextField
        label={t('manage.profile.lastName')}
        value={values.lastName}
        onChangeText={(text) => set('lastName', text)}
        maxLength={60}
        autoComplete="family-name"
        error={errorOf('lastName', 'manage.profile.errors.lastName')}
      />
      <TextField
        label={t('manage.profile.titleField')}
        hint={t('manage.profile.titleHint')}
        value={values.title}
        onChangeText={(text) => set('title', text)}
        maxLength={80}
        error={errorOf('title', 'manage.profile.errors.title')}
      />
      <TextField
        label={t('manage.profile.bio')}
        hint={t('manage.profile.bioHint', { count: values.bio.length, max: PROFILE_BIO_MAX })}
        value={values.bio}
        onChangeText={(text) => set('bio', text)}
        multiline
        maxLength={PROFILE_BIO_MAX}
        error={errorOf('bio', 'manage.profile.errors.bio')}
      />
      {me.profile.isMinor ? <Text style={styles.hint}>{t('manage.profile.minorNote')}</Text> : null}
      <TextField
        label={t('manage.profile.city')}
        value={values.city}
        onChangeText={(text) => set('city', text)}
        maxLength={80}
        error={errorOf('city', 'manage.profile.errors.city')}
      />
      <TextField
        label={t('manage.profile.school')}
        value={values.school}
        onChangeText={(text) => set('school', text)}
        maxLength={120}
        error={errorOf('school', 'manage.profile.errors.school')}
      />

      <View style={styles.group}>
        <Text style={styles.legend}>{t('manage.profile.links.legend')}</Text>
        <Text style={styles.hint}>
          {t('manage.profile.links.hint', { max: PROFILE_LINKS_MAX })}
        </Text>
        {values.links.map((link, index) => {
          const number = index + 1;
          return (
            <View key={index} style={styles.link}>
              <TextField
                label={t('manage.profile.links.label', { number })}
                value={link.label}
                onChangeText={(text) => setLink(index, 'label', text)}
                maxLength={40}
                error={errorOf(`links.${index}.label`, 'manage.profile.errors.linkLabel')}
              />
              <TextField
                label={t('manage.profile.links.url', { number })}
                value={link.url}
                onChangeText={(text) => setLink(index, 'url', text)}
                placeholder="https://"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                maxLength={300}
                error={errorOf(`links.${index}.url`, 'manage.profile.errors.linkUrl')}
              />
              <Button
                variant="link"
                onPress={() =>
                  set(
                    'links',
                    values.links.filter((_, i) => i !== index),
                  )
                }
              >
                {t('manage.profile.links.remove', { number })}
              </Button>
            </View>
          );
        })}
        {values.links.length < PROFILE_LINKS_MAX ? (
          <Button
            variant="outline"
            onPress={() => set('links', [...values.links, { label: '', url: '' }])}
          >
            {t('manage.profile.links.add')}
          </Button>
        ) : null}
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  avatarRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  avatar: { width: 88, height: 88, borderRadius: 44 },
  avatarBlank: { backgroundColor: c.wall },
  avatarButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    minHeight: 44,
  },
  pressed: { opacity: 0.7 },
  avatarText: { ...type('label'), color: c.text, textDecorationLine: 'underline' },
  link: {
    gap: spacing[2],
    paddingBottom: spacing[2],
    borderBottomWidth: 1,
    borderColor: c.cetvel,
  },
  group: { gap: spacing[2] },
  legend: { ...type('label'), color: c.text },
  hint: { ...type('small'), color: c.muted },
}));
