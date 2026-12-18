import { adminMessages } from './pages/admin';
import { aiMessages } from './pages/ai';
import { alertsMessages } from './pages/alerts';
import { breedingMessages } from './pages/breeding';
import { dashboardMessages } from './pages/dashboard';
import { dataQualityMessages } from './pages/data-quality';
import { financeMessages } from './pages/finance';
import { foodMessages } from './pages/food';
import { healthMessages } from './pages/health';
import { herdMessages } from './pages/herd';
import { insuranceMessages } from './pages/insurance';
import { marketplaceMessages } from './pages/marketplace';
import { milkMessages } from './pages/milk';
import { organisationMessages } from './pages/organisation';
import { platformMessages } from './pages/platform';
import { settingsMessages } from './pages/settings';
import { verify2faMessages } from './pages/verify-2fa';
import { vetMessages } from './pages/vet';

export type Language = 'en' | 'sw';

export type Dictionary = Record<string, string>;

/** A page's translations, keyed by namespace prefix so pages never collide. */
export type PageMessages = { en: Dictionary; sw: Dictionary };

export const LANGUAGES: { code: Language; label: string; native: string }[] = [
  { code: 'en', label: 'English', native: 'English' },
  { code: 'sw', label: 'Swahili', native: 'Kiswahili' },
];

