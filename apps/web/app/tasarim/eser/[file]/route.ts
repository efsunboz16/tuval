import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { devPagesEnabled } from '@/lib/dev-pages';

// Serves the fixture artwork images of the development pages (see _fixtures/).
// Kept out of public/ so they never ship as part of the real site.

const FILE_NAME = /^[a-z-]+-w\d+\.(avif|webp)$/;
const TYPES = { avif: 'image/avif', webp: 'image/webp' } as const;

export async function GET(_request: Request, { params }: RouteContext<'/tasarim/eser/[file]'>) {
  const { file } = await params;
  if (!devPagesEnabled() || !FILE_NAME.test(file)) return new Response(null, { status: 404 });

  const format = file.endsWith('.avif') ? 'avif' : 'webp';
  try {
    const body = await readFile(path.join(process.cwd(), 'app/tasarim/_fixtures/art', file));
    return new Response(new Uint8Array(body), {
      headers: { 'Content-Type': TYPES[format], 'Cache-Control': 'public, max-age=3600' },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
