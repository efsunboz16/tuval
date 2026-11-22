import type { Me } from '@tuval/shared';
import * as SecureStore from 'expo-secure-store';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { forgetPushDevice } from '@/features/push/push';

import { api } from './api';
import { authClient } from './auth';
import { signOutOfGoogle } from './google';
import { clearQueryCache } from './query';
import { sessionStatus, type SessionStatus } from './session-state';

/** The user id last seen with the welcome step done; lets the app open offline. */
const ONBOARDED_KEY = 'tuval_onboarded_user';

interface SessionValue {
  status: SessionStatus;
  /** The signed-in user as the session has it (also offline). */
  user: { id: string; name: string } | null;
  /** GET /me for that user; null while offline. */
  me: Me | null;
  /**
   * Asks GET /me again from scratch (after a failure, or once the welcome step is done).
   * The status is 'loading' meanwhile, so the screens start over.
   */
  reload: () => void;
  /**
   * Reads GET /me again in the background after a change (profile, wall, memberships):
   * the current answer stays until the new one arrives, and a failure keeps it.
   */
  refreshMe: () => Promise<void>;
  /** Takes a fresh /me from a response that already carries it (POST /me/onboarding). */
  acceptMe: (me: Me) => void;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

type MeState = { userId: string; value: Me | 'failed' } | null;

/**
 * Restores the stored session when the app opens and follows it: sign-in and sign-out
 * anywhere in the app show up here, and the root layout picks the screens from `status`.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const session = authClient.useSession();
  const user = session.data?.user ?? null;
  const userId = user?.id ?? null;

  const [me, setMe] = useState<MeState>(null);
  const [remembered, setRemembered] = useState<string | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    SecureStore.getItemAsync(ONBOARDED_KEY).then(setRemembered, () => setRemembered(null));
  }, []);

  const acceptMe = useCallback((value: Me) => {
    setMe({ userId: value.user.id, value });
    if (value.onboarded) {
      setRemembered(value.user.id);
      void SecureStore.setItemAsync(ONBOARDED_KEY, value.user.id).catch(() => undefined);
    }
  }, []);

  const signOut = useCallback(async () => {
    // First, while the session still works: the next account here gets none of these pushes.
    await forgetPushDevice().catch(() => undefined);
    await authClient.signOut().catch(() => undefined);
    await signOutOfGoogle();
    await clearQueryCache().catch(() => undefined);
    setMe(null);
    setRemembered(null);
    await SecureStore.deleteItemAsync(ONBOARDED_KEY).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (userId === null) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await api.me.$get();
        if (cancelled) return;
        // Read the status as a plain number: the typed client only knows the documented ones.
        const statusCode: number = res.status;
        if (statusCode === 401) {
          // The server no longer knows this session (revoked, expired): drop it here too.
          await signOut();
          return;
        }
        if (!res.ok) throw new Error(`GET /me ${res.status}`);
        acceptMe(await res.json());
      } catch {
        if (!cancelled) setMe({ userId, value: 'failed' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, attempt, acceptMe, signOut]);

  const reload = useCallback(() => {
    setMe(null);
    setAttempt((n) => n + 1);
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      const res = await api.me.$get();
      if (res.ok) acceptMe(await res.json());
    } catch {
      // Offline: the screens keep what they have; the next start reads it again.
    }
  }, [acceptMe]);

  const current = userId !== null && me?.userId === userId ? me.value : null;
  const status: SessionStatus =
    remembered === undefined
      ? 'loading'
      : sessionStatus({
          sessionPending: session.isPending,
          userId,
          me: current === null ? 'loading' : current === 'failed' ? 'failed' : current,
          rememberedOnboardedUserId: remembered,
        });

  const value = useMemo<SessionValue>(
    () => ({
      status,
      user: user ? { id: user.id, name: user.name } : null,
      me: current === null || current === 'failed' ? null : current,
      reload,
      refreshMe,
      acceptMe,
      signOut,
    }),
    [status, user, current, reload, refreshMe, acceptMe, signOut],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession outside SessionProvider');
  return value;
}
