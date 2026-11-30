/**
 * A server-sent events reader for a streamed response body (expo/fetch has no
 * EventSource). Feed it text as it arrives; it calls `onMessage` with each message's data
 * and `onRetry` with the server's reconnect delay. Comments (keep-alive pings) are skipped.
 */
export function createSseParser({
  onMessage,
  onRetry,
}: {
  onMessage: (data: string, id: string | null) => void;
  onRetry?: (ms: number) => void;
}) {
  let buffer = '';

  function dispatch(block: string) {
    const data: string[] = [];
    let id: string | null = null;
    for (const line of block.split('\n')) {
      if (line === '' || line.startsWith(':')) continue;
      const colon = line.indexOf(':');
      const field = colon === -1 ? line : line.slice(0, colon);
      let value = colon === -1 ? '' : line.slice(colon + 1);
      if (value.startsWith(' ')) value = value.slice(1);
      if (field === 'data') data.push(value);
      else if (field === 'id') id = value;
      else if (field === 'retry' && /^\d+$/.test(value)) onRetry?.(Number(value));
    }
    if (data.length > 0) onMessage(data.join('\n'), id);
  }

  return {
    push(text: string) {
      buffer += text.replace(/\r\n?/g, '\n');
      let end = buffer.indexOf('\n\n');
      while (end !== -1) {
        dispatch(buffer.slice(0, end));
        buffer = buffer.slice(end + 2);
        end = buffer.indexOf('\n\n');
      }
    },
  };
}
