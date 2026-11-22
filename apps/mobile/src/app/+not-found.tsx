import { Stack } from 'expo-router';

import { MessageScreen } from '@/components/error-screen';

/** A link to a page the app does not have, such as an old or mistyped deep link. */
export default function NotFoundScreen() {
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <MessageScreen title="errors.notFound.title" body="errors.notFound.body" />
    </>
  );
}
