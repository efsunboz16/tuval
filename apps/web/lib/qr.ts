/** A QR code as an SVG data URL; dark on white whatever the theme, so phones read it. */
export async function qrDataUrl(url: string): Promise<string> {
  const { default: QRCode } = await import('qrcode');
  const svg = await QRCode.toString(url, {
    type: 'svg',
    errorCorrectionLevel: 'M',
    margin: 2,
    color: { dark: '#1b1b1b', light: '#ffffff' },
  });
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** "123 456": a join code read out in two halves. */
export const spacedCode = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;
