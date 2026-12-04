/** A presigned PUT that did not go: `offline` when storage or the network gave out. */
export class StoragePutFailed extends Error {
  constructor(readonly offline: boolean) {
    super(offline ? 'storage unreachable' : 'storage refused the file');
    this.name = 'StoragePutFailed';
  }
}

/**
 * A presigned PUT straight to storage (ARCHITECTURE.md: the API never carries the bytes),
 * reporting how many bytes have gone. XHR rather than fetch: fetch has no upload progress.
 */
export function putToStorage(
  target: { url: string; headers: Record<string, string> },
  body: Blob,
  onProgress: (sent: number) => void = () => undefined,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('PUT', target.url);
    for (const [name, value] of Object.entries(target.headers)) {
      request.setRequestHeader(name, value);
    }
    request.upload.onprogress = (event) => onProgress(event.loaded);
    request.onload = () =>
      request.status >= 200 && request.status < 300
        ? resolve()
        : reject(new StoragePutFailed(request.status >= 500));
    request.onerror = () => reject(new StoragePutFailed(true));
    request.send(body);
  });
}
