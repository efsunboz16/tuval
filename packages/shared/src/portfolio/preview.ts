import { portfolioDataSchema, type PortfolioData } from './schema';

/**
 * Unsaved portfolio data in a URL-safe string (JSON, UTF-8, base64url), for the panel's
 * live preview. Decoding validates with the same schema the API saves with.
 */

export function encodePortfolioPreview(data: PortfolioData): string {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The settings carried by `value`, or null when they are missing or not valid. */
export function decodePortfolioPreview(value: string | undefined): PortfolioData | null {
  if (!value) return null;
  try {
    const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const parsed = portfolioDataSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
