import type { ArtworkSummary, PortfolioBlock, PublicProfile } from '@tuval/shared';
import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ArtworkImage } from '@/components/art/artwork-image';
import { GridHang, LineHang, SalonColumns } from '@/components/art/hangings';
import { WallLabel } from '@/components/art/wall-label';
import { t } from '@/i18n';
import { altText } from '@/lib/artwork-text';
import { spacing, type, walls, type WallTheme } from '@/theme';

interface PortfolioViewProps {
  profile: PublicProfile;
  artworks: ArtworkSummary[];
  /** Inner width of the page in points. */
  width: number;
  onOpen: (artwork: ArtworkSummary) => void;
  /** Extra content under the hero (the owner's sign-out on the Profil tab). */
  footer?: ReactNode;
}

/**
 * A portfolio as its owner arranged it (ROADMAP 8.3): the stored blocks in order on the
 * chosen wall, hidden and empty blocks left out, as the web's PortfolioView does.
 */
export function PortfolioView({ profile, artworks, width, onOpen, footer }: PortfolioViewProps) {
  const theme = walls[profile.wall];
  const settings = profile.portfolio.root.props;
  const context = { profile, artworks, width, theme, onOpen, settings };

  return (
    <View style={[styles.page, { backgroundColor: theme.background }]}>
      {profile.portfolio.content
        .filter((block) => block.props.hidden !== true)
        .map((block) => (
          <Block key={block.props.id} block={block} context={context} />
        ))}
      {footer}
    </View>
  );
}

interface Context {
  profile: PublicProfile;
  artworks: ArtworkSummary[];
  width: number;
  theme: WallTheme;
  onOpen: (artwork: ArtworkSummary) => void;
  settings: PublicProfile['portfolio']['root']['props'];
}

function Block({ block, context }: { block: PortfolioBlock; context: Context }) {
  const { profile, artworks, width, theme, onOpen, settings } = context;
  switch (block.type) {
    case 'Hero':
      return <Hero profile={profile} theme={theme} centered={block.props.layout === 'centered'} />;
    case 'Gallery': {
      const hanging = block.props.hanging === 'inherit' ? settings.hanging : block.props.hanging;
      if (artworks.length === 0) {
        return (
          <Text style={[styles.body, { color: theme.text }]}>
            {profile.isOwner ? t('portfolio.emptyOwn') : t('portfolio.empty')}
          </Text>
        );
      }
      const props = { artworks, width, theme, label: settings.label, onOpen, showArtist: false };
      return (
        <View style={styles.block}>
          <Heading theme={theme}>{t('portfolio.artworks')}</Heading>
          {hanging === 'line' ? (
            <LineHang {...props} />
          ) : hanging === 'grid' ? (
            <GridHang {...props} />
          ) : (
            <SalonColumns {...props} />
          )}
        </View>
      );
    }
    case 'Featured': {
      const artwork = artworks.find((item) => item.id === block.props.artworkId);
      if (!artwork) return null;
      return (
        <View style={styles.block}>
          <Heading theme={theme}>{t('portfolio.featured')}</Heading>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={altText(artwork)}
            onPress={() => onOpen(artwork)}
          >
            <ArtworkImage image={artwork.image} alt={altText(artwork)} width={width} />
          </Pressable>
          <WallLabel artwork={artwork} variant={settings.label} theme={theme} showArtist={false} />
        </View>
      );
    }
    case 'About':
      if (!profile.bio && !profile.school) return null;
      return (
        <Cell theme={theme} title={t('portfolio.about')}>
          {profile.bio ? (
            <Text style={[styles.prose, { color: theme.text }]}>{profile.bio}</Text>
          ) : null}
          {profile.school ? (
            <Text style={[styles.body, { color: theme.muted }]}>{profile.school}</Text>
          ) : null}
        </Cell>
      );
    case 'Text':
      if (block.props.body.trim() === '') return null;
      return (
        <Cell theme={theme}>
          <Text style={[styles.prose, { color: theme.text }]}>{block.props.body}</Text>
        </Cell>
      );
    case 'Contact':
      if (!block.props.showLinks || profile.links.length === 0) return null;
      return (
        <Cell theme={theme} title={t('portfolio.contact')}>
          {profile.links.map((link) => (
            <Pressable
              key={link.url}
              accessibilityRole="link"
              onPress={() => void WebBrowser.openBrowserAsync(link.url)}
              hitSlop={8}
              style={styles.link}
            >
              <Text style={[styles.body, styles.underline, { color: theme.text }]}>
                {link.label}
              </Text>
            </Pressable>
          ))}
        </Cell>
      );
    case 'Clubs':
      // Club memberships are not on the public profile yet (as on the web).
      return null;
  }
}

function Hero({
  profile,
  theme,
  centered,
}: {
  profile: PublicProfile;
  theme: WallTheme;
  centered: boolean;
}) {
  const name = `${profile.firstName} ${profile.lastName}`.trim();
  const subtitle = [profile.title, profile.city].filter(Boolean).join(', ');
  return (
    <View style={[styles.hero, centered && styles.heroCentered]}>
      {profile.avatarUrl ? (
        <Image
          source={{ uri: profile.avatarUrl }}
          contentFit="cover"
          cachePolicy="disk"
          accessibilityLabel={name}
          style={styles.avatar}
        />
      ) : null}
      <Text
        style={[styles.name, centered && styles.center, { color: theme.text }]}
        accessibilityRole="header"
      >
        {name}
      </Text>
      {subtitle ? (
        <Text style={[styles.subtitle, centered && styles.center, { color: theme.muted }]}>
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
}

function Heading({ theme, children }: { theme: WallTheme; children: string }) {
  return <Text style={[styles.heading, { color: theme.muted }]}>{children}</Text>;
}

/** Text blocks sit in ruled cells (DESIGN.md §5.3), lines in the wall's text colour. */
function Cell({
  theme,
  title,
  children,
}: {
  theme: WallTheme;
  title?: string;
  children: ReactNode;
}) {
  return (
    <View style={[styles.cell, { borderColor: theme.text }]}>
      {title ? <Heading theme={theme}>{title}</Heading> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: spacing[5], padding: spacing[3], paddingBottom: spacing[6] },
  block: { gap: spacing[2] },
  hero: { gap: spacing[1], paddingTop: spacing[3] },
  heroCentered: { alignItems: 'center' },
  center: { textAlign: 'center' },
  avatar: { width: 96, height: 96, borderRadius: 48, marginBottom: spacing[1] },
  name: { ...type('h1'), fontSize: 40, lineHeight: 44 },
  subtitle: { ...type('h3'), fontWeight: '400' },
  heading: { ...type('label') },
  cell: { borderTopWidth: 1, paddingTop: spacing[2], gap: spacing[1] },
  prose: { ...type('prose'), fontSize: 18, lineHeight: 29 },
  body: { ...type('body') },
  underline: { textDecorationLine: 'underline' },
  link: { minHeight: 44, justifyContent: 'center' },
});
