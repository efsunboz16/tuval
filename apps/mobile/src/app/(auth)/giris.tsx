import { zodResolver } from '@hookform/resolvers/zod';
import { authErrorKey, signInSchema, type AuthErrorKey, type SignInInput } from '@tuval/shared';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Text, View } from 'react-native';

import { GoogleButton } from '@/components/auth/google-button';
import { authErrorText, fieldErrorText } from '@/components/auth/messages';
import { Button } from '@/components/button';
import { FormMessage, TextField } from '@/components/form';
import { Screen } from '@/components/screen';
import { t } from '@/i18n';
import { authClient } from '@/lib/auth';
import { webBaseUrl } from '@/lib/config';
import { makeStyles, spacing, type } from '@/theme';

/** E-posta ve şifreyle giriş. The verification link lands here with `?dogrulandi=1`. */
export default function SignInScreen() {
  const styles = useStyles();

  const router = useRouter();
  const { dogrulandi } = useLocalSearchParams<{ dogrulandi?: string }>();
  const [serverError, setServerError] = useState<AuthErrorKey | null>(null);

  const {
    control,
    handleSubmit,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<SignInInput>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: '', password: '' },
  });

  async function onSubmit(values: SignInInput) {
    setServerError(null);
    const { error } = await authClient.signIn.email(values);
    // On success the session changes and the root layout opens the right screen.
    if (error) setServerError(authErrorKey(error));
  }

  return (
    <Screen underHeader>
      <Text style={styles.title} accessibilityRole="header">
        {t('auth.signIn.title')}
      </Text>

      {dogrulandi === '1' && !serverError ? (
        <FormMessage tone="success">{t('auth.signIn.verified')}</FormMessage>
      ) : null}
      {serverError ? <FormMessage tone="error">{authErrorText(serverError)}</FormMessage> : null}
      {serverError === 'emailNotVerified' ? (
        <Button
          variant="link"
          onPress={() =>
            router.push({ pathname: '/eposta-dogrula', params: { email: getValues('email') } })
          }
        >
          {t('auth.signIn.resend')}
        </Button>
      ) : null}

      <View style={styles.form}>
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
              autoComplete="current-password"
              textContentType="password"
              onSubmitEditing={() => void handleSubmit(onSubmit)()}
              error={fieldErrorText(errors.password?.message)}
            />
          )}
        />
        <Button
          variant="link"
          onPress={() => void WebBrowser.openBrowserAsync(`${webBaseUrl()}/sifre-sifirla`)}
        >
          {t('auth.signIn.forgot')}
        </Button>
      </View>

      <View style={styles.actions}>
        <Button disabled={isSubmitting} onPress={() => void handleSubmit(onSubmit)()}>
          {isSubmitting ? t('auth.signIn.submitting') : t('auth.signIn.submit')}
        </Button>
        <Text style={styles.or}>{t('auth.or')}</Text>
        <GoogleButton />
        <View style={styles.switch}>
          <Text style={styles.muted}>{t('auth.signIn.noAccount')}</Text>
          <Link href="/kayit" replace asChild>
            <Button variant="link">{t('auth.signIn.createAccount')}</Button>
          </Link>
        </View>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  title: { ...type('h2'), color: c.text },
  form: { gap: spacing[3] },
  actions: { gap: spacing[2] },
  or: { ...type('small'), color: c.muted, textAlign: 'center' },
  switch: { flexDirection: 'row', alignItems: 'center', gap: spacing[1], flexWrap: 'wrap' },
  muted: { ...type('body'), color: c.muted },
}));
