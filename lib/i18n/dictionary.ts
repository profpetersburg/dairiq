export type Language = 'en' | 'sw';

export const LANGUAGES: { code: Language; label: string; native: string }[] = [
  { code: 'en', label: 'English', native: 'English' },
  { code: 'sw', label: 'Swahili', native: 'Kiswahili' },
];

type Dictionary = Record<string, string>;

const en: Dictionary = {
  // Navigation groups
  'nav.group.overview': 'Overview',
  'nav.group.herd': 'Herd operations',
  'nav.group.business': 'Business',
  'nav.group.admin': 'Administration',

  // Navigation items
  'nav.dashboard': 'Dashboard',
  'nav.ai': 'AI Assistant',
  'nav.herd': 'Herd',
  'nav.milk': 'Milk',
  'nav.breeding': 'Breeding',
  'nav.health': 'Health',
  'nav.feed': 'Feed',
  'nav.finance': 'Finance',
  'nav.dataQuality': 'Data Quality',
  'nav.alerts': 'Alerts',
  'nav.admin': 'Farm Admin',
  'nav.organisation': 'Organisation',
  'nav.platform': 'Platform',
  'nav.settings': 'Settings',

  // Navigation descriptions (search palette)
  'desc.dashboard': 'Today at a glance',
  'desc.ai': 'Ask about your farm',
  'desc.herd': 'Animals and lineage',
  'desc.milk': 'Sessions and yields',
  'desc.breeding': 'Heat, AI and calving',
  'desc.health': 'Treatments and withdrawals',
  'desc.feed': 'Rations and inventory',
  'desc.finance': 'Revenue, costs and margin',
  'desc.dataQuality': 'Completeness checks',
  'desc.alerts': 'Thresholds and notifications',
  'desc.admin': 'Team and permissions',
  'desc.organisation': 'Farms and billing',
  'desc.platform': 'Platform control',
  'desc.settings': 'Profile and account',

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
  'shell.loading': 'Loading your farm...',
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
  'tour.welcome.body': 'A 60-second tour of the essentials. We will show you where everything lives.',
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
  'tour.finish.body': 'Replay this tour any time from the account menu. Now go and run your dairy with data.',

  // Settings / preferences
  'prefs.title': 'Preferences',
  'prefs.subtitle': 'Language and onboarding',
  'prefs.language': 'Interface language',
  'prefs.languageHint': 'Choose the language used across your dashboard.',
  'prefs.tour': 'Guided tour',
  'prefs.tourHint': 'Replay the walkthrough that points out the main parts of the dashboard.',
  'prefs.restartTour': 'Start the tour again',
};

const sw: Dictionary = {
  // Navigation groups
  'nav.group.overview': 'Muhtasari',
  'nav.group.herd': 'Shughuli za mifugo',
  'nav.group.business': 'Biashara',
  'nav.group.admin': 'Utawala',

  // Navigation items
  'nav.dashboard': 'Dashibodi',
  'nav.ai': 'Msaidizi wa AI',
  'nav.herd': 'Mifugo',
  'nav.milk': 'Maziwa',
  'nav.breeding': 'Uzazi',
  'nav.health': 'Afya',
  'nav.feed': 'Chakula',
  'nav.finance': 'Fedha',
  'nav.dataQuality': 'Ubora wa Data',
  'nav.alerts': 'Tahadhari',
  'nav.admin': 'Usimamizi wa Shamba',
  'nav.organisation': 'Taasisi',
  'nav.platform': 'Jukwaa',
  'nav.settings': 'Mipangilio',

  // Navigation descriptions (search palette)
  'desc.dashboard': 'Muhtasari wa leo',
  'desc.ai': 'Uliza kuhusu shamba lako',
  'desc.herd': 'Wanyama na ukoo',
  'desc.milk': 'Vipindi na mazao',
  'desc.breeding': 'Joto, uzazi na kuzaa',
  'desc.health': 'Matibabu na kipindi cha kusubiri',
  'desc.feed': 'Milo na akiba',
  'desc.finance': 'Mapato, gharama na faida',
  'desc.dataQuality': 'Ukaguzi wa ukamilifu wa data',
  'desc.alerts': 'Viwango na arifa',
  'desc.admin': 'Timu na ruhusa',
  'desc.organisation': 'Shamba na malipo',
  'desc.platform': 'Udhibiti wa jukwaa',
  'desc.settings': 'Wasifu na akaunti',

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
  'shell.loading': 'Inapakia shamba lako...',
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
  'tour.welcome.body': 'Ziara ya sekunde 60 kuhusu mambo muhimu. Tutakuonyesha kila kitu kilipo.',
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
  'tour.finish.body': 'Unaweza kurudia ziara hii wakati wowote kutoka kwenye menyu ya akaunti. Sasa endelea kusimamia shamba lako kwa data.',

  // Settings / preferences
  'prefs.title': 'Mapendeleo',
  'prefs.subtitle': 'Lugha na mwongozo',
  'prefs.language': 'Lugha ya kiolesura',
  'prefs.languageHint': 'Chagua lugha inayotumika kwenye dashibodi yako.',
  'prefs.tour': 'Ziara ya mwongozo',
  'prefs.tourHint': 'Rudia ziara inayokuonyesha sehemu kuu za dashibodi.',
  'prefs.restartTour': 'Anza ziara tena',
};

export const dictionaries: Record<Language, Dictionary> = { en, sw };

export function translate(language: Language, key: string, fallback?: string): string {
  return dictionaries[language]?.[key] ?? dictionaries.en[key] ?? fallback ?? key;
}
