import { Redirect } from 'expo-router';

/** The centre tab opens the upload flow (its button does); a link to the tab lands there too. */
export default function AddScreen() {
  return <Redirect href="/yukle" />;
}