const coreEn: Dictionary = {
  // Navigation groups
  'nav.group.overview': 'Overview',
  'nav.group.herd': 'Herd operations',
  'nav.group.vet': 'Veterinary practice',
  'nav.group.business': 'Business',
  'nav.group.marketplace': 'Marketplace',
  'nav.group.admin': 'Administration',

  // Navigation items
  'nav.dashboard': 'Dashboard',
  'nav.ai': 'AI Assistant',
  'nav.herd': 'Herd',
  'nav.milk': 'Milk',
  'nav.breeding': 'Breeding',
  'nav.health': 'Health',
  'nav.feed': 'Feed',
  'nav.insurance': 'Insurance',
  'nav.finance': 'Finance',
  'nav.dataQuality': 'Data Quality',
  'nav.alerts': 'Alerts',
  'nav.admin': 'Farm Admin',
  'nav.marketplace': 'Buy Inputs',
  'nav.basket': 'Basket',
  'nav.myOrders': 'My Orders',
  'nav.supplierPortal': 'Supplier Portal',
  'nav.supplierProducts': 'My Products',
  'nav.supplierOrders': 'Sales Orders',
  'nav.supplierPayouts': 'Payouts',
  'nav.supplierKyc': 'Verification',
  'nav.supplierDelivery': 'Delivery Zones',
  'nav.supplierDrivers': 'My Drivers',
  'nav.supplierPromotions': 'Promotions',
  'nav.supplierReviews': 'Reviews',
  'nav.driverPortal': 'Driver Portal',
  'nav.myDeliveries': 'My Deliveries',
  'nav.marketplaceAdmin': 'Marketplace Admin',
  'nav.organisation': 'Organisation',
  'nav.platform': 'Platform',
  'nav.insuranceAdmin': 'Insurance Admin',
  'nav.insuranceLogs': 'Integration Logs',
  'nav.settings': 'Settings',
  'nav.vetPortal': 'Vet Workspace',
  'nav.vetOnboarding': 'Vet Verification',
  'nav.vetVerification': 'Vet Applications',
  'nav.vetAdmin': 'Vet Admin',

  // Navigation descriptions (search palette)
  'desc.dashboard': 'Today at a glance',
  'desc.ai': 'Ask about your farm',
  'desc.herd': 'Animals and lineage',
  'desc.milk': 'Sessions and yields',
  'desc.breeding': 'Heat, AI and calving',
  'desc.health': 'Treatments and withdrawals',
  'desc.feed': 'Rations and inventory',
  'desc.insurance': 'Livestock cover',
  'desc.finance': 'Revenue, costs and margin',
  'desc.dataQuality': 'Completeness checks',
  'desc.alerts': 'Thresholds and notifications',
  'desc.admin': 'Team and permissions',
  'desc.marketplace': 'Feed, drugs and equipment',
  'desc.basket': 'Items ready to order',
  'desc.myOrders': 'Track your purchases',
  'desc.supplierPortal': 'Sell on DairiQ',
  'desc.supplierProducts': 'Catalogue and stock',
  'desc.supplierOrders': 'Fulfil and dispatch',
  'desc.supplierPayouts': 'Settlements and payouts',
  'desc.supplierKyc': 'Business verification',
  'desc.supplierDelivery': 'Delivery zones and fees',
  'desc.supplierDrivers': 'Manage your drivers',
  'desc.supplierPromotions': 'Discounts and campaigns',
  'desc.supplierReviews': 'Buyer feedback',
  'desc.driverPortal': 'Delivery jobs and earnings',
  'desc.myDeliveries': 'Track your shipments',
  'desc.marketplaceAdmin': 'Commission and suppliers',
  'desc.organisation': 'Farms and billing',
  'desc.platform': 'Platform control',
  'desc.insuranceAdmin': 'Insurance applications and policies',
  'desc.insuranceLogs': 'Modela API request log',
  'desc.settings': 'Profile and account',
  'desc.vetPortal': 'Your farm appointments and clinical work',
  'desc.vetOnboarding': 'Professional profile and credentials',
  'desc.vetVerification': 'Review veterinarian applications',

  // Roles
  'role.owner': 'Owner',
  'role.admin': 'Admin',
  'role.manager': 'Manager',
  'role.staff': 'Staff',
  'role.vet': 'Vet',
  'role.accountant': 'Accountant',

  // Subscription states
  'sub.trial': 'Trial',
  'sub.expired': 'Expired',
  'sub.cancelled': 'Cancelled',

  // App shell
  'shell.loading': 'Loading DairiQ...',
  'shell.workspaceLookupFailed': 'Could not load your workspace',
  'shell.workspaceLookupFailedBody': 'Your profile has not changed. Check your connection and try again.',
  'shell.workspaceSessionExpired': 'Your session has expired',
  'shell.workspaceSessionExpiredBody': 'Sign in again to return to your workspace securely.',
  'shell.workspaceSignInAgain': 'Sign in again',
  'shell.search': 'Search...',
  'shell.searchPages': 'Search pages and actions...',
  'shell.noResults': 'No matching page found.',
  'shell.accountMenu': 'Account menu',
  'shell.profileSettings': 'Profile & Settings',
  'shell.changePassword': 'Change Password',
  'shell.signOut': 'Sign out',
  'shell.online': 'Online',
  'shell.offline': 'Offline',
  'shell.yourFarms': 'Your farms',
  'shell.addFarm': 'Add farm',
  'shell.supportMode': 'Support Mode',
  'shell.endSession': 'End Session',
  'shell.endSupport': 'End Support',
  'shell.supportActive': 'Support Mode Active',
  'shell.expires': 'Expires',
  'shell.openMenu': 'Open menu',
  'shell.closeMenu': 'Close menu',
  'shell.breadcrumbDashboard': 'Dashboard',
  'shell.twoFactorRequired': 'Two-factor authentication required. Redirecting...',

  // Language switcher
  'lang.label': 'Language',
  'lang.change': 'Change language',
  'lang.english': 'English',
  'lang.swahili': 'Kiswahili',
  'lang.saved': 'Language saved',
  'lang.saveFailed': 'Could not save your language preference',

  // Guided tour
  'tour.skip': 'Skip',
  'tour.back': 'Back',
  'tour.next': 'Next',
  'tour.done': 'Get started',
  'tour.take': 'Take the tour',
  'tour.stepOf': 'Step {n} of {total}',
  'tour.welcome.title': 'Welcome to DairiQ',
  'tour.welcome.body': 'Explore the features available in your workspace. This tour follows your role, so you only see tools you can use.',
  'tour.dashboard.title': 'Your dashboard',
  'tour.dashboard.body': 'Today\u2019s milk, herd health and every alert that needs your attention — in one view.',
  'tour.ai.title': 'AI Assistant',
  'tour.ai.body': 'Ask questions in plain language and get answers taken from your own records, never invented.',
  'tour.herd.title': 'Your herd',
  'tour.herd.body': 'Every animal has a profile: lineage, weight, milk yield and full health history.',
  'tour.milk.title': 'Milk records',
  'tour.milk.body': 'Log each milking session and follow production trends day by day.',
  'tour.finance.title': 'Money',
  'tour.finance.body': 'Revenue, costs and margin per litre — month by month, so you know what actually pays.',
  'tour.search.title': 'Jump anywhere',
  'tour.search.body': 'Press this, or Ctrl+K, to leap straight to any page without hunting through menus.',
  'tour.offline.title': 'Works offline',
  'tour.offline.body': 'Record work with no signal. Your data syncs by itself the moment you reconnect.',
  'tour.finish.title': 'You are ready',
  'tour.mobileNav.title': 'Navigation on your phone',
  'tour.mobileNav.body': 'Use the bottom navigation for your most-used areas. Tap More to open the full menu, including the rest of your workspace features.',
  'tour.finish.body': 'Replay this tour any time from the account menu. You have now seen the features available in your workspace.',

  // Settings / preferences
  'prefs.title': 'Preferences',
  'prefs.subtitle': 'Language and onboarding',
  'prefs.language': 'Interface language',
  'prefs.languageHint': 'Choose the language used across your dashboard.',
  'prefs.tour': 'Guided tour',
  'prefs.tourHint': 'Replay the walkthrough that points out the main parts of the dashboard.',
  'prefs.restartTour': 'Start the tour again',

  // Shared across pages
  'common.save': 'Save',
  'common.saving': 'Saving...',
  'common.cancel': 'Cancel',
  'common.delete': 'Delete',
  'common.edit': 'Edit',
  'common.add': 'Add',
  'common.close': 'Close',
  'common.search': 'Search',
  'common.filter': 'Filter',
  'common.all': 'All',
  'common.none': 'None',
  'common.loading': 'Loading...',
  'common.noData': 'No data yet',
  'common.notes': 'Notes',
  'common.date': 'Date',
  'common.status': 'Status',
  'common.actions': 'Actions',
  'common.total': 'Total',
  'common.retry': 'Try again',
  'common.confirm': 'Confirm',
  'common.optional': 'optional',
  'common.required': 'required',
  'common.yes': 'Yes',
  'common.no': 'No',
  'common.today': 'Today',
  'common.yesterday': 'Yesterday',
  'common.thisWeek': 'This week',
  'common.thisMonth': 'This month',
  'common.last30Days': 'Last 30 days',
};

