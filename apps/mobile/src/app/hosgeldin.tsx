import { zodResolver } from '@hookform/resolvers/zod';
import {
  onboardingInputFrom,
  welcomeFormSchema,
  type Me,
  type WelcomeFormOutput,
  type WelcomeFormValues,
} from '@tuval/shared';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { Text, View } from 'react-native';

import { ConsentFields, type ConsentField } from '@/components/auth/consent-fields';
import { fieldErrorText } from '@/components/auth/messages';
import { Button } from '@/components/button';
import { FormMessage, TextField } from '@/components/form';
import { Screen } from '@/components/screen';
import { normalizeUsername, UsernameStatus } from '@/components/welcome/username-status';
import { WallPicker } from '@/components/welcome/wall-picker';
import { t, type MessageKey } from '@/i18n';
import { api, errorCodeOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import { makeStyles, spacing, type } from '@/theme';

const FIELD_ERRORS = [
  'USERNAME_INVALID',
  'USERNAME_RESERVED',
  'USERNAME_TAKEN',
  'USERNAME_CHANGE_TOO_SOON',
  'TITLE_TOO_LONG',
] as const;
type FormError = 'consentsRequired' | 'tooManyRequests' | 'generic';

function welcomeFieldError(message: string | undefined): string | undefined {
  if (!message) return undefined;
  const key = FIELD_ERRORS.find((code) => code === message) ?? 'generic';
  return t(`welcome.errors.${key}` satisfies MessageKey);
}

/**
 * Hoş geldin: the same step as the web's /hosgeldin, required before anything else
 * (the API answers ONBOARDING_REQUIRED until it is done). The avatar comes in 8.6.
 */
export default function WelcomeScreen() {
  const { me, signOut } = useSession();
  // The layout opens this screen only with a fresh /me (status 'welcome').
  if (!me) return null;
  return <WelcomeForm me={me} onSignOut={() => void signOut()} />;
}

function WelcomeForm({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const styles = useStyles();

  const { acceptMe } = useSession();
  const [formError, setFormError] = useState<FormError | null>(null);

  const {
    control,
    handleSubmit,
    setValue,
    setError,
    formState: { errors, isSubmitting, isSubmitted },
  } = useForm<WelcomeFormValues, unknown, WelcomeFormOutput>({
    resolver: zodResolver(welcomeFormSchema),
    defaultValues: {
      username: me.profile.username,
      title: me.profile.title ?? '',
      wall: me.portfolio.wall,
      needsConsents: me.consentsPending,
      acceptTerms: false,
      acceptPrivacy: false,
      isMinor: false,
      guardianConsent: false,
    },
  });
  const [username, wall, ...consents] = useWatch({
    control,
    name: ['username', 'wall', 'acceptTerms', 'acceptPrivacy', 'isMinor', 'guardianConsent'],
  });
  const changingUsername = normalizeUsername(username) !== me.profile.username;

  async function onSubmit(values: WelcomeFormOutput) {
    setFormError(null);
    const res = await api.me.onboarding.$post({ json: onboardingInputFrom(values) });
    if (res.ok) {
      // The fresh /me says the step is done; the layout opens the app.
      acceptMe(await res.json());
      return;
    }
    const status: number = res.status;
    if (status === 429) {
      setFormError('tooManyRequests');
      return;
    }
    const code = await errorCodeOf(res);
    if (code === 'USERNAME_TAKEN' || code === 'USERNAME_CHANGE_TOO_SOON') {
      setError('username', { message: code }, { shouldFocus: true });
    } else if (code === 'CONSENTS_REQUIRED') {
      setFormError('consentsRequired');
    } else {
      setFormError('generic');
    }
  }

  const onConsentChange = (field: ConsentField, value: boolean) =>
    setValue(field, value, { shouldValidate: isSubmitted });

  return (
    <Screen
      footer={
        <Button disabled={isSubmitting} onPress={() => void handleSubmit(onSubmit)()}>
          {isSubmitting ? t('welcome.submitting') : t('welcome.submit')}
        </Button>
      }
    >
      <View style={styles.head}>
        <Text style={styles.title} accessibilityRole="header">
          {t('welcome.title', { name: me.profile.firstName })}
        </Text>
        <Text style={styles.body}>{t('welcome.intro')}</Text>
      </View>

      {formError ? (
        <FormMessage tone="error">{t(`welcome.errors.${formError}`)}</FormMessage>
      ) : null}

      <View style={styles.form}>
        <View style={styles.usernameBlock}>
          <Controller
            control={control}
            name="username"
            render={({ field }) => (
              <TextField
                ref={field.ref}
                label={t('welcome.username.label')}
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="username"
                hint={t('welcome.username.hint', { username: normalizeUsername(username) || '…' })}
                error={welcomeFieldError(errors.username?.message)}
              />
            )}
          />
          {errors.username ? null : (
            <UsernameStatus
              value={username}
              onUseSuggestion={(suggestion) =>
                setValue('username', suggestion, { shouldValidate: true })
              }
            />
          )}
          {changingUsername ? (
            <Text style={styles.note}>{t('welcome.username.changeNote')}</Text>
          ) : null}
        </View>

        <Controller
          control={control}
          name="title"
          render={({ field }) => (
            <TextField
              ref={field.ref}
              label={t('welcome.titleField.label')}
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              hint={t('welcome.titleField.hint')}
              error={welcomeFieldError(errors.title?.message)}
            />
          )}
        />

        <WallPicker value={wall} onChange={(next) => setValue('wall', next)} />

        {me.consentsPending ? (
          <View style={styles.consents}>
            <Text style={styles.legend}>{t('welcome.consents.legend')}</Text>
            <Text style={styles.note}>{t('welcome.consents.intro')}</Text>
            <ConsentFields
              values={{
                acceptTerms: consents[0],
                acceptPrivacy: consents[1],
                isMinor: consents[2],
                guardianConsent: consents[3],
              }}
              onChange={onConsentChange}
              errors={{
                acceptTerms: fieldErrorText(errors.acceptTerms?.message),
                acceptPrivacy: fieldErrorText(errors.acceptPrivacy?.message),
                guardianConsent: fieldErrorText(errors.guardianConsent?.message),
              }}
            />
          </View>
        ) : null}

        <View style={styles.signOut}>
          <Text style={styles.note}>{t('welcome.notNow')}</Text>
          <Button variant="link" onPress={onSignOut}>
            {t('welcome.signOut')}
          </Button>
        </View>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  head: { gap: spacing[2] },
  title: { ...type('h2'), color: c.text },
  body: { ...type('body'), color: c.text },
  form: { gap: spacing[4] },
  usernameBlock: { gap: spacing[1] },
  consents: { gap: spacing[1] },
  legend: { ...type('label'), color: c.text },
  note: { ...type('small'), color: c.muted },
  signOut: { flexDirection: 'row', alignItems: 'center', gap: spacing[1], flexWrap: 'wrap' },
}));
