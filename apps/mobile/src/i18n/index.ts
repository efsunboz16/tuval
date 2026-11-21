import tr from './tr.json';

// Interface text lives here, never in components (CLAUDE.md). The app is Turkish only;
// a library comes when a second language does.

type Messages = typeof tr;
type Leaves<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

export type MessageKey = Leaves<Messages>;

/** Fills `{name}` placeholders; an unknown placeholder stays as written. */
export function format(text: string, values: Record<string, string | number> = {}): string {
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in values ? String(values[name]) : match,
  );
}

/** The Turkish text for `key`, such as `t('auth.signIn.submit')` or `t('welcome.title', { name })`. */
export function t(key: MessageKey, values?: Record<string, string | number>): string {
  let node: unknown = tr;
  for (const part of key.split('.')) {
    node = (node as Record<string, unknown>)[part];
  }
  if (typeof node !== 'string') throw new Error(`Missing message: ${key}`);
  return format(node, values);
}

/** Splits "<link>Kullanım şartlarını</link> kabul ediyorum." into the text around the link. */
export function splitLink(text: string): { before: string; link: string; after: string } {
  const match = /^(.*?)<link>(.*?)<\/link>(.*)$/s.exec(text);
  if (!match) return { before: text, link: '', after: '' };
  const [, before = '', link = '', after = ''] = match;
  return { before, link, after };
}
