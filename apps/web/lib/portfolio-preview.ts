import { encodePortfolioPreview, type PortfolioData } from '@tuval/shared';

/**
 * The panel's live preview (ROADMAP 4.8): unsaved settings travel to the preview page in
 * its address. The page validates them and renders them only for the signed-in owner.
 */
export const PORTFOLIO_PREVIEW_PATH = '/onizleme/portfolyo';

export function portfolioPreviewUrl(data: PortfolioData): string {
  return `${PORTFOLIO_PREVIEW_PATH}?veri=${encodePortfolioPreview(data)}`;
}
