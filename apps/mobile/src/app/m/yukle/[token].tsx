import { useLocalSearchParams } from 'expo-router';

import { LinkGate } from '@/components/link-gate';

/** The web's "Eser ekle" QR code (ARCHITECTURE.md §8.2): tuval://m/yukle/<token>. */
export default function UploadLinkGate() {
  const { token } = useLocalSearchParams<{ token: string }>();
  return <LinkGate address={`tuval://m/yukle/${token}`} />;
}
