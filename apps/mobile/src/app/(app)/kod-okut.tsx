import { router } from 'expo-router';

import { QrScanner } from '@/components/qr-scanner';
import { t } from '@/i18n';
import { screenOf } from '@/lib/app-link';

/**
 * "QR ile katıl" on the Kulüpler tab: a club's invite code opens its invite page. The
 * web's "Eser ekle" code works here too and goes on to the upload flow.
 */
export default function JoinScanScreen() {
  return (
    <QrScanner
      title={t('clubs.scan.title')}
      lead={t('clubs.scan.lead')}
      notOursText={t('clubs.scan.notOurs')}
      onLink={(link) => router.replace(screenOf(link))}
    />
  );
}
