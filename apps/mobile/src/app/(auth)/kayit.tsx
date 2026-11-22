import { zodResolver } from '@hookform/resolvers/zod';
import {
  authErrorKey,
  PASSWORD_MIN_LENGTH,
  signUpSchema,
  type AuthErrorKey,
  type SignUpInput,
} from '@tuval/shared';
import { Link, useRouter } from 'expo-router';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { Text, View } from 'react-native';

import { ConsentFields, type ConsentField } from '@/components/auth/consent-fields';
import { authErrorText, fieldErrorText } from '@/components/auth/messages';
import { Button } from '@/components/button';
import { FormMessage, TextField } from '@/components/form';
import { Screen } from '@/components/screen';
import { t } from '@/i18n';
import { authClient, VERIFIED_CALLBACK_PATH } from '@/lib/auth';
import { makeStyles, spacing, type } from '@/theme';

/** Hesap oluştur: the web's sign-up form, with the same declarations. */
export default function SignUpScreen() {
  const styles = useStyles();

  const router = useRouter();
  const [serverError, setServerError] = useState<AuthErrorKey | null>(null);

  const {
    control,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting, isSubmitted },
  } = useForm<SignUpInput>({
    resolver: zodResolver(signUpSchema),
    defaultValues: {
      name: '',
      email: '',
      password: '',
      acceptTerms: false,
      acceptPrivacy: false,
      isMinor: false,
      guardianConsent: false,
    },
  });
  const consents = useWatch({
    control,
    name: ['acceptTerms', 'acceptPrivacy', 'isMinor', 'guardianConsent'],
  });

  async function onSubmit(values: SignUpInput) {
    setServerError(null);
    // The declarations are read by the API's sign-up hook; they are not user columns, so
    // the request goes through $fetch. The Expo plugin turns the relative callback into
    // a tuval:// link, so the verified email opens the app's sign-in.
    const { error } = await authClient.$fetch('/sign-up/email', {
      method: 'POST',
      body: { ...values, callbackURL: VERIFIED_CALLBACK_PATH },
    });
    if (error) {
      setServerError(authErrorKey(error));
      return;
    }
    router.replace({ pathname: '/eposta-dogrula', params: { email: values.email } });
  }

  const onConsentChange = (field: ConsentField, value: boolean) =>
    setValue(field, value, { shouldValidate: isSubmitted });

  return (
    <Screen underHeader>
      <Text style={styles.title} accessibilityRole="header">
        {t('auth.signUp.title')}
      </Text>
      {serverError ? <FormMessage tone="error">{authErrorText(serverError)}</FormMessage> : null}

      <View style={styles.form}>
        <Controller
          control={control}
          name="name"
          render={({ field }) => (
            <TextField
              ref={field.ref}
              label={t('auth.fields.name')}
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              autoCapitalize="words"
              autoComplete="name"
              textContentType="name"
              error={fieldErrorText(errors.name?.message)}
            />
          )}
        />
        <Controller
          control={control}
          name="email"
          render={({ field }) => (
            <TextField
              ref={field.ref}
              label={t('auth.fields.email')}
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              textContentType="emailAddress"
              error={fieldErrorText(errors.email?.message)}
            />
          )}
        />
        <Controller
          control={control}
          name="password"
          render={({ field }) => (
            <TextField
              ref={field.ref}
              label={t('auth.fields.password')}
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              secureTextEntry
              autoComplete="new-password"
              textContentType="newPassword"
              hint={t('auth.fields.passwordHint', { min: PASSWORD_MIN_LENGTH })}
              error={fieldErrorText(errors.password?.message)}
            />
          )}
        />

        <Text style={styles.legend}>{t('auth.signUp.consentsLegend')}</Text>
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

      <View style={styles.actions}>
        <Button disabled={isSubmitting} onPress={() => void handleSubmit(onSubmit)()}>
          {isSubmitting ? t('auth.signUp.submitting') : t('auth.signUp.submit')}
        </Button>
        <View style={styles.switch}>
          <Text style={styles.muted}>{t('auth.signUp.haveAccount')}</Text>
          <Link href="/giris" replace asChild>
            <Button variant="link">{t('auth.signUp.signIn')}</Button>
          </Link>
        </View>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  title: { ...type('h2'), color: c.text },
  form: { gap: spacing[3] },
  legend: { ...type('label'), color: c.text, marginTop: spacing[1] },
  actions: { gap: spacing[2] },
  switch: { flexDirection: 'row', alignItems: 'center', gap: spacing[1], flexWrap: 'wrap' },
  muted: { ...type('body'), color: c.muted },
}));
