import { getTranslations } from 'next-intl/server';

import { PANEL_NAV } from './nav-items';
import { NavLink } from './nav-link';

/**
 * Panel sections (DESIGN.md §5.3: plain, no decoration). A vertical list beside
 * the content from 1024px; above the content, a single scrolling row below that.
 * The current section is marked with the kadmiyum bar, as in tabs.
 */
export async function PanelNav() {
  const t = await getTranslations('panelNav');

  return (
    <nav aria-label={t('label')} className="max-lg:-mx-(--page-margin) max-lg:border-b">
      <ul className="flex gap-6 overflow-x-auto px-(--page-margin) [scrollbar-width:none] lg:flex-col lg:gap-0 lg:px-0">
        {PANEL_NAV.map((item) => (
          <li key={item.href} className="shrink-0">
            <NavLink
              href={item.href}
              exact={item.exact}
              className="flex h-11 items-center border-transparent type-label whitespace-nowrap text-muted-foreground transition-colors duration-(--duration-quick) ease-standard hover:text-foreground aria-[current=page]:border-kadmiyum aria-[current=page]:text-foreground max-lg:-mb-px max-lg:border-b-[3px] lg:border-l-[3px] lg:pl-4"
            >
              {t(item.label)}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
