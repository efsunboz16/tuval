import { BRAND, type Notification } from '@tuval/shared';

/**
 * The words of each push (ROADMAP 8.8), the same lines as the web's notification list
 * (`apps/web/messages/tr.json`, `notifications.line.*`). They are written here because the
 * phone shows a push itself while the app is closed; like the e-mails (`auth/emails.ts`),
 * they are Turkish only for now.
 */
export function pushTextOf(notification: Notification): { title: string; body: string } {
  const n = notification;
  switch (n.type) {
    case 'club.post_published':
      return {
        title: n.payload.clubName,
        body: `${n.payload.clubName} yeni bir paylaşım yayınladı: ${n.payload.postTitle}`,
      };
    case 'club.join_requested':
      return {
        title: n.payload.clubName,
        body: `${n.payload.name}, ${n.payload.clubName} kulübüne katılmak istiyor.`,
      };
    case 'competition.deadline_soon':
      return {
        title: n.payload.competitionTitle,
        body: n.payload.entered
          ? `${n.payload.competitionTitle} yarışmasının son başvurusu yaklaşıyor.`
          : `${n.payload.competitionTitle} yarışmasına katılmak için son gün yaklaşıyor.`,
      };
    case 'competition.results':
      return {
        title: n.payload.competitionTitle,
        body: n.payload.award
          ? `${n.payload.competitionTitle} yarışmasında ödül aldın: ${n.payload.award}`
          : `${n.payload.competitionTitle} yarışmasının sonuçları açıklandı.`,
      };
    case 'live_event.results':
      return {
        title: n.payload.eventTitle,
        body: n.payload.rank
          ? `${n.payload.eventTitle} etkinliğinde ${n.payload.rank}. oldun!`
          : `${n.payload.eventTitle} etkinliğinin sonuçları açıklandı.`,
      };
    case 'invite.accepted':
      return {
        title: n.payload.clubName,
        body: `${n.payload.name}, davet bağlantınla ${n.payload.clubName} kulübüne katıldı.`,
      };
    case 'artwork.processed':
      return { title: BRAND.name, body: `“${n.payload.artworkTitle}” hazır ve portfolyonda.` };
    case 'artwork.failed':
      return {
        title: BRAND.name,
        body: `“${n.payload.artworkTitle}” işlenemedi. Eserlerim sayfasından tekrar dene.`,
      };
    case 'report.resolved':
      return {
        title: BRAND.name,
        body:
          n.payload.outcome === 'resolved'
            ? 'Şikâyetin incelendi.'
            : 'Şikâyetin incelendi; içerik kurallara uygun bulundu.',
      };
  }
}