const coreSw: Dictionary = {
  // Navigation groups
  'nav.group.overview': 'Muhtasari',
  'nav.group.herd': 'Shughuli za mifugo',
  'nav.group.vet': 'Kazi za daktari',
  'nav.group.business': 'Biashara',
  'nav.group.marketplace': 'Soko',
  'nav.group.admin': 'Utawala',

  // Navigation items
  'nav.dashboard': 'Dashibodi',
  'nav.ai': 'Msaidizi wa AI',
  'nav.herd': 'Mifugo',
  'nav.milk': 'Maziwa',
  'nav.breeding': 'Uzazi',
  'nav.health': 'Afya',
  'nav.feed': 'Chakula',
  'nav.insurance': 'Bima',
  'nav.finance': 'Fedha',
  'nav.dataQuality': 'Ubora wa Data',
  'nav.alerts': 'Tahadhari',
  'nav.admin': 'Usimamizi wa Shamba',
  'nav.marketplace': 'Nunua Pembejeo',
  'nav.basket': 'Kikapu',
  'nav.myOrders': 'Oda Zangu',
  'nav.supplierPortal': 'Lango la Msambazaji',
  'nav.supplierProducts': 'Bidhaa Zangu',
  'nav.supplierOrders': 'Oda za Mauzo',
  'nav.supplierPayouts': 'Malipo',
  'nav.supplierKyc': 'Uthibitisho',
  'nav.supplierDelivery': 'Maeneo ya Usafirishaji',
  'nav.supplierDrivers': 'Madereva Wangu',
  'nav.supplierPromotions': 'Ofa',
  'nav.supplierReviews': 'Mapitio',
  'nav.driverPortal': 'Lango la Dereva',
  'nav.myDeliveries': 'Usafirishaji Wangu',
  'nav.marketplaceAdmin': 'Usimamizi wa Soko',
  'nav.organisation': 'Taasisi',
  'nav.platform': 'Jukwaa',
  'nav.insuranceAdmin': 'Usimamizi wa Bima',
  'nav.insuranceLogs': 'Kumbukumbu za Muunganisho',
  'nav.settings': 'Mipangilio',
  'nav.vetPortal': 'Eneo la Daktari',
  'nav.vetOnboarding': 'Uthibitisho wa Daktari',
  'nav.vetVerification': 'Maombi ya Madaktari',
  'nav.vetAdmin': 'Usimamizi wa Madaktari',

  // Navigation descriptions (search palette)
  'desc.dashboard': 'Muhtasari wa leo',
  'desc.ai': 'Uliza kuhusu shamba lako',
  'desc.herd': 'Wanyama na ukoo',
  'desc.milk': 'Vipindi na mazao',
  'desc.breeding': 'Joto, uzazi na kuzaa',
  'desc.health': 'Matibabu na kipindi cha kusubiri',
  'desc.feed': 'Milo na akiba',
  'desc.insurance': 'Bima ya mifugo',
  'desc.finance': 'Mapato, gharama na faida',
  'desc.dataQuality': 'Ukaguzi wa ukamilifu wa data',
  'desc.alerts': 'Viwango na arifa',
  'desc.admin': 'Timu na ruhusa',
  'desc.marketplace': 'Chakula, dawa na vifaa',
  'desc.basket': 'Bidhaa tayari kuagiza',
  'desc.myOrders': 'Fuatilia manunuzi yako',
  'desc.supplierPortal': 'Uza kwenye DairiQ',
  'desc.supplierProducts': 'Katalogi na akiba',
  'desc.supplierOrders': 'Kamilisha na tuma',
  'desc.supplierPayouts': 'Malipo na makubaliano',
  'desc.supplierKyc': 'Uthibitisho wa biashara',
  'desc.supplierDelivery': 'Maeneo na ada za usafirishaji',
  'desc.supplierDrivers': 'Simamia madereva wako',
  'desc.supplierPromotions': 'Punguzo na kampeni',
  'desc.supplierReviews': 'Maoni ya wanunuzi',
  'desc.driverPortal': 'Kazi na mapato ya usafirishaji',
  'desc.myDeliveries': 'Fuatilia mizigo yako',
  'desc.marketplaceAdmin': 'Kamisheni na wasambazaji',
  'desc.organisation': 'Shamba na malipo',
  'desc.platform': 'Udhibiti wa jukwaa',
  'desc.insuranceAdmin': 'Maombi na sera za bima',
  'desc.insuranceLogs': 'Kumbukumbu ya API ya Modela',
  'desc.settings': 'Wasifu na akaunti',
  'desc.vetPortal': 'Miadi yako na kazi za kliniki',
  'desc.vetOnboarding': 'Wasifu wa kitaalamu na hati',
  'desc.vetVerification': 'Kagua maombi ya madaktari',

  // Roles
  'role.owner': 'Mmiliki',
  'role.admin': 'Msimamizi',
  'role.manager': 'Meneja',
  'role.staff': 'Mfanyakazi',
  'role.vet': 'Daktari wa Mifugo',
  'role.accountant': 'Mhasibu',

  // Subscription states
  'sub.trial': 'Jaribio',
  'sub.expired': 'Imeisha',
  'sub.cancelled': 'Imeghairiwa',

  // App shell
  'shell.loading': 'Inapakia DairiQ...',
  'shell.workspaceLookupFailed': 'Imeshindwa kupakia eneo lako la kazi',
  'shell.workspaceLookupFailedBody': 'Wasifu wako haujabadilika. Hakikisha una muunganisho na ujaribu tena.',
  'shell.workspaceSessionExpired': 'Muda wa kipindi chako umekwisha',
  'shell.workspaceSessionExpiredBody': 'Ingia tena ili urudi kwenye eneo lako la kazi kwa usalama.',
  'shell.workspaceSignInAgain': 'Ingia tena',
  'shell.search': 'Tafuta...',
  'shell.searchPages': 'Tafuta kurasa na vitendo...',
  'shell.noResults': 'Hakuna ukurasa unaolingana.',
  'shell.accountMenu': 'Menyu ya akaunti',
  'shell.profileSettings': 'Wasifu na Mipangilio',
  'shell.changePassword': 'Badilisha Nenosiri',
  'shell.signOut': 'Toka',
  'shell.online': 'Mtandaoni',
  'shell.offline': 'Nje ya mtandao',
  'shell.yourFarms': 'Shamba zako',
  'shell.addFarm': 'Ongeza shamba',
  'shell.supportMode': 'Hali ya Msaada',
  'shell.endSession': 'Maliza Kipindi',
  'shell.endSupport': 'Maliza Msaada',
  'shell.supportActive': 'Hali ya Msaada Inaendelea',
  'shell.expires': 'Inaisha',
  'shell.openMenu': 'Fungua menyu',
  'shell.closeMenu': 'Funga menyu',
  'shell.breadcrumbDashboard': 'Dashibodi',
  'shell.twoFactorRequired': 'Uthibitishaji wa hatua mbili unahitajika. Inaelekeza...',

  // Language switcher
  'lang.label': 'Lugha',
  'lang.change': 'Badilisha lugha',
  'lang.english': 'English',
  'lang.swahili': 'Kiswahili',
  'lang.saved': 'Lugha imehifadhiwa',
  'lang.saveFailed': 'Imeshindwa kuhifadhi lugha uliyochagua',

  // Guided tour
  'tour.skip': 'Ruka',
  'tour.back': 'Nyuma',
  'tour.next': 'Endelea',
  'tour.done': 'Anza kutumia',
  'tour.take': 'Anza ziara',
  'tour.stepOf': 'Hatua {n} kati ya {total}',
  'tour.welcome.title': 'Karibu DairiQ',
  'tour.welcome.body': 'Chunguza vipengele vinavyopatikana kwenye nafasi yako ya kazi. Ziara hii hufuata jukumu lako na kukuonyesha zana unazoweza kutumia.',
  'tour.dashboard.title': 'Dashibodi yako',
  'tour.dashboard.body': 'Maziwa ya leo, afya ya mifugo na tahadhari zote zinazohitaji uangalizi — mahali pamoja.',
  'tour.ai.title': 'Msaidizi wa AI',
  'tour.ai.body': 'Uliza maswali kwa lugha ya kawaida; majibu yanatoka kwenye kumbukumbu zako halisi, si ya kubuni.',
  'tour.herd.title': 'Mifugo yako',
  'tour.herd.body': 'Kila mnyama ana wasifu: ukoo, uzito, mazao ya maziwa na historia kamili ya afya.',
  'tour.milk.title': 'Kumbukumbu za maziwa',
  'tour.milk.body': 'Rekodi kila kipindi cha kukamua na fuatilia mwenendo wa mazao siku hadi siku.',
  'tour.finance.title': 'Fedha',
  'tour.finance.body': 'Mapato, gharama na faida kwa lita — mwezi hadi mwezi, ili ujue kinacholipa kweli.',
  'tour.search.title': 'Ruka popote',
  'tour.search.body': 'Bonyeza hapa, au Ctrl+K, kuruka moja kwa moja kwenye ukurasa wowote bila kutafuta kwenye menyu.',
  'tour.offline.title': 'Inafanya kazi bila mtandao',
  'tour.offline.body': 'Rekodi kazi bila mtandao. Data itasawazishwa yenyewe mara tu unapounganishwa tena.',
  'tour.finish.title': 'Uko tayari',
  'tour.mobileNav.title': 'Urambazaji kwenye simu yako',
  'tour.mobileNav.body': 'Tumia menyu ya chini kufikia sehemu unazotumia mara nyingi. Gusa Zaidi ili kufungua menyu kamili yenye vipengele vingine vyote vya nafasi yako ya kazi.',
  'tour.finish.body': 'Unaweza kurudia ziara hii wakati wowote kutoka kwenye menyu ya akaunti. Sasa umeona vipengele vinavyopatikana kwenye nafasi yako ya kazi.',

  // Settings / preferences
  'prefs.title': 'Mapendeleo',
  'prefs.subtitle': 'Lugha na mwongozo',
  'prefs.language': 'Lugha ya kiolesura',
  'prefs.languageHint': 'Chagua lugha inayotumika kwenye dashibodi yako.',
  'prefs.tour': 'Ziara ya mwongozo',
  'prefs.tourHint': 'Rudia ziara inayokuonyesha sehemu kuu za dashibodi.',
  'prefs.restartTour': 'Anza ziara tena',

  // Shared across pages
  'common.save': 'Hifadhi',
  'common.saving': 'Inahifadhi...',
  'common.cancel': 'Ghairi',
  'common.delete': 'Futa',
  'common.edit': 'Badilisha',
  'common.add': 'Ongeza',
  'common.close': 'Funga',
  'common.search': 'Tafuta',
  'common.filter': 'Chuja',
  'common.all': 'Zote',
  'common.none': 'Hakuna',
  'common.loading': 'Inapakia...',
  'common.noData': 'Hakuna data bado',
  'common.notes': 'Maelezo',
  'common.date': 'Tarehe',
  'common.status': 'Hali',
  'common.actions': 'Vitendo',
  'common.total': 'Jumla',
  'common.retry': 'Jaribu tena',
  'common.confirm': 'Thibitisha',
  'common.optional': 'si lazima',
  'common.required': 'lazima',
  'common.yes': 'Ndiyo',
  'common.no': 'Hapana',
  'common.today': 'Leo',
  'common.yesterday': 'Jana',
  'common.thisWeek': 'Wiki hii',
  'common.thisMonth': 'Mwezi huu',
  'common.last30Days': 'Siku 30 zilizopita',
};

