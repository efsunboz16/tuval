import { describe, expect, it, vi } from 'vitest';

import { createSseParser } from './sse';

describe('createSseParser', () => {
  it('reads messages split anywhere across chunks', () => {
    const onMessage = vi.fn();
    const onRetry = vi.fn();
    const parser = createSseParser({ onMessage, onRetry });
    const stream = 'retry: 1000\n\ndata: {"a":1}\nid: 7\n\n: ping\n\ndata: {"b":\ndata: 2}\n\n';
    for (const chunk of [stream.slice(0, 5), stream.slice(5, 23), stream.slice(23)]) {
      parser.push(chunk);
    }
    expect(onRetry).toHaveBeenCalledWith(1000);
    expect(onMessage.mock.calls).toEqual([
      ['{"a":1}', '7'],
      ['{"b":\n2}', null],
    ]);
  });

  it('accepts CRLF line ends and holds an unfinished message', () => {
    const onMessage = vi.fn();
    const parser = createSseParser({ onMessage });
    parser.push('data: x\r\n\r\ndata: y');
    expect(onMessage.mock.calls).toEqual([['x', null]]);
    parser.push('\n\n');
    expect(onMessage.mock.calls).toEqual([
      ['x', null],
      ['y', null],
    ]);
  });
});
