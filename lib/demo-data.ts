export type AnimalStatus =
  | 'Lactating'
  | 'Dry'
  | 'Heifer'
  | 'Calf'
  | 'Pregnant'
  | 'Sick'
  | 'Sold';

export type Animal = {
  id: string;
  tag: string;
  name: string;
  breed: string;
  sex: 'F' | 'M';
  status: AnimalStatus;
  lactation: number;
  daysInMilk: number;
  birthDate: string;
  age: string;
  weight: number;
  dam: string;
  sire: string;
  todayMilk: number;
  avgMilk: number;
  group: string;
  pregnant: boolean;
  expectedCalving: string | null;
  lastHealthEvent: string;
  healthEvents: number;
};

export const animals: Animal[] = [
  { id: '1', tag: 'A104', name: 'Bella', breed: 'Holstein Friesian', sex: 'F', status: 'Lactating', lactation: 3, daysInMilk: 142, birthDate: '2021-03-15', age: '4y 6m', weight: 580, dam: 'A089', sire: 'HF-2201', todayMilk: 24.2, avgMilk: 22.8, group: 'Milking Herd', pregnant: false, expectedCalving: null, lastHealthEvent: 'Vaccination — 12 Aug', healthEvents: 2 },
  { id: '2', tag: 'A108', name: 'Daisy', breed: 'Holstein Friesian', sex: 'F', status: 'Pregnant', lactation: 2, daysInMilk: 0, birthDate: '2022-01-20', age: '3y 8m', weight: 610, dam: 'A071', sire: 'HF-2233', todayMilk: 0, avgMilk: 0, group: 'Dry Cows', pregnant: true, expectedCalving: '2026-10-22', lastHealthEvent: 'Pregnancy check — 5 Sep', healthEvents: 1 },
  { id: '3', tag: 'A112', name: 'Clover', breed: 'Jersey', sex: 'F', status: 'Lactating', lactation: 1, daysInMilk: 88, birthDate: '2023-05-10', age: '2y 4m', weight: 420, dam: 'J-045', sire: 'J-101', todayMilk: 18.5, avgMilk: 19.2, group: 'Milking Herd', pregnant: false, expectedCalving: null, lastHealthEvent: 'Deworming — 1 Sep', healthEvents: 1 },
  { id: '4', tag: 'A115', name: 'Buttercup', breed: 'Holstein Friesian', sex: 'F', status: 'Lactating', lactation: 4, daysInMilk: 210, birthDate: '2020-07-22', age: '5y 2m', weight: 645, dam: 'A052', sire: 'HF-2100', todayMilk: 20.1, avgMilk: 26.4, group: 'Milking Herd', pregnant: false, expectedCalving: null, lastHealthEvent: 'Mastitis treatment — 20 Sep', healthEvents: 4 },
  { id: '5', tag: 'A121', name: 'Hazel', breed: 'Guernsey', sex: 'F', status: 'Dry', lactation: 3, daysInMilk: 0, birthDate: '2021-11-05', age: '4y 10m', weight: 500, dam: 'G-012', sire: 'G-088', todayMilk: 0, avgMilk: 0, group: 'Dry Cows', pregnant: true, expectedCalving: '2026-10-15', lastHealthEvent: 'Dry-off — 18 Sep', healthEvents: 1 },
  { id: '6', tag: 'A125', name: 'Willow', breed: 'Holstein Friesian', sex: 'F', status: 'Sick', lactation: 2, daysInMilk: 95, birthDate: '2022-09-18', age: '3y', weight: 560, dam: 'A067', sire: 'HF-2280', todayMilk: 0, avgMilk: 21.5, group: 'Milking Herd', pregnant: false, expectedCalving: null, lastHealthEvent: 'Mastitis treatment — 26 Sep', healthEvents: 3 },
  { id: '7', tag: 'A130', name: 'Pepper', breed: 'Jersey', sex: 'F', status: 'Lactating', lactation: 2, daysInMilk: 120, birthDate: '2022-04-12', age: '3y 5m', weight: 410, dam: 'J-051', sire: 'J-110', todayMilk: 16.8, avgMilk: 17.1, group: 'Milking Herd', pregnant: false, expectedCalving: null, lastHealthEvent: 'Routine check — 10 Sep', healthEvents: 0 },
  { id: '8', tag: 'A134', name: 'Honey', breed: 'Holstein Friesian', sex: 'F', status: 'Pregnant', lactation: 1, daysInMilk: 0, birthDate: '2023-02-28', age: '2y 7m', weight: 540, dam: 'A094', sire: 'HF-2300', todayMilk: 0, avgMilk: 0, group: 'Dry Cows', pregnant: true, expectedCalving: '2026-11-03', lastHealthEvent: 'Pregnancy check — 15 Sep', healthEvents: 1 },
  { id: '9', tag: 'A139', name: 'Maple', breed: 'Ayrshire', sex: 'F', status: 'Lactating', lactation: 3, daysInMilk: 175, birthDate: '2021-06-30', age: '4y 3m', weight: 520, dam: 'A-033', sire: 'A-077', todayMilk: 19.4, avgMilk: 20.8, group: 'Milking Herd', pregnant: false, expectedCalving: null, lastHealthEvent: 'Vaccination — 8 Sep', healthEvents: 2 },
  { id: '10', tag: 'A142', name: 'Juno', breed: 'Holstein Friesian', sex: 'F', status: 'Heifer', lactation: 0, daysInMilk: 0, birthDate: '2024-03-15', age: '1y 6m', weight: 380, dam: 'A108', sire: 'HF-2400', todayMilk: 0, avgMilk: 0, group: 'Heifers', pregnant: false, expectedCalving: null, lastHealthEvent: 'Growth check — 22 Sep', healthEvents: 0 },
  { id: '11', tag: 'A145', name: 'Storm', breed: 'Holstein Friesian', sex: 'F', status: 'Calf', lactation: 0, daysInMilk: 0, birthDate: '2025-06-20', age: '3m', weight: 110, dam: 'A121', sire: 'HF-2500', todayMilk: 0, avgMilk: 0, group: 'Calves', pregnant: false, expectedCalving: null, lastHealthEvent: 'Colostrum — 20 Jun', healthEvents: 0 },
  { id: '12', tag: 'A148', name: 'Luna', breed: 'Jersey', sex: 'F', status: 'Lactating', lactation: 2, daysInMilk: 65, birthDate: '2022-12-01', age: '2y 9m', weight: 405, dam: 'J-060', sire: 'J-120', todayMilk: 15.2, avgMilk: 15.8, group: 'Milking Herd', pregnant: false, expectedCalving: null, lastHealthEvent: 'Routine check — 18 Sep', healthEvents: 0 },
];

