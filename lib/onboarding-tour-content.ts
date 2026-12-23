export type TourRole = 'farmer' | 'driver' | 'supplier' | 'veterinarian';
type Copy = { en: string; sw: string };
type Step = { key:string; title:Copy; body:Copy };
type Guide = { title:Copy; description:Copy; steps:Step[] };
const copy=(en:string,sw:string):Copy=>({en,sw});
const step=(key:string,title:Copy,body:Copy):Step=>({key,title,body});
export const ONBOARDING_TOURS: Record<TourRole,Guide> = {
 driver:{
  title:copy('Welcome to DairiQ Driver','Karibu kwenye DairiQ Driver'),
  description:copy('Your driver application is awaiting verification.','Ombi lako la udereva linasubiri uthibitishaji.'),
  steps:[
   step('vehicle',copy('Your vehicle and identity','Gari na utambulisho wako'),copy('Check your selfie, vehicle photo, identity and licence documents in your driver profile.','Kagua picha yako, picha ya gari, kitambulisho na leseni kwenye wasifu wako.')),
   step('driver-review',copy('Track driver verification','Fuatilia uthibitishaji wa dereva'),copy('Open Verification details for your status and any feedback from DairiQ.','Fungua maelezo ya uthibitishaji kuona hali na maoni kutoka DairiQ.')),
   step('driver-jobs',copy('Get ready for your first job','Jiandae kwa kazi yako ya kwanza'),copy('After approval, go on duty, share your location, accept delivery requests and follow the pickup and handover steps. Your earnings and delivery history are in the driver workspace.','Baada ya idhini, anza zamu, shiriki eneo lako, kubali ombi la usafirishaji na fuata hatua za kuchukua na kukabidhi bidhaa. Mapato na historia ziko kwenye dashibodi ya dereva.')),
  ]},
 supplier:{
  title:copy('Welcome to DairiQ Supplier','Karibu kwenye DairiQ Supplier'),
  description:copy('Your supplier application is awaiting verification.','Ombi lako la usambazaji linasubiri uthibitishaji.'),
  steps:[
   step('business-profile',copy('Check your business details','Kagua taarifa za biashara'),copy('Review your business name, contact details, pickup location and submitted verification documents.','Kagua jina la biashara, mawasiliano, eneo la kuchukulia bidhaa na hati za uthibitishaji ulizotuma.')),
   step('supplier-payout',copy('Check your payout details','Kagua taarifa za malipo'),copy('Make sure the selected bank or M-PESA payout details are correct. Follow any verification feedback in your application; do not submit duplicate applications.','Hakikisha taarifa za akaunti ya benki au M-PESA ni sahihi. Fuata maoni ya uthibitishaji kwenye ombi lako; usitume ombi mara mbili.')),
   step('supplier-sales',copy('Start selling after approval','Anza kuuza baada ya idhini'),copy('Your supplier workspace will open after approval. Add catalogue products and stock, manage orders and collection or delivery, and track eligible earnings and payouts.','Dashibodi ya msambazaji itafunguka baada ya idhini. Ongeza bidhaa na akiba, dhibiti oda, uchukuaji au usafirishaji na fuatilia mapato yanayostahili na malipo.')),
  ]},
 veterinarian:{
  title:copy('Welcome to DairiQ Vet','Karibu kwenye DairiQ Vet'),
  description:copy('Your veterinary application is awaiting professional verification.','Ombi lako la udaktari wa mifugo linasubiri uthibitishaji wa kitaaluma.'),
  steps:[
   step('professional-profile',copy('Check your professional profile','Kagua wasifu wako wa kitaaluma'),copy('Review your Kenya Veterinary Board registration details, qualifications, practice location and uploaded credentials.','Kagua taarifa za usajili wa Kenya Veterinary Board, sifa za kitaaluma, eneo la kazi na hati ulizopakia.')),
   step('vet-review',copy('Follow your professional verification','Fuatilia uthibitishaji wa kitaaluma'),copy('Check your application status and any feedback on your credentials. If corrections are requested, update the application before resubmitting.','Angalia hali ya ombi na maoni kuhusu vyeti vyako. Ukiombwa kufanya marekebisho, sasisha ombi kabla ya kulituma tena.')),
   step('vet-care',copy('Start caring for farms after approval','Anza kuhudumia mashamba baada ya idhini'),copy('Once approved, manage farmer service requests, appointments and consultations, record treatments, issue invoices and track your earnings in the vet workspace.','Baada ya idhini, dhibiti maombi ya huduma, miadi na mashauriano, rekodi matibabu, toa ankara na fuatilia mapato kwenye dashibodi ya daktari wa mifugo.')),
  ]},
 farmer:{
  title:copy('Welcome to your farm','Karibu kwenye shamba lako'),
  description:copy('Start with your farm’s daily records.','Anza na rekodi za kila siku za shamba lako.'),
  steps:[
   step('herd',copy('Your herd','Kundi lako la ng’ombe'),copy('Add cattle and their identification details so milk, health and breeding records are linked to the right animals.','Ongeza ng’ombe na taarifa za utambulisho ili rekodi za maziwa, afya na uzazi ziunganishwe na wanyama sahihi.')),
   step('milk',copy('Daily milk recording','Rekodi za maziwa kila siku'),copy('Record milk yield and review daily and weekly production from your farm dashboard.','Rekodi kiasi cha maziwa na kagua uzalishaji wa kila siku na wiki kwenye dashibodi.')),
   step('health',copy('Health and breeding','Afya na uzazi'),copy('Track treatments, vaccinations, breeding events and pregnancy; request veterinary support when needed.','Fuatilia matibabu, chanjo, matukio ya uzazi na mimba; omba huduma za daktari wa mifugo inapohitajika.')),
   step('feed',copy('Feed and rations','Chakula na mgao wa lishe'),copy('Manage feed stock and ration plans for lactating, dry and in-calf animals.','Dhibiti akiba ya chakula na mipango ya lishe ya ng’ombe wanaokamua, waliokauka na wenye mimba.')),
   step('finance',copy('Farm finances and purchases','Fedha na ununuzi wa shamba'),copy('Use Finance to track farm income and expenses, and Marketplace to find supplies when you need them.','Tumia Fedha kufuatilia mapato na matumizi, na Soko kupata vifaa unapovihitaji.')),
  ]}
};
export function getOnboardingTour(role:TourRole,language:string,canAccessFinance=true){
 const locale=language==='sw'?'sw':'en';const guide=ONBOARDING_TOURS[role];
 return {title:guide.title[locale],description:guide.description[locale],
  steps:guide.steps.filter(s=>role!=='farmer'||canAccessFinance||s.key!=='finance').map(s=>({key:s.key,title:s.title[locale],body:s.body[locale]}))};
}
