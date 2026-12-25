import { type Answer,type Plan,type Language,type Source,type Metric,currentDate,dateRange,periodText,shift,sum,fmt,pct,number,matchAnimal,feedTotals,tr } from './core.ts';
type Row=Record<string,unknown>;
type Db={from:(table:string)=>any};
const sources:Record<string,Source>={herd:{label:'Herd',href:'/app/herd'},milk:{label:'Milk records',href:'/app/milk'},feed:{label:'Feed & rations',href:'/app/food'},health:{label:'Health records',href:'/app/health'},breeding:{label:'Breeding',href:'/app/breeding'},finance:{label:'Finance',href:'/app/finance'}};
function source(lang:Language,k:string):Source{const sw:Record<string,string>={herd:'Kundi la ng’ombe',milk:'Rekodi za maziwa',feed:'Chakula',health:'Rekodi za afya',breeding:'Uzazi',finance:'Fedha'};return {...sources[k],label:tr(lang,sources[k].label,sw[k])}}
const blank=(title:string,summary:string,items:string[]=[],metrics:Metric[]=[],links:Source[]=[],period?:string,caveat?:string):Answer=>({title,summary,items,metrics,sources:links,period,caveat});
const label=(row:Row)=>String(row.tag||row.name||'—')+(row.tag&&row.name?' · '+String(row.name):'');
function animalLinked(row:Row){const a=Array.isArray(row.animals)?row.animals[0]:row.animals;return a&&typeof a==='object'?label(a as Row):'—'}
function metric(l:string,v:string|number):Metric{return {label:l,value:String(v)}}
export class RequestError extends Error {status:number;safe:string;constructor(status:number,safe:string){super(safe);this.status=status;this.safe=safe}}
async function rows(db:Db,farmId:string,table:string,columns:string,filter?:(q:any)=>any):Promise<Row[]>{
 const out:Row[]=[];const pageSize=500;const maxPages=24;
 for(let page=0;page<maxPages;page++){
  let q=db.from(table).select('id,'+columns).eq('farm_id',farmId);
  if(filter)q=filter(q);
  const {data,error}=await q.order('id',{ascending:true}).range(page*pageSize,(page+1)*pageSize-1);
  if(error)throw new RequestError(503,'records_unavailable');
  if(!Array.isArray(data))throw new RequestError(503,'records_unavailable');
  out.push(...data);if(data.length<pageSize)return out;
 }
 throw new RequestError(422,'too_many_records');
}
const byDate=(r:{from:string;to:string})=>(q:any)=>q.gte('date',r.from).lte('date',r.to);
export async function answer(db:Db,farmId:string,farm:Row,plan:Plan,financeAllowed:boolean,draftAllowed:boolean,now=new Date()):Promise<Answer>{
 const lang=plan.language,t=(en:string,sw:string)=>tr(lang,en,sw),today=currentDate(now,String(farm.timezone||'Africa/Nairobi'));
 const range=dateRange(today,plan.period);
 const dateLabel=periodText(range);
 const money=(n:number)=>String(farm.currency||'KES')+' '+fmt(n,2);
 const auditNote=t('Based on saved, synced farm records. Missing entries are not evidence of zero activity.','Inategemea rekodi zilizohifadhiwa na kusawazishwa. Rekodi zinazokosekana si uthibitisho wa kutokuwa na shughuli.');
 const getAnimals=()=>rows(db,farmId,'animals','tag,name,status,pregnant,expected_calving,sold_date,deceased_date,sex');
 const active=(a:Row)=>!a.sold_date&&!a.deceased_date&&!['sold','deceased','dead'].includes(String(a.status).toLowerCase());
 const relevant=async()=>{const animals=await getAnimals();if(!plan.animal)return {animals:animals.filter(active),matched:null as Row|null};
   const matches=matchAnimal(animals,plan.animal);
   if(matches.length!==1)throw new RequestError(422,matches.length?'ambiguous_animal':'animal_not_found');
   return {animals:matches,matched:matches[0]};};
 const noRecords=(title:string,table:string,period?:string)=>blank(title,t('No saved records were found for this period. Record or sync the data first.','Hakuna rekodi zilizohifadhiwa kwa kipindi hiki. Ingiza au sawazisha data kwanza.'),[],[],[source(lang,table)],period,auditNote);
 if(plan.intent==='vet_safety')return blank(t('Veterinary advice','Ushauri wa daktari'),t('I can help you review recorded symptoms, diagnoses and veterinary follow-ups, but I cannot diagnose an animal, prescribe medicine or advise a dose. Contact your veterinarian, especially if an animal is very ill or has sudden severe symptoms.','Naweza kukusaidia kupitia dalili, uchunguzi na ufuatiliaji uliorekodiwa, lakini siwezi kutambua ugonjwa, kuagiza dawa au kupendekeza kipimo. Wasiliana na daktari wa mifugo hasa ikiwa mnyama ni mgonjwa sana.'),[],[],[source(lang,'health')]);
 if(plan.intent==='help')return blank(t('Let’s work with your farm records','Tutumie rekodi za shamba'),t('Ask me about milk by date or cow, herd numbers, feed stock, breeding, health, or farm finances. I can also preview a milk record. Try a specific period such as yesterday or last month.','Niulize kuhusu maziwa kwa tarehe au ng’ombe, idadi ya mifugo, chakula, uzazi, afya au fedha za shamba. Naweza pia kuandaa rasimu ya rekodi ya maziwa. Taja kipindi kama jana au mwezi uliopita.'));
 if(plan.intent==='record_milk'){
   if(!draftAllowed)return blank(t('Milk record preview','Rasimu ya maziwa'),t('Your current farm role cannot create a milk record.','Jukumu lako la shamba haliruhusu kuunda rekodi ya maziwa.'));
   if(!plan.animal||!plan.session||!plan.litres||!Number.isFinite(plan.litres)||plan.litres<=0||plan.litres>1000||!['today','yesterday'].includes(plan.period))return blank(t('A few details first','Maelezo zaidi kwanza'),t('Please specify the cow name or tag, litres, today or yesterday, and morning, afternoon or evening. Example: Record 12 litres for Daisy this morning.','Taja jina au nambari ya ng’ombe, lita, leo au jana, na asubuhi, mchana au jioni. Mfano: Rekodi lita 12 kwa Daisy asubuhi leo.'));
   const {matched}=await relevant();
   if(!matched||!active(matched)||!['Lactating','Sick'].includes(String(matched.status)))throw new RequestError(422,'invalid_milk_animal');
   const draft={animalId:String(matched.id),animalLabel:label(matched),date:range.from,session:plan.session,litres:plan.litres};
   return {...blank(t('Review milk record','Kagua rekodi ya maziwa'),t('Nothing has been saved. Check these details and open the normal milk recording form to confirm.','Hakuna kilichohifadhiwa. Kagua maelezo haya kisha fungua fomu ya maziwa kuthibitisha.'),[draft.animalLabel+' · '+draft.date+' · '+t(draft.session,{Morning:'Asubuhi',Afternoon:'Mchana',Evening:'Jioni'}[draft.session])],[metric(t('Litres','Lita'),fmt(draft.litres)+' L')],[source(lang,'milk')]),draft};
 }
 if(plan.intent==='herd'){
   const {animals}=await relevant();if(!animals.length)return noRecords(t('Herd overview','Muhtasari wa mifugo'),'herd');
   const metrics=[metric(t('Animals','Mifugo'),animals.length),metric(t('Lactating','Wanaokamuliwa'),animals.filter(a=>a.status==='Lactating').length),metric(t('Pregnant','Wajawazito'),animals.filter(a=>a.pregnant===true).length),metric(t('Sick','Wagonjwa'),animals.filter(a=>a.status==='Sick').length)];
   return blank(t('Herd overview','Muhtasari wa mifugo'),t('Current recorded herd status. Sold or deceased animals are excluded from the active herd.','Hali ya mifugo iliyorekodiwa. Waliouzwa au kufa hawajahesabiwa katika kundi hai.'),plan.animal?animals.map(a=>label(a)+' · '+String(a.status)):[],metrics,[source(lang,'herd')],today,auditNote);
 }
 if(plan.intent==='milk'||plan.intent==='milk_trend'){
   const matched=plan.animal?(await relevant()).matched:null;
   const validRange=['next30','next_month'].includes(plan.period)?dateRange(today,'today'):range;
   const fetchMilk=(r:{from:string;to:string})=>rows(db,farmId,'milk_records','date,litres,animal_id,animals:animals(tag,name)',q=>{q=byDate(r)(q);return matched?q.eq('animal_id',matched.id):q});
   const recent=await fetchMilk(validRange);
   if(plan.intent==='milk'){
    if(!recent.length)return noRecords(t('Milk production','Uzalishaji wa maziwa'),'milk',periodText(validRange));
    const total=sum(recent,'litres'),days=new Set(recent.map(r=>r.date)).size;
    const byCow=new Map<string,{name:string;litres:number}>();for(const r of recent){if(!r.animal_id)continue;const k=String(r.animal_id);const v=byCow.get(k)||{name:animalLinked(r),litres:0};v.litres+=number(r.litres);byCow.set(k,v)}
    const top=Array.from(byCow.values()).sort((a,b)=>b.litres-a.litres).slice(0,5).map(v=>v.name+' · '+fmt(v.litres)+' L');
    return blank(t('Milk production','Uzalishaji wa maziwa'),matched?label(matched):t('Total milk entered in your records for the selected period.','Jumla ya maziwa yaliyoingizwa kwa kipindi hiki.'),top,[metric(t('Recorded milk','Maziwa yaliyorekodiwa'),fmt(total)+' L'),metric(t('Entries','Rekodi'),recent.length),metric(t('Days recorded','Siku zilizorekodiwa'),days)],[source(lang,'milk')],periodText(validRange),auditNote);
   }
   const length=Math.round((Date.parse(validRange.to)-Date.parse(validRange.from))/86400000)+1;
   const priorRange={from:shift(validRange.from,-length),to:shift(validRange.from,-1)};
   const prior=await fetchMilk(priorRange);
   if(!recent.length||!prior.length)return blank(t('Milk trend','Mwenendo wa maziwa'),t('There are not enough records in both periods for a reliable comparison.','Hakuna rekodi za kutosha katika vipindi vyote viwili kwa ulinganisho.'),[],[metric(t('Current recorded milk','Maziwa ya sasa'),recent.length?fmt(sum(recent,'litres'))+' L':'—'),metric(t('Previous recorded milk','Maziwa ya awali'),prior.length?fmt(sum(prior,'litres'))+' L':'—')],[source(lang,'milk')],periodText(validRange)+' / '+periodText(priorRange),auditNote);
   const a=sum(recent,'litres'),b=sum(prior,'litres'),change=pct(a,b),d1=new Set(recent.map(r=>r.date)).size,d2=new Set(prior.map(r=>r.date)).size;
   return blank(t('Milk trend','Mwenendo wa maziwa'),t('Comparison of recorded milk in equal-length periods. Check the recording coverage before interpreting the change.','Ulinganisho wa maziwa yaliyorekodiwa katika vipindi vya urefu sawa. Kagua ukamilifu wa rekodi kabla ya kutafsiri mabadiliko.'),[t('Recorded days in current / previous period: ','Siku zilizorekodiwa sasa / awali: ')+d1+' / '+d2],[metric(t('Current','Sasa'),fmt(a)+' L'),metric(t('Previous','Awali'),fmt(b)+' L'),metric(t('Change','Mabadiliko'),change===null?'—':(change>=0?'+':'')+fmt(change)+'%')],[source(lang,'milk')],periodText(validRange)+' / '+periodText(priorRange),auditNote);
 }
 if(plan.intent==='finance'){
   if(!financeAllowed)return blank(t('Finance access restricted','Ufikiaji wa fedha umezuiwa'),t('Only authorised farm owners, administrators and accountants can view farm financial insights.','Ni wamiliki, wasimamizi na wahasibu walioidhinishwa tu wanaoweza kuona taarifa za fedha.'));
   const [expenses,sales]=await Promise.all([rows(db,farmId,'expenses','date,amount,category',byDate(range)),rows(db,farmId,'milk_sales','date,total,litres,payment_status',byDate(range))]);
   if(plan.category){
     const k=plan.category.toLowerCase();const matched=expenses.filter(r=>String(r.category||'').toLowerCase().includes(k));
     if(!matched.length)return noRecords(t('Expense category','Aina ya gharama'),'finance',dateLabel);
     return blank(t('Recorded '+plan.category+' expenses','Gharama zilizorekodiwa: '+plan.category),t('Amount from saved expenses in this category.','Kiasi kutoka kwa gharama zilizohifadhiwa za aina hii.'),[],[metric(t('Total expenses','Jumla ya gharama'),money(sum(matched,'amount'))),metric(t('Entries','Rekodi'),matched.length)],[source(lang,'finance')],dateLabel,auditNote);
   }
   if(!expenses.length&&!sales.length)return noRecords(t('Farm finances','Fedha za shamba'),'finance',dateLabel);
   const inc=sum(sales,'total'),exp=sum(expenses,'amount'),litres=sum(sales,'litres');
   const categories=new Map<string,number>();for(const e of expenses){const k=String(e.category||'Other');categories.set(k,(categories.get(k)||0)+number(e.amount))}
   return blank(t('Farm finances','Fedha za shamba'),t('Recorded milk sales less recorded expenses, not a full accounting profit or cash balance.','Mauzo ya maziwa yaliyorekodiwa chini ya gharama zilizorekodiwa; si faida kamili ya kihasibu wala salio la fedha.'),Array.from(categories.entries()).sort((a,b)=>b[1]-a[1]).slice(0,5).map(([k,v])=>k+' · '+money(v)),[metric(t('Milk sales','Mauzo ya maziwa'),money(inc)),metric(t('Expenses','Gharama'),money(exp)),metric(t('Recorded margin','Tofauti iliyorekodiwa'),money(inc-exp)),metric(t('Expense per litre sold','Gharama kwa lita iliyouzwa'),litres>0?money(exp/litres):'—')],[source(lang,'finance')],dateLabel,auditNote);
 }
 if(plan.intent==='breeding'){
   const {animals}=await relevant();
   if(!animals.length)return noRecords(t('Breeding overview','Muhtasari wa uzazi'),'breeding',dateLabel);
   const pregnant=animals.filter(a=>a.pregnant===true),due=pregnant.filter(a=>typeof a.expected_calving==='string'&&a.expected_calving>=range.from&&a.expected_calving<=range.to).sort((a,b)=>String(a.expected_calving).localeCompare(String(b.expected_calving)));
   const overdue=pregnant.filter(a=>typeof a.expected_calving==='string'&&a.expected_calving<today);
   const eventRange=['next30','next_month'].includes(plan.period)?dateRange(today,'last30'):range;
   const history=await rows(db,farmId,'breeding_events','date,event_type,animal_id,animals:animals(tag,name)',q=>{q=byDate(eventRange)(q);return plan.animal?q.eq('animal_id',animals[0].id):q});
   history.sort((a,b)=>String(b.date).localeCompare(String(a.date)));
   return blank(t('Breeding and calving','Uzazi na kuzaa'),t('Expected dates are from farm records; actual calving can vary. Recent breeding events are also shown. Review overdue or missing dates with your vet.','Tarehe zinazotarajiwa zinatokana na rekodi za shamba; tarehe halisi inaweza kutofautiana. Matukio ya uzazi ya hivi karibuni pia yanaonyeshwa. Kagua tarehe na daktari.'),due.slice(0,15).map(a=>label(a)+' · '+String(a.expected_calving)).concat(overdue.slice(0,5).map(a=>t('Overdue: ','Imepita: ')+label(a)+' · '+String(a.expected_calving))).concat(history.slice(0,5).map(r=>String(r.date)+' · '+animalLinked(r)+' · '+String(r.event_type))),[metric(t('Pregnant','Wajawazito'),pregnant.length),metric(t('Due in selected period','Wanatarajiwa kipindi hiki'),due.length),metric(t('Past expected date','Tarehe imepita'),overdue.length),metric(t('Missing expected date','Tarehe haijawekwa'),pregnant.filter(a=>!a.expected_calving).length)],[source(lang,'breeding')],dateLabel,auditNote);
 }
 if(plan.intent==='health'||plan.intent==='overview'){
   const {animals,matched}=await relevant();
   const filterAnimal=(q:any)=>matched?q.eq('animal_id',matched.id):q;
   const [events,withdrawals,followups,diagnoses,inventory]=await Promise.all([
    rows(db,farmId,'health_events','animal_id,event_type,status,withdrawal_end,animals:animals(tag,name)',q=>filterAnimal(q.eq('status','Active'))),
    rows(db,farmId,'animal_withdrawal_periods','animal_id,withdrawal_type,ends_on,animals:animals(tag,name)',q=>filterAnimal(q.lte('starts_on',today).gte('ends_on',today))),
    rows(db,farmId,'animal_health_followups','animal_id,followup_type,due_date,animals:animals(tag,name)',q=>filterAnimal(q.eq('status','PENDING').lt('due_date',today))),
    plan.intent==='health'?rows(db,farmId,'animal_diagnoses','animal_id,diagnosis,diagnosed_at,animals:animals(tag,name)',q=>filterAnimal(q.gte('diagnosed_at',shift(range.from,-1)).lt('diagnosed_at',shift(range.to,2)))).then(items=>items.filter(item=>{const day=currentDate(new Date(String(item.diagnosed_at)),String(farm.timezone||'Africa/Nairobi'));return day>=range.from&&day<=range.to})):Promise.resolve([]),
    plan.intent==='overview'?rows(db,farmId,'feed_inventory','name,current_stock,reorder_level,unit'):Promise.resolve([]),
   ]);
   const sick=animals.filter(a=>a.status==='Sick');
   const legacyWithdrawals=events.filter(e=>typeof e.withdrawal_end==='string'&&e.withdrawal_end>=today);
   const withdrawalAnimals=new Set([...withdrawals,...legacyWithdrawals].map(e=>e.animal_id).filter(Boolean));
   const low=inventory.filter(i=>number(i.reorder_level??0)>0&&number(i.current_stock??0)<=number(i.reorder_level));
   const due=animals.filter(a=>a.pregnant&&typeof a.expected_calving==='string'&&a.expected_calving<=shift(today,14));
   const repeat=new Map<string,{name:string;count:number}>();for(const d of diagnoses){const k=String(d.animal_id)+':'+String(d.diagnosis).trim().toLowerCase();const v=repeat.get(k)||{name:animalLinked(d)+' · '+String(d.diagnosis||t('Unspecified','Haijatajwa')),count:0};v.count++;repeat.set(k,v)}
   const recurring=Array.from(repeat.values()).filter(a=>a.count>1).sort((a,b)=>b.count-a.count);
   const common=new Map<string,number>();for(const d of diagnoses){const k=String(d.diagnosis||t('Unspecified','Haijatajwa')).trim();common.set(k,(common.get(k)||0)+1)}
   const commonItems=Array.from(common.entries()).sort((a,b)=>b[1]-a[1]).slice(0,5).map(([name,count])=>t('Recorded diagnosis: ','Uchunguzi uliorekodiwa: ')+name+' ('+count+')');
   const metrics=[metric(t('Sick animals','Wagonjwa'),sick.length),metric(t('Active health events','Matukio hai ya afya'),events.length),metric(t('Animals in withdrawal','Mifugo kipindi cha kusubiri'),withdrawalAnimals.size),metric(t('Overdue vet follow-ups','Ufuatiliaji wa daktari uliochelewa'),followups.length)];
   if(plan.intent==='overview'){metrics.push(metric(t('Low feed items','Chakula kidogo'),low.length),metric(t('Calving due within 14 days or overdue','Kuzaa ndani ya siku 14 au kumechelewa'),due.length))}
   else metrics.push(metric(t('Recorded diagnoses','Uchunguzi uliorekodiwa'),diagnoses.length),metric(t('Repeated diagnosis records','Uchunguzi uliorudiwa'),recurring.length));
   const items=[...sick.slice(0,5).map(a=>t('Sick: ','Mgonjwa: ')+label(a)),...events.slice(0,5).map(e=>animalLinked(e)+' · '+String(e.event_type)),...withdrawals.slice(0,5).map(w=>animalLinked(w)+' · '+String(w.withdrawal_type)+' · '+t('until ','hadi ')+String(w.ends_on)),...legacyWithdrawals.slice(0,5).map(w=>animalLinked(w)+' · '+t('withdrawal until ','kipindi cha kusubiri hadi ')+String(w.withdrawal_end)),...followups.slice(0,5).map(e=>animalLinked(e)+' · '+String(e.followup_type)+' · '+t('due ','tarehe ')+String(e.due_date)),...commonItems,...recurring.slice(0,5).map(v=>v.name+' ('+v.count+')'),...low.slice(0,5).map(v=>t('Low stock: ','Akiba ndogo: ')+String(v.name)+' · '+String(v.current_stock)+' '+String(v.unit)),...due.slice(0,5).map(a=>t('Calving: ','Kuzaa: ')+label(a)+' · '+String(a.expected_calving))];
   return blank(plan.intent==='overview'?t('Your farm priorities','Vipaumbele vya shamba'):t('Herd health','Afya ya mifugo'),t('Review these recorded items. Contact a veterinarian about symptoms, repeated cases, withdrawal restrictions or urgent animal health concerns.','Kagua rekodi hizi. Wasiliana na daktari kuhusu dalili, matukio yaliyorudiwa, muda wa kusubiri au dharura ya afya ya mifugo.'),items,metrics,plan.intent==='overview'?[source(lang,'health'),source(lang,'feed'),source(lang,'breeding')]:[source(lang,'health')],plan.intent==='health'?dateLabel+'; '+t('current alerts as of ','tahadhari za sasa hadi ')+today:today,t('This is a summary of recorded farm data, not a veterinary diagnosis. Review repeated cases, overdue follow-ups and withdrawal restrictions with your appointed veterinarian. '+auditNote,'Huu ni muhtasari wa rekodi za shamba, si utambuzi wa ugonjwa. Kagua matukio yaliyorudiwa, ufuatiliaji uliochelewa na vikwazo vya muda wa kusubiri na daktari wa mifugo. '+auditNote));
 }
 if(plan.intent==='feed'){
   // Two completed seven-day periods; never combine kilograms with litres or other units.
   const r={from:shift(today,-7),to:shift(today,-1)},p={from:shift(today,-14),to:shift(today,-8)};
   const [recent,prior,recentFeed,priorFeed,inventory]=await Promise.all([
    rows(db,farmId,'milk_records','date,litres',byDate(r)),rows(db,farmId,'milk_records','date,litres',byDate(p)),
    rows(db,farmId,'feed_transactions','date,feed_inventory_id,type,quantity',byDate(r)),rows(db,farmId,'feed_transactions','date,feed_inventory_id,type,quantity',byDate(p)),
    rows(db,farmId,'feed_inventory','name,unit,current_stock,reorder_level')
   ]);
   const low=inventory.filter(i=>number(i.reorder_level??0)>0&&number(i.current_stock??0)<=number(i.reorder_level));
   const a=recent.length?sum(recent,'litres'):null,b=prior.length?sum(prior,'litres'):null,ch=a!==null&&b!==null?pct(a,b):null;
   const curr=feedTotals(recentFeed,inventory),prev=feedTotals(priorFeed,inventory);
   const items=[...low.map(i=>t('Low stock: ','Akiba ndogo: ')+String(i.name)+' · '+String(i.current_stock)+' '+String(i.unit)),...curr.slice(0,8).map(i=>{const old=prev.find(v=>v.id===i.id&&v.unit===i.unit);return i.name+' · '+fmt(i.quantity)+' '+i.unit+(old?t(' vs ',' dhidi ya ')+fmt(old.quantity)+' '+i.unit:'')})];
   return blank(t('Feed and milk relationship','Uhusiano wa chakula na maziwa'),t('Two complete seven-day periods. Stock and consumption changes can be reviewed alongside milk yield, but this comparison cannot prove that feed caused a change.','Vipindi viwili kamili vya siku saba. Mabadiliko ya akiba na matumizi yanaweza kulinganishwa na maziwa, lakini hayathibitishi kuwa chakula ndicho sababu.'),items,[metric(t('Current recorded milk','Maziwa ya sasa'),a===null?'—':fmt(a)+' L'),metric(t('Previous recorded milk','Maziwa ya awali'),b===null?'—':fmt(b)+' L'),metric(t('Change','Mabadiliko'),ch===null?'—':fmt(ch)+'%'),metric(t('Low stock items','Aina zenye akiba ndogo'),low.length)],[source(lang,'feed'),source(lang,'milk')],periodText(r)+' / '+periodText(p),t('Compare each feed item in its own unit. Empty or incomplete records cannot establish a production trend.','Linganisha kila aina ya chakula kwa kipimo chake. Rekodi tupu au pungufu haziwezi kuthibitisha mwenendo.'));
 }
 return blank(t('No matching insight','Hakuna taarifa inayolingana'),t('Try asking about your milk, herd, feed, breeding, health or finances.','Jaribu kuuliza kuhusu maziwa, mifugo, chakula, uzazi, afya au fedha.'));
}
export const errors:Record<string,[string,string]>={records_unavailable:['Farm records could not be retrieved. Please try again; no result has been invented.','Rekodi za shamba hazikupatikana. Jaribu tena; hakuna jibu lililobuniwa.'],too_many_records:['This period has too many records for a reliable answer. Choose a shorter period or open the source dashboard.','Kipindi hiki kina rekodi nyingi sana. Chagua kipindi kifupi au fungua dashibodi.'],animal_not_found:['I could not find that cow in the selected farm. Use its exact name or tag.','Sikuweza kumpata ng’ombe huyo. Tumia jina au nambari yake kamili.'],ambiguous_animal:['More than one cow matches. Please use the unique ear tag.','Zaidi ya ng’ombe mmoja analingana. Tumia nambari ya kipekee ya sikio.'],invalid_milk_animal:['That animal is not eligible for milk recording.','Mnyama huyo hastahili kurekodiwa maziwa.']};