export const milkProductionData = [
  { day: 'Mon', litres: 1842, avg: 1890 },
  { day: 'Tue', litres: 1905, avg: 1890 },
  { day: 'Wed', litres: 1868, avg: 1890 },
  { day: 'Thu', litres: 1920, avg: 1890 },
  { day: 'Fri', litres: 1884, avg: 1890 },
  { day: 'Sat', litres: 1948, avg: 1890 },
  { day: 'Sun', litres: 2012, avg: 1890 },
];

export const monthlyProductionData = [
  { month: 'Apr', litres: 54200, cost: 1680000 },
  { month: 'May', litres: 55800, cost: 1720000 },
  { month: 'Jun', litres: 56400, cost: 1750000 },
  { month: 'Jul', litres: 57100, cost: 1780000 },
  { month: 'Aug', litres: 58200, cost: 1810000 },
  { month: 'Sep', litres: 59600, cost: 1850000 },
];

export const lactationCurve = [
  { week: 'W1', litres: 28 },
  { week: 'W2', litres: 32 },
  { week: 'W3', litres: 35 },
  { week: 'W4', litres: 36 },
  { week: 'W5', litres: 35 },
  { week: 'W6', litres: 34 },
  { week: 'W8', litres: 33 },
  { week: 'W10', litres: 31 },
  { week: 'W12', litres: 30 },
  { week: 'W16', litres: 28 },
  { week: 'W20', litres: 26 },
  { week: 'W24', litres: 24 },
  { week: 'W30', litres: 22 },
  { week: 'W36', litres: 20 },
  { week: 'W42', litres: 18 },
];

