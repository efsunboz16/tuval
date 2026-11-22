import { useLocalSearchParams } from 'expo-router';

import { LinkGate } from '@/components/link-gate';

/** A club invite link (ARCHITECTURE.md §8.4): tuval://davet/<token>. */
export default function InviteLinkGate() {
  const { token } = useLocalSearchParams<{ token: string }>();
  return <LinkGate address={`tuval://davet/${token}`} />;
}
