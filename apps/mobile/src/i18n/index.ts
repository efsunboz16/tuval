import tr from './tr.json';

// Interface text lives here, never in components (CLAUDE.md). A few screens need no
// library yet; the choice is made when the screens grow (ROADMAP 8.2).

type Messages = typeof tr;
type Leaves<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

export type MessageKey = Leaves<Messages>;

/** The Turkish text for `key`, such as `t('connection.retry')`. */
export function t(key: MessageKey): string {
  let node: unknown = tr;
  for (const part of key.split('.')) {
    node = (node as Record<string, unknown>)[part];
  }
  if (typeof node !== 'string') throw new Error(`Missing message: ${key}`);
  return node;
}