export const breedingEvents = [
  { date: '2026-09-28', type: 'Heat', tag: 'A130', name: 'Pepper', color: 'success' },
  { date: '2026-09-26', type: 'AI', tag: 'A112', name: 'Clover', color: 'primary' },
  { date: '2026-09-22', type: 'Pregnancy Check', tag: 'A134', name: 'Honey', color: 'accent' },
  { date: '2026-09-20', type: 'Dry-off', tag: 'A121', name: 'Hazel', color: 'warning' },
  { date: '2026-09-18', type: 'Calving', tag: 'A145', name: 'Storm', color: 'destructive' },
  { date: '2026-09-15', type: 'Pregnancy Check', tag: 'A108', name: 'Daisy', color: 'accent' },
  { date: '2026-09-12', type: 'AI', tag: 'A139', name: 'Maple', color: 'primary' },
  { date: '2026-09-08', type: 'Heat', tag: 'A148', name: 'Luna', color: 'success' },
];

export const healthEvents = [
  { date: '2026-09-26', tag: 'A125', name: 'Willow', event: 'Mastitis Treatment', vet: 'Dr. Kamau', status: 'Active', withdrawal: '2026-10-03' },
  { date: '2026-09-20', tag: 'A115', name: 'Buttercup', event: 'Mastitis Treatment', vet: 'Dr. Kamau', status: 'Cleared', withdrawal: '2026-09-27' },
  { date: '2026-09-12', tag: 'A139', name: 'Maple', event: 'Vaccination — FMD', vet: 'Dr. Wanjiku', status: 'Complete', withdrawal: null },
  { date: '2026-09-08', tag: 'A130', name: 'Pepper', event: 'Routine Health Check', vet: 'Dr. Kamau', status: 'Complete', withdrawal: null },
  { date: '2026-09-01', tag: 'A112', name: 'Clover', event: 'Deworming', vet: 'Dr. Kamau', status: 'Complete', withdrawal: '2026-09-05' },
  { date: '2026-08-12', tag: 'A104', name: 'Bella', event: 'Vaccination — Brucellosis', vet: 'Dr. Wanjiku', status: 'Complete', withdrawal: null },
];

export const financialData = {
  todayIncome: 100600,
  mtdIncome: 2980000,
  mtdExpenses: 1850000,
  estimatedProfit: 1130000,
  costPerLitre: 31.4,
  milkPricePerLitre: 50,
  marginPerLitre: 18.6,
  currency: 'KSh',
};

export const expenseBreakdown = [
  { category: 'Feed', amount: 920000, color: 'hsl(152 56% 30%)' },
  { category: 'Labour', amount: 420000, color: 'hsl(38 80% 52%)' },
  { category: 'Veterinary', amount: 185000, color: 'hsl(200 70% 50%)' },
  { category: 'Utilities', amount: 145000, color: 'hsl(142 60% 45%)' },
  { category: 'Transport', amount: 95000, color: 'hsl(0 70% 55%)' },
  { category: 'Other', amount: 85000, color: 'hsl(280 50% 55%)' },
];

export const revenueData = [
  { month: 'Apr', revenue: 2710000, expenses: 1680000 },
  { month: 'May', revenue: 2790000, expenses: 1720000 },
  { month: 'Jun', revenue: 2820000, expenses: 1750000 },
  { month: 'Jul', revenue: 2855000, expenses: 1780000 },
  { month: 'Aug', revenue: 2910000, expenses: 1810000 },
  { month: 'Sep', revenue: 2980000, expenses: 1850000 },
];

