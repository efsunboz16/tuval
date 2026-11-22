// A post's text on the phone (ROADMAP 8.7). The web's editor saves Tiptap JSON with
// headings, marks, links, images and embedded works; a phone keyboard writes plain text.
// The app edits the text only while it is plain: paragraphs (blank line between), line
// breaks, and headings written "## " / "### ". Anything richer stays the web's to edit,
// so a save from the phone never drops formatting.
import type { PostContentDoc } from '@tuval/shared';

interface Node {
  type: string;
  attrs?: Record<string, unknown>;
  content?: Node[];
  text?: string;
  marks?: unknown[];
}

/** The text of a paragraph or heading, with hard breaks as new lines; null if richer. */
function inlineText(nodes: Node[] | undefined): string | null {
  let text = '';
  for (const node of nodes ?? []) {
    if (node.type === 'hardBreak') text += '\n';
    else if (node.type === 'text' && !(node.marks && node.marks.length > 0))
      text += node.text ?? '';
    else return null;
  }
  return text;
}

/** The plain text of a post, or null when it holds what plain text cannot. */
export function docToText(doc: Record<string, unknown>): string | null {
  if (doc.type !== 'doc') return null;
  const blocks: string[] = [];
  for (const node of (doc.content as Node[] | undefined) ?? []) {
    const text = inlineText(node.content);
    if (text === null) return null;
    if (node.type === 'paragraph') {
      // An empty paragraph is just space between others.
      if (text.trim() !== '') blocks.push(text);
    } else if (node.type === 'heading') {
      const level = node.attrs?.level;
      if (level !== 2 && level !== 3) return null;
      blocks.push(`${level === 2 ? '##' : '###'} ${text}`);
    } else {
      return null;
    }
  }
  return blocks.join('\n\n');
}

function inline(text: string): Node[] {
  const content: Node[] = [];
  text.split('\n').forEach((line, index) => {
    if (index > 0) content.push({ type: 'hardBreak' });
    if (line !== '') content.push({ type: 'text', text: line });
  });
  return content;
}

/** Plain text as the editor's JSON: blank lines part paragraphs, "## " starts a heading. */
export function textToDoc(text: string): PostContentDoc {
  const content: Node[] = [];
  for (const raw of text.replace(/\r\n/g, '\n').split(/\n\s*\n/)) {
    const block = raw.replace(/^\n+|\s+$/g, '');
    if (block.trim() === '') continue;
    const heading = /^(#{2,3}) +(.*)$/s.exec(block);
    if (heading) {
      const level = heading[1] === '##' ? 2 : 3;
      // A heading is one line; whatever follows it in the block is a paragraph.
      const [first = '', ...rest] = (heading[2] ?? '').split('\n');
      content.push({ type: 'heading', attrs: { level }, content: inline(first.trim()) });
      if (rest.join('\n').trim() !== '') {
        content.push({ type: 'paragraph', content: inline(rest.join('\n').trim()) });
      }
    } else {
      content.push({ type: 'paragraph', content: inline(block) });
    }
  }
  return { type: 'doc', content } as PostContentDoc;
}
