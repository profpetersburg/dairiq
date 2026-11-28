import type { PageMessages } from '../dictionary';

export const faqMessages: PageMessages = {
  en: {
    'faq.eyebrow': 'FAQ',
    'faq.title': 'Questions? We have answers.',
    'faq.stillQuestions': 'Still have questions?',
    'faq.talkToTeam': 'Talk to our team',

    'faq.q1': 'Does DairiQ work without internet?',
    'faq.a1':
      'Yes. DairiQ is built offline-first. You can record milk, health events, breeding, feeding, tasks, expenses, and inventory with no connection. Everything syncs automatically when you are back online, with conflict detection if two people edited the same record.',
    'faq.q2': 'Can I use DairiQ on my phone?',
    'faq.a2':
      'Absolutely. DairiQ is mobile-first and works as a Progressive Web App — installable on Android and iOS. The interface is designed for fast entry with large buttons and minimal typing, perfect for use in the field.',
    'faq.q3': 'How does the AI assistant work?',
    'faq.a3':
      'DairiQ AI queries your actual farm data — never hallucinating. Ask it anything about your production, breeding, health, or finances in plain language. It cites the underlying data and clearly states when information is insufficient. It never makes changes without your confirmation.',
    'faq.q4': 'What about milk withdrawal management?',
    'faq.a4':
      'When you record a treatment with a withdrawal period, DairiQ automatically flags the cow and blocks her milk from the tank until clearance. The alert shows prominently on the dashboard and in the daily briefing.',
    'faq.q5': 'Do you support M-Pesa payments?',
    'faq.a5':
      'Yes. We support M-Pesa, Stripe, Apple Pay, and Google Pay. For Kenyan farmers, M-Pesa is a first-class payment option for subscriptions.',
    'faq.q6': 'Can I manage multiple farms?',
    'faq.a6':
      'Yes. Depending on your plan, you can manage 2 to unlimited farms from one account. Switch between farms instantly. Each farm has its own herd, settings, currency, and user permissions.',
    'faq.q7': 'Is my farm data secure?',
    'faq.a7':
      'All data is encrypted in transit and at rest. Each farm is tenant-isolated — no other farm can access your data. We maintain full audit logs, support MFA, and you can export or delete your data at any time.',
    'faq.q9': 'Can I connect with a veterinarian through DairiQ?',
    'faq.a9':
      'Yes. Farmers can discover approved veterinarians, appoint professionals to their farms and request veterinary services directly through DairiQ.',
    'faq.q10': 'Can I contact my veterinarian through WhatsApp?',
    'faq.a10':
      'Yes. DairiQ allows farmers to contact their appointed veterinarians through WhatsApp or use the built-in messaging functionality.',
    'faq.q11': 'Will veterinary consultations update my animal\u2019s health records?',
    'faq.a11':
      "Yes. Veterinary diagnoses, treatments, vaccinations and consultation notes are linked to the relevant animal's digital health history.",
    'faq.q12': 'Can a veterinarian manage multiple farms?',
    'faq.a12':
      "Yes. Approved veterinarians can manage multiple authorised farms from one professional account, while farm-level permissions protect each farm's information.",
    'faq.q13': 'Can I track medication and milk withdrawal periods?',
    'faq.a13':
      'Yes. Veterinary treatment records can include medication instructions and milk withdrawal periods, helping farmers monitor animals undergoing treatment.',
    'faq.q14': 'Can veterinarians join DairiQ?',
    'faq.a14':
      'Yes. Qualified veterinary professionals can register, submit their professional credentials for verification and access the veterinary portal once approved.',

    'faq.q8': 'Can I import my existing records?',
    'faq.a8':
      'Yes. DairiQ has a CSV and Excel import wizard. Upload your file, map columns to the right fields, validate, and import. You can also enter animals manually during onboarding.',
  },
  sw: {
    'faq.eyebrow': 'Maswali',
    'faq.title': 'Una maswali? Tunayo majibu.',
    'faq.stillQuestions': 'Bado una maswali?',
    'faq.talkToTeam': 'Zungumza na timu yetu',

    'faq.q1': 'Je, DairiQ inafanya kazi bila mtandao?',
    'faq.a1':
      'Ndiyo. DairiQ imeundwa kufanya kazi bila mtandao kwanza. Unaweza kurekodi maziwa, matukio ya afya, uzazi, ulishaji, kazi, gharama na akiba bila muunganisho wowote. Kila kitu kinasawazishwa kiotomatiki unapoingia mtandaoni tena, kukiwa na utambuzi wa migongano ikiwa watu wawili walibadilisha rekodi moja.',
    'faq.q2': 'Naweza kutumia DairiQ kwenye simu yangu?',
    'faq.a2':
      'Bila shaka. DairiQ imeundwa kwa simu kwanza na inafanya kazi kama Programu ya Wavuti Inayoweza Kusanikishwa — inaweza kusanikishwa kwenye Android na iOS. Kiolesura kimeundwa kwa uingizaji wa haraka kwa vitufe vikubwa na uandishi mdogo, bora kwa matumizi shambani.',
    'faq.q3': 'Msaidizi wa AI anafanyaje kazi?',
    'faq.a3':
      'DairiQ AI inachunguza data halisi ya shamba lako — haibuni majibu kamwe. Iulize lolote kuhusu uzalishaji, uzazi, afya au fedha zako kwa lugha ya kawaida. Inataja data inayotegemea na inasema wazi pale taarifa hazitoshi. Haifanyi mabadiliko bila idhini yako.',
    'faq.q4': 'Vipi kuhusu usimamizi wa kipindi cha kusubiri maziwa?',
    'faq.a4':
      'Unaporekodi matibabu yenye kipindi cha kusubiri, DairiQ inaweka alama kwa ng\u2019ombe na kuzuia maziwa yake kutoka kwenye tanki hadi kuruhusiwa. Tahadhari inaonekana wazi kwenye dashibodi na kwenye muhtasari wa kila siku.',
    'faq.q5': 'Mnasaidia malipo ya M-Pesa?',
    'faq.a5':
      'Ndiyo. Tunasaidia M-Pesa, Stripe, Apple Pay na Google Pay. Kwa wafugaji wa Kenya, M-Pesa ni njia kuu ya malipo ya usajili.',
    'faq.q6': 'Naweza kusimamia shamba nyingi?',
    'faq.a6':
      'Ndiyo. Kulingana na mpango wako, unaweza kusimamia shamba 2 hadi bila kikomo kutoka akaunti moja. Badilisha kati ya shamba papo hapo. Kila shamba lina mifugo, mipangilio, sarafu na ruhusa zake.',
    'faq.q7': 'Data ya shamba langu ni salama?',
    'faq.a7':
      'Data yote inasimbwa wakati wa kusafiri na wakati wa kuhifadhiwa. Kila shamba limetengwa — hakuna shamba lingine linaweza kufikia data yako. Tunatunza kumbukumbu kamili za ukaguzi, tunasaidia MFA, na unaweza kuhamisha au kufuta data yako wakati wowote.',
    'faq.q9': 'Naweza kuunganishwa na daktari wa mifugo kupitia DairiQ?',
    'faq.a9':
      'Ndiyo. Wafugaji wanaweza kutambua wauguzi waliosajiliwa, kuwapa kazi mashambani na kuomba huduma moja kwa moja kupitia DairiQ.',
    'faq.q10': 'Naweza kuwasiliana na daktari wangu kwa WhatsApp?',
    'faq.a10':
      'Ndiyo. DairiQ inaruhusu wafugaji kuwasiliana na wauguzi wao kwa WhatsApp au kutumia ujumbe wa programu.',
    'faq.q11': 'Je, mashauriano yanasasisha rekodi za afya?',
    'faq.a11':
      'Ndiyo. Utambuzi, matibabu, chanjo na maelezo ya mashauriano yanaunganishwa na historia ya afya ya mnyama husika.',
    'faq.q12': 'Je, daktari anaweza kusimamia mashamba mengi?',
    'faq.a12':
      'Ndiyo. Wauguzi waliosajiliwa wanaweza kusimamia mashamba mengi kutoka akaunti moja, huku ruhusa za shamba zikilinda taarifa za kila shamba.',
    'faq.q13': 'Naweza kufuatilia vipindi vya kusubiri maziwa?',
    'faq.a13':
      'Ndiyo. Rekodi za matibabu zinaweza kujumuisha maelekezo ya dawa na vipindi vya kusubiri maziwa, kusaidia wafugaji kufuatilia wanyama wanaotibiwa.',
    'faq.q14': 'Je, wataalamu wa mifugo wanaweza kujiunga?',
    'faq.a14':
      'Ndiyo. Wataalamu waliosajiliwa wanaweza kujisajili, kutuma hati zao kwa uhakiki na kutumia lango la mifugo unapoidhinishwa.',

    'faq.q8': 'Naweza kuagiza rekodi zangu zilizopo?',
    'faq.a8':
      'Ndiyo. DairiQ ina mwongozo wa kuagiza faili za CSV na Excel. Pakia faili yako, unganisha safu na sehemu sahihi, thibitisha, kisha agiza. Unaweza pia kuingiza wanyama kwa mkono wakati wa kuanza.',
  },
};
