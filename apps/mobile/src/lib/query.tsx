import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { focusManager, QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import Constants from 'expo-constants';
import { useEffect, type ReactNode } from 'react';
import { AppState } from 'react-native';

const DAY = 24 * 60 * 60 * 1000;

/**
 * Server data for the reading screens (ROADMAP 8.3). Answers are kept on the device for a
 * day, so the app opens with the last feed, portfolio or post even offline, then
 * refreshes. Only successful answers are written; a new app version starts empty.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60 * 1000,
      // Must outlive the persisted copy, or restored entries are dropped at once.
      gcTime: DAY,
      retry: 1,
    },
  },
});

const persister = createAsyncStoragePersister({
  storage: AsyncStorage,
  key: 'tuval.query-cache',
  throttleTime: 1000,
});

/** Forgets every cached answer, here and on disk (sign-out: the next person sees none). */
export async function clearQueryCache(): Promise<void> {
  queryClient.clear();
  await persister.removeClient();
}

function useRefetchOnForeground() {
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      focusManager.setFocused(state === 'active');
    });
    return () => subscription.remove();
  }, []);
}

export function QueryProvider({ children }: { children: ReactNode }) {
  useRefetchOnForeground();
  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister,
        maxAge: DAY,
        buster: Constants.expoConfig?.version ?? '0',
        dehydrateOptions: {
          // `meta: { persist: false }`: answers that hold a secret link's details (invites).
          shouldDehydrateQuery: (query) =>
            query.state.status === 'success' && query.meta?.persist !== false,
        },
      }}
    >
      {children}
    </PersistQueryClientProvider>
  );
}