const pageMessages: PageMessages[] = [
  dashboardMessages,
  aiMessages,
  herdMessages,
  milkMessages,
  breedingMessages,
  healthMessages,
  foodMessages,
  financeMessages,
  alertsMessages,
  dataQualityMessages,
  adminMessages,
  organisationMessages,
  platformMessages,
  settingsMessages,
  verify2faMessages,
  marketplaceMessages,
  insuranceMessages,
  vetMessages,
];

function buildDictionary(core: Dictionary, language: Language): Dictionary {
  const merged: Dictionary = { ...core };
  for (const messages of pageMessages) {
    Object.assign(merged, messages[language]);
  }
  return merged;
}

export const dictionaries: Record<Language, Dictionary> = {
  en: buildDictionary(coreEn, 'en'),
  sw: buildDictionary(coreSw, 'sw'),
};

/**
 * Look up a translation. The second argument may be a params object for `{name}`
 * placeholders, or a plain string fallback for backwards compatibility.
 */
export function translate(
  language: Language,
  key: string,
  params?: Record<string, string | number> | string,
  fallback?: string
): string {
  const template =
    dictionaries[language]?.[key] ??
    dictionaries.en[key] ??
    (typeof params === 'string' ? params : fallback) ??
    key;

  if (params && typeof params === 'object') {
    return template.replace(/\{(\w+)\}/g, (match, name) =>
      name in params ? String(params[name]) : match
    );
  }

  return template;
}
