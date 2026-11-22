import { addNetworkStateListener } from 'expo-network';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useSession } from '@/lib/session';

import { drain, setQueueOwner, useUploadQueue } from './queue';
import { settleWebSession, useStoredWebSession } from './web-session';

/**
 * Keeps the upload queue moving while the app is signed in: on start, when the app comes
 * back to the foreground and when the connection returns. A web connection the artist
 * finished is closed once its works are through. Renders nothing.
 */
export function UploadQueueRunner() {
  const { user } = useSession();
  const userId = user?.id ?? null;
  const { items } = useUploadQueue(userId);
  const webSession = useStoredWebSession();

  useEffect(() => {
    void settleWebSession(userId, items);
  }, [userId, items, webSession]);

  useEffect(() => {
    setQueueOwner(userId);
    return () => setQueueOwner(null);
  }, [userId]);

  useEffect(() => {
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'active') void drain();
    });
    const network = addNetworkStateListener(({ isInternetReachable, isConnected }) => {
      if (isConnected && isInternetReachable !== false) void drain();
    });
    return () => {
      app.remove();
      network.remove();
    };
  }, []);

  return null;
}
