import type { PortfolioData } from './schema';

/** What every new artist starts with: a white-cube wall hung salon style. */
export function defaultPortfolio(): PortfolioData {
  return {
    root: { props: { wall: 'gesso', hanging: 'salon', label: 'kunye' } },
    content: [
      { type: 'Hero', props: { id: 'hero', layout: 'portrait-left' } },
      { type: 'Gallery', props: { id: 'gallery', source: 'all', hanging: 'inherit' } },
      { type: 'About', props: { id: 'about' } },
      { type: 'Contact', props: { id: 'contact', showLinks: true } },
    ],
  };
}
