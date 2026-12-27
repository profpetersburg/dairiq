// The model selects an allowlisted question only. All numbers and actions are deterministic.
export const intents = ['overview','herd','milk','milk_trend','feed','finance','breeding','health','record_milk','help','vet_safety'] as const;
export const periods = ['today','yesterday','last7','last_week','last30','this_month','last_month','next30','next_month','last90'] as const;
export type Intent = typeof intents[number];
export type Period = typeof periods[number];
export type Language = 'en'|'sw';
export type Plan = {intent:Intent;period:Period;animal?:string;category?:string;litres?:number;session?:'Morning'|'Afternoon'|'Evening';language:Language};
export type Metric = {label:string;value:string};
export type Source = {label:string;href:string};
export type MilkDraft = {animalId:string;animalLabel:string;date:string;session:'Morning'|'Afternoon'|'Evening';litres:number};
export type Answer = {title:string;summary:string;metrics:Metric[];items:string[];sources:Source[];period?:string;caveat?:string;draft?:MilkDraft;context?:Plan;mode?:'language_model'|'local';degraded?:boolean;remaining?:number|null};
export const tr=(lang:Language,en:string,sw:string)=>lang==='sw'?sw:en;
const field=(x:unknown,n=80)=>typeof x==='string'?x.trim().slice(0,n):'';
const norm=(s:string)=>s.toLowerCase().normalize('NFKC').trim();
export const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
export function parsePlan(input:unknown,language:Language):Plan|null{
 if(!input||typeof input!=='object')return null;
 const o=input as Record<string,unknown>;
 if(!intents.includes(o.intent as Intent)||!periods.includes(o.period as Period))return null;
 const p:Plan={intent:o.intent as Intent,period:o.period as Period,language:o.language==='sw'?'sw':o.language==='en'?'en':language};
 const animal=field(o.animal);if(animal)p.animal=animal;
 const category=field(o.category,60);if(category)p.category=category;
 if(typeof o.litres==='number'&&Number.isFinite(o.litres)&&o.litres>0&&o.litres<=1000)p.litres=o.litres;
 if(['Morning','Afternoon','Evening'].includes(String(o.session)))p.session=o.session as Plan['session'];
 return p;
}
export function currentDate(now:Date,timezone?:string|null){
 let tz=timezone||'Africa/Nairobi';
 try{new Intl.DateTimeFormat('en',{timeZone:tz});}catch{tz='Africa/Nairobi'}
 const p=new Intl.DateTimeFormat('en-GB',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 return ['year','month','day'].map(k=>p.find(v=>v.type===k)?.value).join('-');
}
export function shift(date:string,days:number){const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)}
export function dateRange(today:string,period:Period):{from:string;to:string}{
 const first=today.slice(0,7)+'-01';
 switch(period){
 case 'today':return {from:today,to:today};
 case 'yesterday':return {from:shift(today,-1),to:shift(today,-1)};
 case 'last7':return {from:shift(today,-7),to:shift(today,-1)};
 case 'last_week':{const n=(new Date(today+'T00:00:00Z').getUTCDay()+6)%7;return {from:shift(today,-n-7),to:shift(today,-n-1)}}
 case 'last30':return {from:shift(today,-30),to:shift(today,-1)};
 case 'last_month':{const end=shift(first,-1);return {from:end.slice(0,7)+'-01',to:end}}
 case 'next30':return {from:today,to:shift(today,30)};
 case 'next_month':{const d=new Date(first+'T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+1);const from=d.toISOString().slice(0,10);d.setUTCMonth(d.getUTCMonth()+1);return {from,to:shift(d.toISOString().slice(0,10),-1)}}
 case 'last90':return {from:shift(today,-89),to:today};
 default:return {from:first,to:today};
 }
}
export const periodText=(r:{from:string;to:string})=>r.from===r.to?r.from:r.from+' – '+r.to;
export function localPlan(question:string,language:Language,previous?:Plan|null):Plan{
 const q=norm(question),sw=/\b(maziwa|ng.?ombe|chakula|gharama|leo|jana|wiki|mwezi|afya|rekodi|mimba|ndama|lita)\b/i.test(q);
 const lang=sw?'sw':language;
 let period:Period='today';
 const explicitPeriod=/\b(yesterday|jana)\b/.test(q)?'yesterday':/\b(last month|mwezi uliopita)\b/.test(q)?'last_month':/\b(last week|wiki iliyopita)\b/.test(q)?'last_week':/\b(last (?:7|seven) days|siku 7)\b/.test(q)?'last7':/\b(last 30 days|siku 30)\b/.test(q)?'last30':/\b(this month|month to date|mwezi huu)\b/.test(q)?'this_month':/\b(next month|mwezi ujao)\b/.test(q)?'next_month':/\b(next 30 days)\b/.test(q)?'next30':/\b(today|leo)\b/.test(q)?'today':null;
 if(explicitPeriod)period=explicitPeriod;
 const make=(intent:Intent,def:Period=period,extra:Partial<Plan>={}):Plan=>({intent,period:explicitPeriod||def,language:lang,...extra});
 if(/\b(dose|dosage|antibiotic|prescribe|medicine|diagnose|what drug|what treatment|dawa|tiba|kipimo)\b/.test(q))return make('vet_safety');
 if(/^(?:please\s+|tafadhali\s+)?(?:record|log|enter|add|rekodi|andika)\b/.test(q)&&/\b(milk|litres?|liters?|lita|maziwa)\b/.test(q)){
  const amount=q.match(/(\d+(?:\.\d+)?)\s*(?:litres?|liters?|lita|l)\b/)||q.match(/\b(?:litres?|liters?|lita)\s+(\d+(?:\.\d+)?)/);
  const m=question.match(/(?:\bfor\b|\bfrom\b|\bya\b|\bkwa\b)\s+(.+?)(?:\s+(?:this|today|yesterday|morning|afternoon|evening|leo|jana|asubuhi|jioni|mchana)\b|[.!?]|$)/i);
  const session=/\b(evening|jioni)\b/.test(q)?'Evening':/\b(afternoon|mchana)\b/.test(q)?'Afternoon':/\b(morning|asubuhi)\b/.test(q)?'Morning':undefined;
  return make('record_milk','today',{litres:amount?Number(amount[1]):undefined,animal:m?.[1]?.trim(),session});
 }
 if(/\b(feed|feeding|ration|stock|chakula|malisho)\b/.test(q)&&!/\b(cost|expenses?|spend|spent|gharama)\b/.test(q))return make('feed','last7');
 if(/\b(profit|income|revenue|sales|expenses?|finance|cost|spend|spent|gharama|faida|mapato|mauzo)\b/.test(q))return make('finance','this_month',{category:/\b(feed|chakula|malisho)\b/.test(q)?'feed':undefined});
 if(/\b(calv\w*|breed\w*|pregnan\w*|heat|mimba|ndama|kuzaa)\b/.test(q))return make('breeding',/\b(recent|history|events|last|historia)\b/.test(q)?'last30':'next30');
 if(/\b(sick|health|vet|withdrawal|mastitis|treatment|diagnos\w*|afya|wagonjwa|mgonjwa|daktari)\b/.test(q))return make('health','last90');
 if(/\b(urgent|overview|priority|priorities|attention|insights|action|important|haraka|kipaumbele)\b/.test(q))return make('overview','today');
 if(/\b(milk|litres?|liters?|maziwa|lita)\b/.test(q)){
  const trend=/\b(trend|drop|decline|fall|compare|increasing|decrease|kushuka|mwenendo)\b/.test(q);
  const m=question.match(/(?:\bfor\b|\bfrom\b|\bya\b)\s+(.+?)(?:\s+(?:today|yesterday|this|last|leo|jana|wiki)\b|[.!?]|$)/i);
  return make(trend?'milk_trend':'milk',trend?'last7':'today',m&&!/^(my|the|this|all)\b/i.test(m[1])?{animal:m[1].trim()}: {});
 }
 if(/\b(herd|cows?|animals?|lactating|ng.?ombe)\b/.test(q))return make('herd');
 if(previous&&!['help','record_milk','vet_safety'].includes(previous.intent)){
  if(explicitPeriod&&/^(and |what about |how about |na |je |yesterday|today|last|this|jana|leo|wiki|mwezi)/.test(q))return {...previous,period:explicitPeriod,language:lang};
  const follow=question.match(/^(?:and\s+)?(?:for|from|ya|kwa)\s+(.+?)[?.!]?$/i);if(follow&&follow[1].length<=80)return {...previous,animal:follow[1].trim(),language:lang};
 }
 return make('help');
}
// A record draft may only originate from an explicit request with a stated quantity.
// Even when the language model proposes a draft, no write is possible at this endpoint.
export function safeModelPlan(value:unknown,question:string,language:Language,fallback:Plan):Plan{
 const plan=parsePlan(value,language);if(!plan)return fallback;
 if(fallback.intent==='vet_safety'||fallback.intent==='record_milk')return fallback;
 if(plan.intent==='record_milk')return fallback;
 if(plan.intent==='milk'||plan.intent==='milk_trend'||plan.intent==='finance'){
  if(plan.period==='next30'||plan.period==='next_month')return fallback;
 }
 return plan;
}
export const number=(v:unknown)=>{const n=Number(v);if(!Number.isFinite(n))throw Error('Invalid recorded numeric value');return n};
export const sum=(rows:Record<string,unknown>[],key:string)=>rows.reduce((s,r)=>s+number(r[key]??0),0);
export const pct=(current:number,prior:number)=>prior>0?(current-prior)/prior*100:null;
export const fmt=(n:number,digits=1)=>n.toLocaleString('en-KE',{minimumFractionDigits:digits,maximumFractionDigits:digits});
export function matchAnimal<T extends {name?:unknown;tag?:unknown}>(animals:T[],term:string){
 const safe=norm(term);return animals.filter(a=>[a.name,a.tag].some(n=>typeof n==='string'&&norm(n)===safe));
}
export function feedTotals(transactions:Record<string,unknown>[],inventory:Record<string,unknown>[]){
 const items=new Map(inventory.map(r=>[r.id,r]));
 const totals=new Map<string,{id:string;name:string;unit:string;quantity:number}>();
 for(const row of transactions){if(row.type!=='CONSUME')continue;const item=items.get(row.feed_inventory_id);if(!item)continue;
  const key=String(item.id);const current=totals.get(key)||{id:key,name:String(item.name),unit:String(item.unit||''),quantity:0};
  current.quantity+=number(row.quantity);totals.set(key,current);
 }return Array.from(totals.values());
}

/** Only bounded question text is processed by the model. Remove common personal
 * identifiers and credentials; never add records, farm IDs, tokens or profiles. */
export function redactQuestion(text:string){
 return text.replace(/https?:\/\/\S+/gi,'[link]')
  .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,'[email]')
  .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,'[identifier]')
  .replace(/(?:\+?\d[\d -]{7,18}\d)/g,'[number]')
  .replace(/\b(?:Bearer\s+|sk-)[a-zA-Z0-9._-]{16,}\b/gi,'[credential]');
}
