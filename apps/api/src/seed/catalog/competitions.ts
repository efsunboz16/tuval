import type { SeedCompetition } from './schema';

/**
 * Two competitions: one open for entries, one with published results. Days are
 * relative to when the seed runs, so the open one is always open.
 */
export const SEED_COMPETITIONS: SeedCompetition[] = [
  {
    key: 'sonbahar-desen',
    club: 'cizgi-atolyesi',
    title: 'Sonbahar Desen Yarışması',
    description: [
      'Dönemin ilk yarısında yaptığın en iyi deseni gönder. Konu serbest; canlı model, natürmort ya da manzara olabilir.',
      'Sonuçlar dönem sonu sergisinde açıklanacak.',
    ],
    rules: [
      'Yalnızca kulüp üyeleri katılabilir.',
      'Kişi başı bir eser.',
      'Karakalem, kurşun kalem ya da mürekkep.',
    ],
    prizes: 'Dönem sonu sergisinde tek kişilik duvar',
    eligibility: 'club_members',
    allowedMedia: ['karakalem', 'kalem', 'murekkep'],
    maxEntriesPerUser: 1,
    startsDay: -10,
    deadlineDay: 14,
    resultsDay: 21,
    status: 'published',
    entriesVisibility: 'after_deadline',
    adminsCanEnter: false,
    judges: ['zeynepilgaz'],
    coverArtwork: 'aic-94578',
    entries: [
      {
        artwork: 'aic-69697',
        user: 'selin.karaca',
        statement: 'Kampüsteki çınarlar, üç ayrı sabah.',
        rank: null,
        award: null,
      },
      {
        artwork: 'aic-88464',
        user: 'umut.gundogdu',
        statement: null,
        rank: null,
        award: null,
      },
    ],
  },
  {
    key: 'su-ve-isik',
    club: 'islak-kagit',
    title: 'Su ve Işık Suluboya Yarışması',
    description: [
      'Suyu, ışığı ya da ikisini birden konu alan suluboya ve guaj çalışmaları.',
      'Tüm platform kullanıcılarına açıktı; jüri kulüp kurucusundan oluştu.',
    ],
    rules: ['Kişi başı bir eser.', 'Suluboya ya da guaj.'],
    prizes: 'Birinciye profesyonel suluboya seti',
    eligibility: 'all_users',
    allowedMedia: ['suluboya', 'guaj'],
    maxEntriesPerUser: 1,
    startsDay: -60,
    deadlineDay: -30,
    resultsDay: -20,
    status: 'results_published',
    entriesVisibility: 'after_deadline',
    adminsCanEnter: false,
    judges: ['defne.ucar'],
    coverArtwork: 'aic-29385',
    entries: [
      {
        artwork: 'aic-189152',
        user: 'emre.sarikaya',
        statement: 'Göl kıyısında, tek oturuşta.',
        rank: 1,
        award: 'Birincilik',
      },
      {
        artwork: 'aic-111164',
        user: 'melis.toprak',
        statement: null,
        rank: 2,
        award: 'İkincilik',
      },
      {
        artwork: 'aic-101509',
        user: 'selin.karaca',
        statement: 'İlk suluboya portre denemem.',
        rank: 3,
        award: 'Üçüncülük',
      },
    ],
  },
];
