import { BRAND } from '@tuval/shared';

import type { Mail } from '../lib/mailer';

// Email copy follows the interface writing rules (DESIGN.md §8): plain verbs,
// say what happened and what to do, no apologies.

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

interface ActionEmail {
  to: string;
  name: string;
  subject: string;
  intro: string;
  action: string;
  url: string;
  footer: string;
}

function actionEmail({ to, name, subject, intro, action, url, footer }: ActionEmail): Mail {
  const greeting = name ? `Merhaba ${name},` : 'Merhaba,';

  const text = [greeting, '', intro, '', `${action}: ${url}`, '', footer, '', BRAND.name].join(
    '\n',
  );

  const html = `<!doctype html>
<html lang="tr">
  <body style="margin:0;padding:24px;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;font-size:16px;line-height:1.5;color:#1a1a1a;">
    <p>${escapeHtml(greeting)}</p>
    <p>${escapeHtml(intro)}</p>
    <p><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 18px;background:#1a1a1a;color:#ffffff;text-decoration:none;border-radius:6px;">${escapeHtml(action)}</a></p>
    <p style="font-size:14px;color:#555555;">Buton çalışmazsa bu bağlantıyı tarayıcına yapıştır:<br>${escapeHtml(url)}</p>
    <p style="font-size:14px;color:#555555;">${escapeHtml(footer)}</p>
    <p>${escapeHtml(BRAND.name)}</p>
  </body>
</html>`;

  return { to, subject, text, html };
}

export function verificationEmail(input: { to: string; name: string; url: string }): Mail {
  return actionEmail({
    ...input,
    subject: 'E-posta adresini doğrula',
    intro: `${BRAND.name} hesabını kullanmaya başlamak için e-posta adresini doğrula.`,
    action: 'E-posta adresimi doğrula',
    footer: 'Bağlantı 1 saat geçerli. Bu hesabı sen oluşturmadıysan bu e-postayı yok sayabilirsin.',
  });
}

export function resetPasswordEmail(input: { to: string; name: string; url: string }): Mail {
  return actionEmail({
    ...input,
    subject: 'Şifreni sıfırla',
    intro: `${BRAND.name} hesabın için şifre sıfırlama isteği aldık.`,
    action: 'Yeni şifre belirle',
    footer:
      'Bağlantı 1 saat geçerli. Bu isteği sen yapmadıysan bir şey yapmana gerek yok; şifren değişmez.',
  });
}