export const alerts = [
  { severity: 'critical', icon: 'AlertCircle', title: '3 cows require treatment', detail: 'Willow, Buttercup, and Maple have active health events', color: 'destructive' },
  { severity: 'warning', icon: 'Clock', title: '5 cows due for pregnancy checks', detail: 'Checks recommended within 7 days', color: 'warning' },
  { severity: 'warning', icon: 'Calendar', title: '2 cows approaching calving', detail: 'Hazel due 15 Oct, Daisy due 22 Oct', color: 'warning' },
  { severity: 'info', icon: 'Package', title: 'Feed stock below reorder level', detail: 'Dairy meal estimated 5 days remaining', color: 'accent' },
  { severity: 'success', icon: 'CheckCircle', title: '18 breeding events completed', detail: 'This month — 6 AI, 8 heat, 4 pregnancy checks', color: 'success' },
];

export const aiInsights = [
  {
    type: 'warning',
    title: 'Milk production 8.4% below 30-day average',
    detail: '6 cows account for 61% of the decline. Cow A115 (Buttercup) has had 3 consecutive production drops following mastitis treatment.',
    action: 'Investigate affected animals',
  },
  {
    type: 'info',
    title: 'Feed cost per litre increased 11% this month',
    detail: 'Dairy meal prices rose from KSh 3,200 to KSh 3,650 per 50kg bag. At current consumption, this adds KSh 0.52/litre to your cost base.',
    action: 'Review feed suppliers',
  },
  {
    type: 'critical',
    title: 'Cow A125 (Willow) — milk withdrawal active',
    detail: 'Mastitis treatment administered 26 Sep. Milk must not enter the tank until 3 Oct. Estimated lost revenue: KSh 4,200.',
    action: 'View treatment record',
  },
];

export const dailyBriefing = {
  greeting: 'Good morning',
  farmName: 'Green Valley Dairy',
  yesterdayMilk: 2012,
  forecast: 2050,
  revenue: 'KSh 100,600',
  costPerLitre: 'KSh 31.40',
  marginPerLitre: 'KSh 18.60',
  herdTotal: 126,
  priorities: [
    { priority: 1, text: 'Check Cow A125 (Willow) — treatment withdrawal', severity: 'critical' },
    { priority: 2, text: 'Pregnancy test Cow A134 (Honey)', severity: 'warning' },
    { priority: 3, text: 'Reorder dairy meal — 5 days stock remaining', severity: 'warning' },
    { priority: 4, text: 'Vaccinate 8 calves — FMD booster due', severity: 'info' },
  ],
  insight: 'Your milk production has fallen 6.8% over the last 7 days. 72% of the decline comes from 9 cows. Six of these cows have recent health or feeding events.',
};

export const topProducers = [
  { tag: 'A104', name: 'Bella', litres: 24.2, trend: +6 },
  { tag: 'A139', name: 'Maple', litres: 19.4, trend: -7 },
  { tag: 'A115', name: 'Buttercup', litres: 20.1, trend: -24 },
  { tag: 'A112', name: 'Clover', litres: 18.5, trend: -4 },
  { tag: 'A130', name: 'Pepper', litres: 16.8, trend: -2 },
  { tag: 'A148', name: 'Luna', litres: 15.2, trend: -4 },
];

export const herdComposition = [
  { label: 'Lactating', value: 78, color: 'hsl(152 56% 30%)' },
  { label: 'Dry', value: 18, color: 'hsl(38 80% 52%)' },
  { label: 'Heifers', value: 16, color: 'hsl(200 70% 50%)' },
  { label: 'Calves', value: 14, color: 'hsl(142 60% 45%)' },
];

export const inventoryItems = [
  { name: 'Dairy Meal 50kg', category: 'Feed', stock: 12, unit: 'bags', reorder: 20, status: 'critical', daysRemaining: 5 },
  { name: 'Maize Silage', category: 'Feed', stock: 8, unit: 'tonnes', reorder: 5, status: 'ok', daysRemaining: 18 },
  { name: 'Mineral Mix 25kg', category: 'Feed', stock: 3, unit: 'bags', reorder: 5, status: 'warning', daysRemaining: 8 },
  { name: 'Mastitis Antibiotic', category: 'Medicine', stock: 4, unit: 'vials', reorder: 6, status: 'warning', daysRemaining: null },
  { name: 'FMD Vaccine', category: 'Medicine', stock: 2, unit: 'vials', reorder: 10, status: 'critical', daysRemaining: null },
  { name: 'Dewormer 1L', category: 'Medicine', stock: 8, unit: 'bottles', reorder: 4, status: 'ok', daysRemaining: null },
];

