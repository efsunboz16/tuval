import {
  HANGINGS,
  LABEL_STYLES,
  type Hanging,
  type LabelStyle,
  type OwnPortfolio,
  type Wall,
} from '@tuval/shared';
import { useQuery } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { FormMessage } from '@/components/form';
import { Screen } from '@/components/screen';
import { LoadError, Skeleton } from '@/components/states';
import { WallPicker } from '@/components/welcome/wall-picker';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { refreshOwnWork } from '@/lib/queries';
import { queryClient } from '@/lib/query';
import { useSession } from '@/lib/session';
import { makeStyles, radius, spacing, type } from '@/theme';

/** The stored page is read fresh each time: saving writes all of it back. */
const PORTFOLIO_KEY = ['own-portfolio'];

interface Settings {
  wall: Wall;
  hanging: Hanging;
  label: LabelStyle;
}

function Option({
  label,
  hint,
  selected,
  onPress,
}: {
  label: string;
  hint: string;
  selected: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={[styles.option, selected && styles.optionSelected]}
    >
      <View style={[styles.radio, selected && styles.radioSelected]} />
      <View style={styles.optionText}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.hint}>{hint}</Text>
      </View>
    </Pressable>
  );
}

function SettingsForm({ portfolio }: { portfolio: OwnPortfolio }) {
  const styles = useStyles();

  const { refreshMe } = useSession();
  const [values, setValues] = useState<Settings>(() => {
    const { wall, hanging, label } = portfolio.data.root.props;
    return { wall, hanging, label };
  });
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  async function save() {
    setSaving(true);
    setNotice(null);
    try {
      // The blocks go back as they were; only the page settings change.
      const data = {
        ...portfolio.data,
        root: { ...portfolio.data.root, props: { ...portfolio.data.root.props, ...values } },
      };
      const res = await api.me.portfolio.$put({ json: data });
      const status: number = res.status;
      if (status !== 200) throw new Error(`portfolio ${status}`);
      setNotice({ tone: 'success', text: t('manage.wall.saved') });
      void refreshMe();
      void refreshOwnWork();
      void queryClient.invalidateQueries({ queryKey: PORTFOLIO_KEY });
    } catch {
      setNotice({ tone: 'error', text: t('manage.wall.failed') });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen
      underHeader
      footer={
        <Button disabled={saving} onPress={() => void save()}>
          {saving ? t('manage.wall.saving') : t('manage.wall.save')}
        </Button>
      }
    >
      <Text style={styles.body}>{t('manage.wall.intro')}</Text>
      {notice ? <FormMessage tone={notice.tone}>{notice.text}</FormMessage> : null}

      <WallPicker value={values.wall} onChange={(wall) => setValues((v) => ({ ...v, wall }))} />

      <View style={styles.group} accessibilityRole="radiogroup">
        <Text style={styles.legend}>{t('manage.wall.hanging.legend')}</Text>
        <Text style={styles.hint}>{t('manage.wall.hanging.hint')}</Text>
        {HANGINGS.map((hanging) => (
          <Option
            key={hanging}
            label={t(`manage.wall.hanging.options.${hanging}.label`)}
            hint={t(`manage.wall.hanging.options.${hanging}.hint`)}
            selected={values.hanging === hanging}
            onPress={() => setValues((v) => ({ ...v, hanging }))}
          />
        ))}
      </View>

      <View style={styles.group} accessibilityRole="radiogroup">
        <Text style={styles.legend}>{t('manage.wall.label.legend')}</Text>
        <Text style={styles.hint}>{t('manage.wall.label.hint')}</Text>
        {LABEL_STYLES.map((label) => (
          <Option
            key={label}
            label={t(`manage.wall.label.options.${label}.label`)}
            hint={t(`manage.wall.label.options.${label}.hint`)}
            selected={values.label === label}
            onPress={() => setValues((v) => ({ ...v, label }))}
          />
        ))}
      </View>
    </Screen>
  );
}

/** Duvar ve asma (ROADMAP 8.6): the page settings of the web's /panel/portfolyo. */
export default function WallScreen() {
  const portfolio = useQuery({
    queryKey: PORTFOLIO_KEY,
    meta: { persist: false },
    staleTime: 0,
    queryFn: async () => {
      const res = await api.me.portfolio.$get();
      const status: number = res.status;
      if (status !== 200) throw new Error(`GET /me/portfolio ${status}`);
      return (await res.json()) as OwnPortfolio;
    },
  });

  return (
    <>
      <Stack.Screen options={{ title: t('manage.wall.title') }} />
      {portfolio.data ? (
        <SettingsForm portfolio={portfolio.data} />
      ) : (
        <Screen underHeader>
          {portfolio.isError ? (
            <LoadError onRetry={() => void portfolio.refetch()} />
          ) : (
            <Skeleton rows={2} />
          )}
        </Screen>
      )}
    </>
  );
}

const useStyles = makeStyles((c) => ({
  body: { ...type('body'), color: c.text },
  group: { gap: spacing[1] },
  legend: { ...type('label'), color: c.text },
  label: { ...type('label'), color: c.text },
  hint: { ...type('small'), color: c.muted },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    minHeight: 56,
    padding: spacing[2],
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: c.cetvel,
  },
  optionSelected: { borderColor: c.text },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: c.muted },
  radioSelected: { borderColor: c.text, borderWidth: 6 },
  optionText: { flex: 1, gap: spacing[0] },
}));
