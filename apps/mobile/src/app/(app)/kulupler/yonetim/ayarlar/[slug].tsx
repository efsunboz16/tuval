import {
  CLUB_CITY_MAX,
  CLUB_DESCRIPTION_MAX,
  CLUB_JOIN_POLICIES,
  CLUB_NAME_MAX,
  CLUB_SCHOOL_NAME_MAX,
  CLUB_VISIBILITIES,
  SCHOOL_TYPES,
  updateClubSchema,
  type ClubDetail,
} from '@tuval/shared';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { FormMessage, TextField } from '@/components/form';
import { Screen } from '@/components/screen';
import { EmptyState, LoadError, Skeleton } from '@/components/states';
import { pickImage, uploadImage } from '@/features/manage/image-upload';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { refreshClubManagement, useClub } from '@/lib/queries';
import { makeStyles, spacing, type } from '@/theme';

type Notice = { tone: 'success' | 'error'; text: string } | null;
type Field = 'name' | 'schoolName' | 'city' | 'description';

const COVER_RATIO = 3;

function MediaPicker({
  club,
  purpose,
  onNotice,
}: {
  club: ClubDetail;
  purpose: 'logo' | 'cover';
  onNotice: (notice: Notice) => void;
}) {
  const styles = useStyles();

  const [busy, setBusy] = useState(false);
  const url = purpose === 'logo' ? club.logoUrl : club.coverUrl;

  async function choose() {
    const uri = await pickImage(purpose === 'logo' ? [1, 1] : [COVER_RATIO, 1]);
    if (!uri) return;
    setBusy(true);
    onNotice(null);
    try {
      await uploadImage(uri, {
        ticket: ({ mime, bytes }) =>
          api.clubs[':slug'].media['upload-url'].$post({
            param: { slug: club.slug },
            json: { purpose, mime, bytes },
          }),
        complete: (key) =>
          api.clubs[':slug'].media.complete.$post({
            param: { slug: club.slug },
            json: { purpose, key },
          }),
      });
      onNotice({ tone: 'success', text: t('clubManage.media.saved') });
      await refreshClubManagement();
    } catch {
      onNotice({ tone: 'error', text: t('clubManage.media.errors.failed') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.media}>
      <Text style={styles.label}>{t(`clubManage.media.${purpose}`)}</Text>
      {url ? (
        <Image
          source={{ uri: url }}
          contentFit="cover"
          accessibilityLabel={t('clubManage.media.previewAlt')}
          accessibilityIgnoresInvertColors
          style={purpose === 'logo' ? styles.logo : styles.cover}
        />
      ) : null}
      <Text style={styles.hint}>{t(`clubManage.media.${purpose}Hint`)}</Text>
      <Button variant="outline" disabled={busy} onPress={() => void choose()}>
        {busy
          ? t('clubManage.media.uploading')
          : url
            ? t('clubManage.media.change')
            : t('clubManage.media.choose')}
      </Button>
    </View>
  );
}

function SettingsForm({ club }: { club: ClubDetail }) {
  const styles = useStyles();

  const [values, setValues] = useState({
    name: club.name,
    schoolName: club.schoolName,
    schoolType: club.schoolType,
    city: club.city ?? '',
    description: club.description ?? '',
    visibility: club.visibility,
    joinPolicy: club.joinPolicy,
  });
  const [errors, setErrors] = useState<ReadonlySet<Field>>(new Set());
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof values>(key: K, value: (typeof values)[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

  async function save() {
    setNotice(null);
    const before = {
      name: club.name,
      schoolName: club.schoolName,
      schoolType: club.schoolType,
      city: club.city ?? '',
      description: club.description ?? '',
      visibility: club.visibility,
      joinPolicy: club.joinPolicy,
    };
    // Only what changed; an untouched form saves nothing.
    const changed = Object.fromEntries(
      Object.entries(values).filter(([key, value]) => before[key as keyof typeof before] !== value),
    );
    if (Object.keys(changed).length === 0) {
      setNotice({ tone: 'success', text: t('clubManage.form.saved') });
      return;
    }
    const parsed = updateClubSchema.safeParse(changed);
    if (!parsed.success) {
      setErrors(
        new Set(
          parsed.error.issues
            .map((issue) => issue.path[0])
            .filter((field): field is Field =>
              ['name', 'schoolName', 'city', 'description'].includes(String(field)),
            ),
        ),
      );
      setNotice({ tone: 'error', text: t('clubManage.form.errors.invalid') });
      return;
    }
    setErrors(new Set());
    setBusy(true);
    try {
      const res = await api.clubs[':slug'].$patch({
        param: { slug: club.slug },
        json: parsed.data,
      });
      const status: number = res.status;
      if (status === 200) {
        setNotice({ tone: 'success', text: t('clubManage.form.saved') });
        await refreshClubManagement();
      } else {
        setNotice({
          tone: 'error',
          text: t(
            status === 429
              ? 'clubManage.form.errors.tooManySaves'
              : 'clubManage.form.errors.generic',
          ),
        });
      }
    } catch {
      setNotice({ tone: 'error', text: t('clubManage.form.errors.generic') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      underHeader
      footer={
        <Button disabled={busy} onPress={() => void save()}>
          {busy ? t('clubManage.form.saving') : t('clubManage.form.save')}
        </Button>
      }
    >
      <Stack.Screen options={{ title: t('clubManage.hub.settings') }} />
      {notice ? <FormMessage tone={notice.tone}>{notice.text}</FormMessage> : null}
      <TextField
        label={t('clubManage.form.name')}
        hint={t('clubManage.form.nameHint')}
        error={errors.has('name') ? t('clubManage.form.errors.name') : undefined}
        value={values.name}
        onChangeText={(text) => set('name', text)}
        maxLength={CLUB_NAME_MAX}
      />
      <TextField
        label={t('clubManage.form.schoolName')}
        hint={t('clubManage.form.schoolNameHint')}
        error={errors.has('schoolName') ? t('clubManage.form.errors.schoolName') : undefined}
        value={values.schoolName}
        onChangeText={(text) => set('schoolName', text)}
        maxLength={CLUB_SCHOOL_NAME_MAX}
      />
      <View style={styles.group}>
        <Text style={styles.label}>{t('clubManage.form.schoolType')}</Text>
        <View accessibilityRole="radiogroup" style={styles.chips}>
          {SCHOOL_TYPES.map((item) => (
            <Chip
              key={item}
              label={t(`clubs.schoolType.${item}`)}
              selected={values.schoolType === item}
              onPress={() => set('schoolType', item)}
            />
          ))}
        </View>
      </View>
      <TextField
        label={t('clubManage.form.city')}
        error={errors.has('city') ? t('clubManage.form.errors.city') : undefined}
        value={values.city}
        onChangeText={(text) => set('city', text)}
        maxLength={CLUB_CITY_MAX}
      />
      <TextField
        label={t('clubManage.form.description')}
        hint={t('clubManage.form.descriptionHint', { max: CLUB_DESCRIPTION_MAX })}
        error={
          errors.has('description')
            ? t('clubManage.form.errors.description', { max: CLUB_DESCRIPTION_MAX })
            : undefined
        }
        value={values.description}
        onChangeText={(text) => set('description', text)}
        maxLength={CLUB_DESCRIPTION_MAX}
        multiline
      />
      <View style={styles.group}>
        <Text style={styles.label}>{t('clubManage.form.visibility.legend')}</Text>
        <View accessibilityRole="radiogroup" style={styles.chips}>
          {CLUB_VISIBILITIES.map((item) => (
            <Chip
              key={item}
              label={t(`clubManage.form.visibility.${item}`)}
              selected={values.visibility === item}
              onPress={() => set('visibility', item)}
            />
          ))}
        </View>
        <Text style={styles.hint}>{t(`clubManage.form.visibility.${values.visibility}Hint`)}</Text>
      </View>
      <View style={styles.group}>
        <Text style={styles.label}>{t('clubManage.form.joinPolicy.legend')}</Text>
        <View accessibilityRole="radiogroup" style={styles.chips}>
          {CLUB_JOIN_POLICIES.map((item) => (
            <Chip
              key={item}
              label={t(`clubManage.form.joinPolicy.${item}`)}
              selected={values.joinPolicy === item}
              onPress={() => set('joinPolicy', item)}
            />
          ))}
        </View>
        <Text style={styles.hint}>{t(`clubManage.form.joinPolicy.${values.joinPolicy}Hint`)}</Text>
      </View>
      <View style={styles.divider} />
      <MediaPicker club={club} purpose="logo" onNotice={setNotice} />
      <MediaPicker club={club} purpose="cover" onNotice={setNotice} />
    </Screen>
  );
}

/** Ayarlar (ROADMAP 8.7), the web's /yonetim/ayarlar: the club's details, logo and cover. */
export default function ClubSettingsScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const club = useClub(slug);

  if (club.data) return <SettingsForm club={club.data} />;
  return (
    <Screen underHeader>
      <Stack.Screen options={{ title: t('clubManage.hub.settings') }} />
      {club.data === null ? (
        <EmptyState>{t('clubs.page.notFound')}</EmptyState>
      ) : club.isError ? (
        <LoadError onRetry={() => void club.refetch()} />
      ) : (
        <Skeleton rows={3} />
      )}
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  group: { gap: spacing[1] },
  label: { ...type('label'), color: c.text },
  hint: { ...type('small'), color: c.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[1] },
  divider: { borderTopWidth: 1, borderColor: c.cetvel },
  media: { gap: spacing[1] },
  logo: { width: 96, height: 96, borderRadius: 48 },
  cover: { width: '100%', aspectRatio: COVER_RATIO },
}));