export const aiConversations = [
  { role: 'user', text: 'How much milk did we produce this week?' },
  { role: 'assistant', text: "This week your farm produced **13,379 litres** across 7 days. That's a **+4.2% increase** vs the previous week (12,841 litres). Sunday was your best day at 2,012 litres. Your top producer was Cow A104 (Bella) averaging 24.2L/day." },
  { role: 'user', text: 'Which cows have dropped production?' },
  { role: 'assistant', text: '6 cows have dropped production over the last 7 days:\n\n• **A115 (Buttercup)** — down 24% (mastitis treatment)\n• **A125 (Willow)** — down 100% (active treatment, milk withheld)\n• **A139 (Maple)** — down 7%\n• **A148 (Luna)** — down 4%\n• **A112 (Clover)** — down 4%\n• **A130 (Pepper)** — down 2%\n\n72% of the total decline comes from the first two cows, both of which have active health events.' },
  { role: 'user', text: 'What is my feed cost per litre?' },
  { role: 'assistant', text: "Your current feed cost per litre is **KSh 15.40**, based on KSh 920,000 in feed expenses and 59,600 litres produced this month. This is up **11%** from last month (KSh 13.90/L) due to dairy meal price increases. Your total cost per litre is KSh 31.40, giving you a margin of KSh 18.60 per litre." },
];

export const pricingPlans = [
  {
    name: 'Free',
    price: '0',
    period: 'forever',
    description: 'For small farms getting started',
    features: ['Up to 10 animals', 'Herd management', 'Milk recording', 'Basic dashboard', '1 farm', '7-day data history'],
    cta: 'Start Free',
    highlighted: false,
  },
  {
    name: 'Starter',
    price: '2,500',
    period: 'month',
    description: 'For growing dairy farms',
    features: ['Up to 50 animals', 'Everything in Free', 'Breeding & pregnancy', 'Health records', 'Milk sales & expenses', 'Basic AI insights', 'Offline mode', '2 farms'],
    cta: 'Start 14-day Trial',
    highlighted: false,
  },
  {
    name: 'Growth',
    price: '5,500',
    period: 'month',
    description: 'Most popular for commercial farms',
    features: ['Up to 100 animals', 'Everything in Starter', 'Feed & inventory', 'Calf management', 'Farm tasks & calendar', 'AI Farm Assistant', 'Advanced analytics', '5 farms', 'WhatsApp alerts'],
    cta: 'Start 14-day Trial',
    highlighted: true,
  },
  {
    name: 'Professional',
    price: '12,000',
    period: 'month',
    description: 'For large-scale operations',
    features: ['Up to 250 animals', 'Everything in Growth', 'AI anomaly detection', 'AI heat prediction', 'AI culling analysis', 'Voice & tag scanning', 'Multi-user roles', 'Unlimited farms', 'Priority support'],
    cta: 'Start 14-day Trial',
    highlighted: false,
  },
];

export const testimonials = [
  { name: 'John Mwangi', role: 'Owner, Green Valley Dairy', location: 'Kiambu, Kenya', quote: 'DairiQ paid for itself in the first month. The AI caught a production drop I would have missed — turned out three cows had subclinical mastitis. Saved me 40,000 shillings.', avatar: 'JM' },
  { name: 'Sarah Wanjiru', role: 'Farm Manager', location: 'Eldoret, Kenya', quote: `My workers can record milk on their phones even when there's no signal. Everything syncs when we get back to the parlour. No more lost paper records.`, avatar: 'SW' },
  { name: 'David Kiprop', role: 'Veterinarian', location: 'Nakuru, Kenya', quote: 'I manage health records for 5 farms through DairiQ. The withdrawal period alerts alone have prevented contaminated milk from reaching the tank at least a dozen times.', avatar: 'DK' },
  { name: 'Grace Achieng', role: 'Cooperative Chair', location: 'Kisumu, Kenya', quote: 'We moved 200 member farms onto DairiQ. Average production went up 12% in six months just from better record-keeping and heat detection.', avatar: 'GA' },
];

