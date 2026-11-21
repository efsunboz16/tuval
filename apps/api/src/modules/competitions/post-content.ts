import { POST_ARTWORK_NODE, POST_EXCERPT_MAX, type PostContentDoc } from '@tuval/shared';

/**
 * The text of a competition's own posts (ROADMAP 6.7): the announcement repeats the
 * description and rules; the results list the placings with their works. Built from what
 * the club typed, so no fixed wording lives here: the magazine's type badge says what the
 * post is, and its page links to the competition.
 */

type Inline =
  { type: 'text'; text: string; marks?: { type: 'bold' | 'italic' }[] } | { type: 'hardBreak' };

/** A paragraph keeping the typed line breaks. */
function paragraph(text: string) {
  const content: Inline[] = [];
  text.split(/\r?\n/).forEach((line, index) => {
    if (index > 0) content.push({ type: 'hardBreak' });
    if (line.trim() !== '') content.push({ type: 'text', text: line });
  });
  return { type: 'paragraph' as const, content };
}

export function announcementContent(description: string[], rules: string[]): PostContentDoc {
  const content: PostContentDoc['content'] = description.map(paragraph);
  if (rules.length > 0) {
    content.push({
      type: 'bulletList',
      content: rules.map((rule) => ({ type: 'listItem', content: [paragraph(rule)] })),
    });
  }
  return { type: 'doc', content };
}

export interface Placing {
  award: string;
  artistName: string;
  artworkTitle: string;
  artworkId: string;
}

/** "Birincilik — Elif Aydın, Sabah Kuşları" and the work below, for each placing. */
export function resultsContent(placings: Placing[]): PostContentDoc {
  return {
    type: 'doc',
    content: placings.flatMap((placing) => [
      {
        type: 'paragraph' as const,
        content: [
          { type: 'text' as const, text: placing.award, marks: [{ type: 'bold' as const }] },
          { type: 'text' as const, text: ` — ${placing.artistName}, ` },
          {
            type: 'text' as const,
            text: placing.artworkTitle,
            marks: [{ type: 'italic' as const }],
          },
        ],
      },
      { type: POST_ARTWORK_NODE, attrs: { id: placing.artworkId } },
    ]),
  };
}

/** The first paragraph, cut at a word to fit an excerpt. */
export function excerptOf(description: string[]): string | null {
  const first = description[0]?.replace(/\s+/g, ' ').trim();
  if (!first) return null;
  if (first.length <= POST_EXCERPT_MAX) return first;
  const cut = first.slice(0, POST_EXCERPT_MAX - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > POST_EXCERPT_MAX / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
