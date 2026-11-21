import type { Href } from 'expo-router';

/**
 * Where the app stands with the account, from the cached session and GET /me. The root
 * layout shows one group of screens per status (Stack.Protected).
 */
export type SessionStatus = 'loading' | 'signedOut' | 'welcome' | 'ready' | 'unreachable';

export interface SessionInputs {
  /** The stored session is still being read or refreshed. */
  sessionPending: boolean;
  /** Id of the signed-in user, or null when there is no session. */
  userId: string | null;
  /** The last GET /me answer for this user: its welcome flag, or why there is none. */
  me: { onboarded: boolean } | 'loading' | 'failed';
  /** The user id last seen with the welcome step done (kept on the device), for offline. */
  rememberedOnboardedUserId: string | null;
}

export function sessionStatus(input: SessionInputs): SessionStatus {
  if (input.userId === null) return input.sessionPending ? 'loading' : 'signedOut';
  if (input.me === 'loading') return 'loading';
  if (input.me === 'failed') {
    // Offline or the API is down: a person who had finished the welcome step on this
    // phone keeps using the app; anyone else needs the API to go on.
    return input.rememberedOnboardedUserId === input.userId ? 'ready' : 'unreachable';
  }
  return input.me.onboarded ? 'ready' : 'welcome';
}

/** The screen each status opens on. */
export const HOME_OF: Record<Exclude<SessionStatus, 'loading'>, Href> = {
  signedOut: '/karsilama',
  welcome: '/hosgeldin',
  ready: '/',
  unreachable: '/baglanti',
};