export const faqs = [
  { q: 'Does DairiQ work without internet?', a: 'Yes. DairiQ is built offline-first. You can record milk, health events, breeding, feeding, tasks, expenses, and inventory with no connection. Everything syncs automatically when you are back online, with conflict detection if two people edited the same record.' },
  { q: 'Can I use DairiQ on my phone?', a: 'Absolutely. DairiQ is mobile-first and works as a Progressive Web App — installable on Android and iOS. The interface is designed for fast entry with large buttons and minimal typing, perfect for use in the field.' },
  { q: 'How does the AI assistant work?', a: 'DairiQ AI queries your actual farm data — never hallucinating. Ask it anything about your production, breeding, health, or finances in plain language. It cites the underlying data and clearly states when information is insufficient. It never makes changes without your confirmation.' },
  { q: 'What about milk withdrawal management?', a: 'When you record a treatment with a withdrawal period, DairiQ automatically flags the cow and blocks her milk from the tank until clearance. The alert shows prominently on the dashboard and in the daily briefing.' },
  { q: 'Do you support M-Pesa payments?', a: 'Yes. We support M-Pesa, Stripe, Apple Pay, and Google Pay. For Kenyan farmers, M-Pesa is a first-class payment option for subscriptions.' },
  { q: 'Can I manage multiple farms?', a: 'Yes. Depending on your plan, you can manage 2 to unlimited farms from one account. Switch between farms instantly. Each farm has its own herd, settings, currency, and user permissions.' },
  { q: 'Is my farm data secure?', a: 'All data is encrypted in transit and at rest. Each farm is tenant-isolated — no other farm can access your data. We maintain full audit logs, support MFA, and you can export or delete your data at any time.' },
  { q: 'Can I import my existing records?', a: 'Yes. DairiQ has a CSV and Excel import wizard. Upload your file, map columns to the right fields, validate, and import. You can also enter animals manually during onboarding.' },
];

export const features = [
  { icon: 'Beef', title: 'Herd Management', description: 'Every animal has a full profile — tag, breed, lineage, lactation, health history, and a chronological timeline of every event.' },
  { icon: 'Milk', title: 'Milk Production', description: 'Record by session (morning, afternoon, evening). Track quality metrics, lactation curves, and detect drops automatically.' },
  { icon: 'Heart', title: 'Breeding & Pregnancy', description: 'Heat detection, AI records, pregnancy checks, calving. AI-powered heat prediction based on historical patterns.' },
  { icon: 'Stethoscope', title: 'Animal Health', description: 'Disease, treatment, vaccination tracking with automatic milk withdrawal management. Never sell contaminated milk.' },
  { icon: 'HeartPulse', title: 'Veterinary & Animal Health', description: 'Connect with verified veterinarians, request services, and keep every diagnosis, prescription and follow-up in one digital health record.' },
  { icon: 'Wheat', title: 'Feed & Rations', description: 'Track feed inventory, create ration plans, calculate cost per cow and cost per litre. AI flags feed-related production drops.' },
  { icon: 'Calculator', title: 'Farm Profitability', description: 'Revenue, expenses, cost per litre, profit per cow. Know exactly which animals and activities generate value.' },
  { icon: 'Bot', title: 'AI Farm Assistant', description: 'Ask questions in plain language. Get answers from your actual data. Daily intelligence briefing every morning.' },
  { icon: 'WifiOff', title: 'Offline-First', description: 'Full data capture without internet. Sync with conflict detection when connection returns. No record ever lost.' },
];
