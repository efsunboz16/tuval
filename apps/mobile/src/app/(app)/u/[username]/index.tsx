import { useLocalSearchParams } from 'expo-router';

import { PortfolioScreen } from '@/components/portfolio/portfolio-screen';

/** Someone's portfolio (/@username on the web). */
export default function ProfileScreen() {
  const { username } = useLocalSearchParams<{ username: string }>();
  return <PortfolioScreen username={username} />;
}
