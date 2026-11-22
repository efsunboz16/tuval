import * as WebBrowser from 'expo-web-browser';
import { Text, View } from 'react-native';

import { Checkbox } from '@/components/form';
import { splitLink, t, type MessageKey } from '@/i18n';
import { webBaseUrl } from '@/lib/config';
import { makeStyles, spacing, type } from '@/theme';

export type ConsentField = 'acceptTerms' | 'acceptPrivacy' | 'isMinor' | 'guardianConsent';
export type ConsentValues = Record<ConsentField, boolean>;

interface ConsentFieldsProps {
  values: ConsentValues;
  onChange: (field: ConsentField, value: boolean) => void;
  errors: Partial<Record<ConsentField, string | undefined>>;
}

const LEGAL_PAGES = {
  acceptTerms: '/kullanim-sartlari',
  acceptPrivacy: '/kvkk',
} as const;

function LinkedLabel({ messageKey, path }: { messageKey: MessageKey; path: string }) {
  const styles = useStyles();

  const { before, link, after } = splitLink(t(messageKey));
  return (
    <>
      {before}
      <Text
        accessibilityRole="link"
        style={styles.link}
        onPress={() => void WebBrowser.openBrowserAsync(`${webBaseUrl()}${path}`)}
      >
        {link}
      </Text>
      {after}
    </>
  );
}

const plain = (key: MessageKey) => t(key).replace(/<\/?link>/g, '');

/** The sign-up declarations (terms, privacy notice, minor + guardian), as on the web. */
export function ConsentFields({ values, onChange, errors }: ConsentFieldsProps) {
  const styles = useStyles();

  return (
    <View style={styles.group} accessibilityRole="none">
      <Checkbox
        checked={values.acceptTerms}
        onChange={(value) => onChange('acceptTerms', value)}
        accessibilityLabel={plain('auth.signUp.acceptTerms')}
        error={errors.acceptTerms}
      >
        <LinkedLabel messageKey="auth.signUp.acceptTerms" path={LEGAL_PAGES.acceptTerms} />
      </Checkbox>
      <Checkbox
        checked={values.acceptPrivacy}
        onChange={(value) => onChange('acceptPrivacy', value)}
        accessibilityLabel={plain('auth.signUp.acceptPrivacy')}
        error={errors.acceptPrivacy}
      >
        <LinkedLabel messageKey="auth.signUp.acceptPrivacy" path={LEGAL_PAGES.acceptPrivacy} />
      </Checkbox>
      <Checkbox
        checked={values.isMinor}
        onChange={(value) => onChange('isMinor', value)}
        accessibilityLabel={t('auth.signUp.isMinor')}
      >
        {t('auth.signUp.isMinor')}
      </Checkbox>
      {values.isMinor ? (
        <Checkbox
          checked={values.guardianConsent}
          onChange={(value) => onChange('guardianConsent', value)}
          accessibilityLabel={t('auth.signUp.guardianConsent')}
          error={errors.guardianConsent}
        >
          {t('auth.signUp.guardianConsent')}
        </Checkbox>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  group: { gap: spacing[1] },
  link: { ...type('body'), color: c.text, textDecorationLine: 'underline' },
}));
