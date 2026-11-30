import type { LiveEventState } from '@tuval/shared';

/**
 * Reads a live channel's messages (server-sent events) as they come. `next()` waits for
 * the next state; `close()` hangs up as a browser would.
 */
export function sseReader(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const frames: string[] = [];

  async function next(timeoutMs = 5_000): Promise<LiveEventState> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const frame = frames.shift();
      if (frame !== undefined) {
        const data = frame
          .split('\n')
          .filter((line) => line.startsWith('data: '))
          .map((line) => line.slice('data: '.length))
          .join('\n');
        if (data) return JSON.parse(data) as LiveEventState;
        continue;
      }
      const left = deadline - Date.now();
      if (left <= 0) throw new Error('no live state in time');
      let timer: NodeJS.Timeout | undefined;
      const chunk = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('no live state in time')), left);
        }),
      ]).finally(() => clearTimeout(timer));
      if (chunk.done) throw new Error('the stream ended');
      buffer += decoder.decode(chunk.value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';
      frames.push(...parts);
    }
  }

  /** Waits for a state that satisfies `test`, skipping older ones. */
  async function until(
    test: (state: LiveEventState) => boolean,
    timeoutMs = 5_000,
  ): Promise<LiveEventState> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const state = await next(Math.max(1, deadline - Date.now()));
      if (test(state)) return state;
    }
  }

  return { next, until, close: () => reader.cancel().catch(() => {}) };
}
