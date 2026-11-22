import { splitPostHtml, type ArtworkSummary } from '@tuval/shared';
import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { Fragment, useState, type ReactNode } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';

import { ArtworkImage } from '@/components/art/artwork-image';
import { WallLabel } from '@/components/art/wall-label';
import { altText } from '@/lib/artwork-text';
import { parsePostHtml, textOf, type HtmlNode } from '@/lib/post-html';
import { makeStyles, spacing, type, useColors } from '@/theme';

interface PostBodyProps {
  html: string;
  /** The embedded works the API still shows; placeholders without one are left out. */
  artworks: ArtworkSummary[];
  width: number;
  onOpenArtwork: (artwork: ArtworkSummary) => void;
}

type Styles = ReturnType<typeof useStyles>;

function openLink(href: string) {
  if (href.startsWith('mailto:')) void Linking.openURL(href);
  else void WebBrowser.openBrowserAsync(href);
}

/** Inline content (text, bold, italic, links, line breaks) as nested Text. */
function inline(nodes: HtmlNode[], keyPrefix: string, styles: Styles): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}.${index}`;
    if (node.kind === 'text') return node.text;
    switch (node.tag) {
      case 'strong':
        return (
          <Text key={key} style={styles.strong}>
            {inline(node.children, key, styles)}
          </Text>
        );
      case 'em':
        return (
          <Text key={key} style={styles.em}>
            {inline(node.children, key, styles)}
          </Text>
        );
      case 'a': {
        const href = node.attrs.href;
        return (
          <Text
            key={key}
            style={styles.link}
            {...(href ? { accessibilityRole: 'link' as const, onPress: () => openLink(href) } : {})}
          >
            {inline(node.children, key, styles)}
          </Text>
        );
      }
      case 'br':
        return '\n';
      default:
        return <Fragment key={key}>{inline(node.children, key, styles)}</Fragment>;
    }
  });
}

/** A picture inside a post: its size is known only once it has loaded. */
function PostImage({ src, alt, width }: { src: string; alt: string; width: number }) {
  const [ratio, setRatio] = useState(4 / 3);
  return (
    <Image
      source={{ uri: src }}
      contentFit="contain"
      cachePolicy="disk"
      accessibilityLabel={alt}
      onLoad={(event) => {
        const { width: w, height: h } = event.source;
        if (w > 0 && h > 0) setRatio(w / h);
      }}
      style={{ width, height: width / ratio }}
    />
  );
}

function Block({ node, width, path }: { node: HtmlNode; width: number; path: string }): ReactNode {
  const styles = useStyles();

  if (node.kind === 'text') return <Text style={styles.paragraph}>{node.text}</Text>;
  switch (node.tag) {
    case 'h2':
      return (
        <Text style={styles.h2} accessibilityRole="header">
          {inline(node.children, path, styles)}
        </Text>
      );
    case 'h3':
      return (
        <Text style={styles.h3} accessibilityRole="header">
          {inline(node.children, path, styles)}
        </Text>
      );
    case 'blockquote':
      return (
        <View style={styles.quote}>
          {node.children.map((child, index) => (
            <Block key={index} node={child} width={width - spacing[3]} path={`${path}.${index}`} />
          ))}
        </View>
      );
    case 'ul':
    case 'ol':
      return (
        <View style={styles.list} accessibilityRole="list">
          {node.children
            .filter((child) => child.kind === 'element' && child.tag === 'li')
            .map((item, index) => (
              <View key={index} style={styles.item}>
                <Text style={styles.paragraph}>{node.tag === 'ol' ? `${index + 1}.` : '•'}</Text>
                <Text style={[styles.paragraph, styles.itemText]}>
                  {item.kind === 'element'
                    ? inline(item.children, `${path}.${index}`, styles)
                    : null}
                </Text>
              </View>
            ))}
        </View>
      );
    case 'hr':
      return <View style={styles.rule} />;
    case 'img':
      return <PostImage src={node.attrs.src ?? ''} alt={node.attrs.alt ?? ''} width={width} />;
    default:
      // p, and inline content that sits outside a paragraph.
      return textOf([node]).trim() === '' ? null : (
        <Text style={styles.paragraph}>
          {inline(
            node.kind === 'element' && node.tag === 'p' ? node.children : [node],
            path,
            styles,
          )}
        </Text>
      );
  }
}

/**
 * A post's body drawn with native views (ROADMAP 8.3): the HTML the API sanitised, cut at
 * the artwork placeholders, each placeholder replaced by the work and its wall label.
 */
export function PostBody({ html, artworks, width, onOpenArtwork }: PostBodyProps) {
  const styles = useStyles();
  const c = useColors();

  const byId = new Map(artworks.map((artwork) => [artwork.id, artwork]));
  return (
    <View style={styles.body}>
      {splitPostHtml(html).map((part, partIndex) => {
        if (part.kind === 'artwork') {
          const artwork = byId.get(part.id);
          if (!artwork) return null;
          return (
            <Pressable
              key={`a${partIndex}`}
              accessibilityRole="link"
              accessibilityLabel={altText(artwork)}
              onPress={() => onOpenArtwork(artwork)}
              style={styles.figure}
            >
              <ArtworkImage image={artwork.image} alt={altText(artwork)} width={width} />
              <WallLabel artwork={artwork} theme={c.wallTheme} compact />
            </Pressable>
          );
        }
        return parsePostHtml(part.html).map((node, index) => (
          <Block
            key={`h${partIndex}.${index}`}
            node={node}
            width={width}
            path={`${partIndex}.${index}`}
          />
        ));
      })}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  body: { gap: spacing[3] },
  paragraph: { ...type('prose'), fontSize: 18, lineHeight: 29, color: c.text },
  strong: { fontWeight: '700' },
  em: { fontStyle: 'italic' },
  link: { textDecorationLine: 'underline' },
  h2: { ...type('h3'), color: c.text, marginTop: spacing[2] },
  h3: { ...type('title'), color: c.text, marginTop: spacing[1] },
  quote: {
    borderLeftWidth: 3,
    borderColor: c.accent,
    paddingLeft: spacing[2],
    gap: spacing[2],
  },
  list: { gap: spacing[1] },
  item: { flexDirection: 'row', gap: spacing[1] },
  itemText: { flex: 1 },
  rule: { height: 1, backgroundColor: c.cetvel },
  figure: { gap: spacing[1], paddingVertical: spacing[2], backgroundColor: c.wallTheme.background },
}));
