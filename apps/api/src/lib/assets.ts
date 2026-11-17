import { env } from '../env';

/**
 * Public URL of an object in the public bucket. Responses carry URLs, never storage keys,
 * so the bucket layout can change without breaking clients.
 */
export function publicAssetUrl(key: string | null): string | null {
  return key === null ? null : `${env.PUBLIC_ASSET_BASE_URL}/${key}`;
}
