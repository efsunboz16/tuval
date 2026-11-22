import { router } from 'expo-router';

import { QrScanner } from '@/components/qr-scanner';
import { t } from '@/i18n';
import { screenOf } from '@/lib/app-link';

/** "Web'e bağlan": the web's "Eser ekle" QR code; a club invite code works too. */
export default function ScanScreen() {
  return (
    <QrScanner
      title={t('upload.scan.title')}
      lead={t('upload.scan.lead')}
      notOursText={t('upload.scan.notOurs')}
      onLink={(link) => {
        if (link.kind === 'upload') {
          router.replace({ pathname: '/yukle/baglan', params: { token: link.token } });
        } else {
          router.dismissTo('/');
          router.push(screenOf(link));
        }
      }}
    />
  );
}
