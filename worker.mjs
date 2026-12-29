// Polar Activity Analytics: V4-aktiivisuustietojen manuaalinen lataus.
const API = 'https://www.polaraccesslink.com/v4/data';
const AUTH = 'https://auth.polar.com/oauth/authorize';
const TOKEN = 'https://auth.polar.com/oauth/token';
const COOKIE = '__Host-polar_test';
const ENC = new TextEncoder();
const DAY = 86400000;
const fmt = ms => new Date(ms).toISOString().slice(0, 10);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dateMs = s => Date.parse(s + 'T00:00:00Z');
const hex = arr => Array.from(new Uint8Array(arr), b => b.toString(16).padStart(2,'0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
async function sign(secret, text) {
  const key = await crypto.subtle.importKey('raw', ENC.encode(secret), {name:'HMAC', hash:'SHA-256'}, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, ENC.encode(text)));
}
async function equal(a,b) {
  if(typeof a !== 'string' || typeof b !== 'string' || a.length > 512 || b.length > 512) return false;
  const x = new Uint8Array(await crypto.subtle.digest('SHA-256', ENC.encode(a)));
  const y = new Uint8Array(await crypto.subtle.digest('SHA-256', ENC.encode(b)));
  let diff=0; for(let i=0;i<x.length;i++) diff |= x[i]^y[i]; return diff===0;
}
function headers(nonce) {
  return {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store, private, max-age=0','Pragma':'no-cache','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','X-Robots-Tag':'noindex, nofollow','Content-Security-Policy':"default-src 'none'; style-src 'nonce-"+nonce+"'; script-src 'nonce-"+nonce+"'; form-action 'self' https://auth.polar.com; base-uri 'none'; frame-ancestors 'none'"};
}
function html(title,body,{status=200,clear=false,clean=false,form=false,script='',nonce=random()}={}) {
  const h=new Headers(headers(nonce));
  // Allow the same-origin form POST to carry its Origin header. Cross-origin referrers remain blocked.
  if(form) h.set('Referrer-Policy','same-origin');
  if(clear) h.set('Set-Cookie',COOKIE+'=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0');
  return new Response(`<!doctype html><html lang="fi"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style nonce="${nonce}">*{box-sizing:border-box}body{font:16px/1.55 system-ui,sans-serif;background:#f0f5f5;color:#142a35;margin:0}main{max-width:640px;margin:auto;padding:24px 16px}h1{font-size:26px;line-height:1.2}section,form{background:white;border:1px solid #d5e0e0;border-radius:16px;padding:18px;margin:16px 0}label{display:block;font-weight:650;margin-top:12px}input,select,button{width:100%;font:inherit;padding:12px;margin:5px 0 12px;border-radius:8px;border:1px solid #819899}button{background:#087e68;color:white;font-weight:700;border:0}small{color:#405c65}dt{font-weight:bold}dd{margin:0 0 12px}a{color:#006d59}</style><main><small>Polar Activity Analytics · V4-aktiivisuus ja harjoitukset · 1.4.0</small><h1>${esc(title)}</h1>${body}</main>${clean?`<script nonce="${nonce}">history.replaceState(null,'','/');${script}</script>`:''}</html>`,{status,headers:h});
}
const fail=(msg,status=400,clear=false)=>html('Haku ei valmistunut','<section>'+esc(msg)+'</section><p><a href="/">Palaa aloitukseen</a></p>',{status,clear,clean:clear});
function recentBounds(length,now=Date.now()) {
  if(![7,14,30].includes(length))return null;
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Helsinki',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
  const end=dateMs(today), start=end-length*DAY;
  return {from:fmt(start),to:fmt(end),dates:Array.from({length},(_,i)=>fmt(start+i*DAY))};
}
function bounds(year,now=Date.now()) {
  const from=Date.UTC(year,0,1), next=Date.UTC(year+1,0,1);
  // Only fully elapsed UTC days; today's incomplete data not included.
  const to=Math.min(next, Math.floor(now/DAY)*DAY);
  if(to<=from) return [];
  let out=[]; for(let d=from;d<to;d+=90*DAY) out.push([fmt(d),fmt(Math.min(to,d+90*DAY))]); return out;
}
async function get(path,token,from,to,features) {
  const u=new URL(API+path);
  // Training V4 expects local ISO date-time, without a timezone suffix.
  // Daily activity still expects plain dates. End remains exclusive.
  const training=path==='/training-sessions/list';
  if(from!==undefined)u.searchParams.set('from',training?from+'T00:00:00':from);
  if(to!==undefined)u.searchParams.set('to',training?to+'T00:00:00':to);
  // OpenAPI array query: repeated feature keys. Preserve existing single-feature requests.
  for(const feature of (Array.isArray(features)?features:features?[features]:[]))u.searchParams.append('features',feature);
  try {
    const r=await fetch(u,{headers:{Accept:'application/json',Authorization:'Bearer '+token},redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(12000)});
    if(!r.ok) return {error:'HTTP '+r.status};
    try{return {status:r.status,data:await r.json()}}catch{return {error:'Virheellinen JSON (HTTP '+r.status+')'}}
  } catch{return {error:'Yhteys tai aikakatkaisu'}}
}
// The API example uses activities.activityDays. Accept other explicit list/map forms
// without interpreting error objects, unrelated lists, or ambiguous values as dates.
const keyName=k=>k.replace(/[_-]/g,'').toLowerCase();
const pick=(obj,...names)=>obj&&typeof obj==='object'&&!Array.isArray(obj)?Object.entries(obj).find(([k])=>names.includes(keyName(k)))?.[1]:undefined;
function dayDate(v){
  if(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(dateMs(v))&&fmt(dateMs(v))===v)return v;
  if(v&&typeof v==='object'&&!Array.isArray(v)){
    const y=pick(v,'year'),m=pick(v,'month'),d=pick(v,'day');
    if([y,m,d].every(x=>Number.isInteger(x))&&y>=1900&&y<=2100&&m>=1&&m<=12&&d>=1&&d<=31)return dayDate(String(y)+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0'));
  }
  return null;
}
function rowDate(row){return dayDate(row)||dayDate(pick(row,'date','activitydate','day','localdate'));}
const wrappers=new Set(['activities','activitydays','days','dates','activitydates','availabledates','dailyactivity','dailyactivities','data','result','response','items','activityday','activity','list','activitylist','payload','activitydata','dailyactivitydata','availabledays','results','body','content','records','entries','responsebody']);
function activityRows(data,from,to){
  const found=[]; let nodes=0;
  function walk(v,depth,allowEmpty){
    if(depth>5||++nodes>80)return;
    if(Array.isArray(v)){
      if(v.length===0){if(allowEmpty)found.push([]);return;}
      if(v.length>1000)return;
      const rows=v.map(r=>({date:rowDate(r),row:r}));
      if(rows.every(r=>r.date&&r.date>=from&&r.date<=to)){const inRange=rows.filter(r=>r.date<to);if(inRange.length)found.push(inRange);}
      return;
    }
    if(!v||typeof v!=='object')return;
    if(pick(v,'error','errors','errorcode')!==undefined)return;
    const date=rowDate(v);
    if(date&&date>=from&&date<to){found.push([{date,row:v}]);return;}
    const entries=Object.entries(v);
    if(entries.length&&entries.length<=1000&&entries.every(([k,r])=>dayDate(k)&&k>=from&&k<=to&&r&&typeof r==='object')){
      const inRange=entries.filter(([date])=>date<to).map(([date,row])=>({date,row}));if(inRange.length)found.push(inRange);return;
    }
    for(const [k,val] of entries)if(wrappers.has(keyName(k)))walk(val,depth+1,['activities','activitydays','days','dates','activitydates','availabledates','dailyactivities','activitylist','availabledays'].includes(keyName(k)));
  }
  walk(data,0,true);
  // A nonempty match is preferred; conflicting lists are not merged blindly.
  const positive=found.filter(r=>r.length);
  if(positive.length>1){
    const signature=r=>[...new Set(r.map(x=>x.date))].sort().join(',');
    if(positive.some(r=>signature(r)!==signature(positive[0])))return null;
  }
  return positive[0]??found[0]??null;
}
// Strict structural diagnostics only: never emit values, identifiers or unknown property names.
const fieldWhitelist=new Set([...wrappers,'date','activitydate','day','localdate','year','month','activitiesperdevice','activitysamples','stepsamples','metsamples','activityinfos','sportinfos','inactivityinfos','device','devices','steps','mets','interval','starttime','activityclass','time','factor','samples','mindailymetgoal','target','physicalinformation','error','errors','errorcode','status','message','success','code','metadata','pagination','count','total','contents','content','value','values','records','entries','body','activitydata','dailyactivitydata','results','responsebody','availabledays']);
function schema(v,depth=0){
  if(v===null)return 'null';
  if(Array.isArray(v))return 'taulukko('+v.length+')'+(v.length&&depth<6?'['+schema(v[0],depth+1)+']':'');
  if(typeof v==='object'){
    const entries=Object.entries(v);
    if(depth>=6)return 'objekti('+entries.length+')';
    const known=entries.filter(([k])=>fieldWhitelist.has(keyName(k))).slice(0,12);
    const hidden=entries.length-known.length;
    return '{'+known.map(([k,x])=>keyName(k)+':'+schema(x,depth+1)).join(', ')+(hidden?(known.length?', ':'')+hidden+' muuta kenttää':'')+'}';
  }
  return typeof v;
}
function sampleFlags(day) {
  const devices=pick(day,'activitiesperdevice','devices');
  const samples=Array.isArray(devices)?devices.flatMap(d=>{const a=pick(d,'activitysamples','samples');return Array.isArray(a)?a:[]}):[];
  const direct=pick(day,'activitysamples','samples');
  if(Array.isArray(direct))samples.push(...direct);
  const valid = v => typeof v==='number' && Number.isFinite(v) && v>=0;
  const interval = v => (typeof v==='string'||typeof v==='number') && String(v).trim()!=='' && Number.isFinite(Number(v)) && Number(v)>0;
  const series=(s,name,values)=>{const a=pick(s,name);const v=pick(a,values);return interval(pick(a,'interval'))&&Array.isArray(v)&&v.some(valid);};
  return {steps:samples.some(s=>series(s,'stepsamples','steps')),activity:samples.some(s=>{const arr=pick(s,'activityinfos');return Array.isArray(arr)&&arr.some(x=>typeof pick(x,'activityclass')==='string'&&typeof pick(x,'time')==='string')}),met:samples.some(s=>series(s,'metsamples','mets'))};
}
async function diagnose(year,token,now=Date.now()) {
  const windows=bounds(year,now), dates=new Set(), errors=[], structures=new Set();
  let ok=0;
  for(let i=0;i<windows.length;i+=3){
    const results=await Promise.all(windows.slice(i,i+3).map(async ([from,to])=>({from,to,r:await get('/activity/list',token,from,to)})));
    for(const {from,to,r} of results){
      const arr=activityRows(r.data,from,to);
      if(!arr){errors.push(r.error||'Tuntematon vastausrakenne (HTTP '+r.status+')');if(!r.error&&structures.size<3)structures.add(schema(r.data));continue}
      ok++;
      for(const d of arr)dates.add(d.date);
    }
    if(errors.some(x=>['HTTP 401','HTTP 403','HTTP 429'].includes(x))) break;
  }
  const sorted=[...dates].sort();
  const january=year===2026?sorted.find(d=>d==='2026-01-03')||sorted.find(d=>d.startsWith('2026-01-')):null;
  // Even if listing is unrecognized, attempt one specific historical day.
  const fallback=year===2026?'2026-01-03':year===2025?'2025-12-01':year+'-06-01';
  const fallbackAllowed=windows.some(([a,b])=>fallback>=a&&fallback<b);
  const blocked=errors.some(x=>['HTTP 401','HTTP 403','HTTP 429'].includes(x));
  const selected=blocked?[]:[...new Set([january||sorted[0]||(!ok&&fallbackAllowed?fallback:null),sorted.at(-1)].filter(Boolean))];
  const examples=await Promise.all(selected.map(async date=>{
    const to=fmt(dateMs(date)+DAY);
    const r=await get('/activity/list',token,date,to,'samples');
    const arr=activityRows(r.data,date,to);
    const d=arr?.find(x=>x.date===date);
    if(d){
      const flags=sampleFlags(d.row);
      return {date,...flags,...(!Object.values(flags).some(Boolean)?{structure:schema(d.row)}:{})};
    }
    return {date,error:r.error||(arr?'Päivän tiedot puuttuvat':'Tuntematon vastausrakenne (HTTP '+r.status+')'),...(!r.error&&!arr?{structure:schema(r.data)}:{})};
  }));
  return {year,windows:windows.length,expected:windows.reduce((n,[a,b])=>n+(dateMs(b)-dateMs(a))/DAY,0),days:dates.size,ok,errors,examples,structures:[...structures]};
}
async function diagnoseYears(years,token,now=Date.now()){
  const out=[];
  for(const year of years){
    const r=await diagnose(year,token,now);out.push(r);
    if(r.errors.some(x=>['HTTP 401','HTTP 403','HTTP 429'].includes(x)))break;
  }
  return out;
}
function result(rows,requested) {
  const row=(name,val)=>'<dt>'+esc(name)+'</dt><dd>'+esc(val)+'</dd>';
  let s='<p>Alla Polarin palauttama aktiivisuustietojen saatavuus. Ei askel- tai kaloriarvoja.</p>';
  for(const r of rows){
    s+='<section><h2>'+esc(r.year)+'</h2><dl>'+row('Hakujaksot',r.ok+'/'+r.windows+' onnistui'+(r.errors.length?' · '+[...new Set(r.errors)].join(', '):''))+row('Päivälistassa olevat päivät',r.ok?r.days+' / '+r.expected+(r.ok<r.windows?' (osittainen tulos)':''):'Ei tiedossa')+'</dl>';
    for(const shape of r.structures)s+='<p><small>Vastausrakenne: '+esc(shape)+'</small></p>';
    if(!r.examples.length)s+='<p>Ei testattavia näytepäiviä.</p>';
    for(const v of r.examples){
      s+='<h3>'+esc(v.date)+'</h3>';
      if(v.error)s+='<p>'+esc(v.error)+'</p>';
      else s+='<dl>'+row('Askelsarja',v.steps?'Saatavilla':'Ei tunnistettu')+row('Aktiivisuusluokat',v.activity?'Saatavilla':'Ei tunnistettu')+row('MET-sarja',v.met?'Saatavilla':'Ei tunnistettu')+'</dl>';
      if(v.structure)s+='<p><small>Näytteen rakenne: '+esc(v.structure)+'</small></p>';
    }
    s+='</section>';
  }
  if(rows.length<requested.length)s+='<p>Osa vuosista jäi tarkistamatta rajapinnan virheen vuoksi.</p>';
  s+='<p><small>Päivälistassa näkyvä päivä ei takaa mittausten kattavuutta. Enintään kaksi päiväkohtaista näytettä vuodessa. Päivittäisiä kaloriyhteenvetoja ei ole dokumentoitu V4-aktiivisuusrajapinnassa. Puuttuva tai epäonnistunut haku ei ole nolla. Kuluva päivä ei ole mukana.</small></p><p>Nykyisen sovelluksen tiedot eivät muuttuneet. Sulje välilehti tarkistuksen jälkeen.</p><p><a href="/">Uusi tarkistus</a></p>';
  return html('V4-yhteyden tulos',s,{clear:true,clean:true});
}
function monthBounds(month,now=Date.now()){
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month<'2022-01')return null;
  const [y,m]=month.split('-').map(Number);
  const a=Date.UTC(y,m-1,1),b=Math.min(Date.UTC(y,m,1),Math.floor(now/DAY)*DAY);
  if(!Number.isFinite(a)||a>=b)return null;
  return {from:fmt(a),to:fmt(b),dates:Array.from({length:(b-a)/DAY},(_,i)=>fmt(a+i*DAY))};
}
const clock=v=>typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?$/.test(v)?v:null;
const numeric=(v,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=max?v:null;
function cleanSeries(s,kind){
  const values=pick(s,kind==='steps'?'steps':'mets'), startTime=clock(pick(s,'starttime')),rawInterval=pick(s,'interval');
  const interval=typeof rawInterval==='number'||typeof rawInterval==='string'&&/^\d{1,9}$/.test(rawInterval)?Number(rawInterval):NaN;
  if(!startTime||!Number.isSafeInteger(interval)||interval<=0||interval>DAY||!Array.isArray(values)||!values.length||values.length>86400)return null;
  const clean=values.map(v=>numeric(v,kind==='steps'?250000:1000));
  if(!clean.some(v=>v!==null))return null;
  return {startTime,interval,values:clean};
}
function cleanActivity(row,date){
  const devices=pick(row,'activitiesperdevice','devices');
  const groups=Array.isArray(devices)?devices.slice(0,30).map(d=>pick(d,'activitysamples','samples')):[];
  const direct=pick(row,'activitysamples','samples');if(Array.isArray(direct))groups.push(direct);
  const result=[];
  for(const group of groups){
    if(!Array.isArray(group))continue;
    const series=[];
    for(const s of group.slice(0,200)){
      const steps=cleanSeries(pick(s,'stepsamples'),'steps'),met=cleanSeries(pick(s,'metsamples'),'met');
      const klass=pick(s,'activityinfos');
      const classes=Array.isArray(klass)?klass.slice(0,20000).map(x=>{
        const time=clock(pick(x,'time')),activityClass=pick(x,'activityclass');
        return time&&typeof activityClass==='string'&&/^(?:ACTIVITY_CLASS_)?(?:SLEEP|SEDENTARY|LIGHT|CONTINUOUS_MODERATE|INTERMITTENT_MODERATE|CONTINUOUS_VIGOROUS|INTERMITTENT_VIGOROUS|MODERATE|VIGOROUS|HIGH|LOW|MEDIUM|REST|UNKNOWN|NOT_WORN|NON_WEAR|UNSPECIFIED|SITTING|STANDING|WALKING|RUNNING|OTHER|NO_DATA|INACTIVE|ACTIVE|VERY_LIGHT|VERY_HIGH)$/.test(activityClass)?{time,activityClass}:null;
      }).filter(Boolean):[];
      if(steps||met||classes.length)series.push({...(steps?{steps}:{}),...(met?{met}:{}),...(classes.length?{classes}:{})});
    }
    if(series.length)result.push(series);
  }
  const raw=pick(pick(row,'target'),'mindailymetgoal');
  const target=numeric(typeof raw==='string'&&/^\d+(?:\.\d+)?$/.test(raw)?Number(raw):raw,100000);
  return result.length||target>0?{date,devices:result,...(target>0?{target:{minDailyMetGoal:target}}:{})}:null;
}
async function exportMonth(month,token,now=Date.now()){
  const range=monthBounds(month,now); if(!range)return null;
  const result=await fetchRange(range,token);
  return {format:'polar-activity-v4-samples-1',month,...result};
}
async function fetchRange(range,token,onProgress=()=>{},isCancelled=()=>false){
  const days=[],failed=[],empty=[];
  for(let i=0;i<range.dates.length;i+=4){
    if(isCancelled()){for(const date of range.dates.slice(i))failed.push({date,error:'Ei haettu'});break;}
    const chunk=range.dates.slice(i,i+4);
    const results=await Promise.all(chunk.map(async date=>{
      const to=fmt(dateMs(date)+DAY);
      const r=await get('/activity/list',token,date,to,['samples','activity-target']);
      if(r.error)return {date,error:r.error};
      const items=activityRows(r.data,date,to);
      if(!items)return {date,error:'Tuntematon vastausrakenne (HTTP '+r.status+')'};
      const rows=items.filter(x=>x.date===date);
      if(rows.length>1)return {date,error:'Useita ristiriitaisia päivätietueita'};
      return {date,row:rows.length?cleanActivity(rows[0].row,date):null};
    }));
    for(const r of results){if(r.error)failed.push({date:r.date,error:r.error});else if(r.row)days.push(r.row);else empty.push(r.date)}
    onProgress({processed:i+chunk.length,ok:days.length,empty:empty.length,failed:failed.length});
    if(failed.some(x=>['HTTP 401','HTTP 403','HTTP 429'].includes(x.error))){
      for(const date of range.dates.slice(i+chunk.length))failed.push({date,error:'Ei haettu'});break;
    }
  }
  return {expectedDays:range.dates.length,days,emptyDays:empty,failedDays:failed};
}
// Existing Flow imports hash exactly this identifier. No raw session ID, GPS,
// device, profile, notes or time series are exported.
const sessionId=o=>typeof o?.identifier?.id==='string'&&o.identifier.id.trim()&&o.identifier.id.length<=512?o.identifier.id:null;
const sessionDate=o=>typeof o?.startTime==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(o.startTime)?dayDate(o.startTime.slice(0,10)):null;
const sportId=o=>{const v=o?.sport?.id;return (typeof v==='string'||Number.isSafeInteger(v))&&/^\d{1,20}$/.test(String(v))?String(v):null};
function cleanHrZones(o){
  const z=Array.isArray(o?.zones)?o.zones.find(x=>x?.type==='ZONE_TYPE_HEART_RATE')?.zones:null;
  if(!Array.isArray(z)||z.length!==5||z.some(v=>!v||typeof v!=="object"))return null;
  const rows=[...z].sort((a,b)=>a.lowerLimit-b.lowerLimit).map((v,i)=>({index:i+1,low:numeric(v?.lowerLimit,250),high:numeric(v?.higherLimit,250),seconds:numeric(v?.inZone,356400000)===null?null:v.inZone/1000}));
  if(rows.some((v,i)=>v.low===null||v.low<20||v.high===null||v.high<v.low||v.seconds===null||(i>0&&rows[i-1].high>v.low)))return null;
  if(rows.reduce((n,r)=>n+r.seconds,0)>356400)return null;
  return rows;
}
async function cleanTraining(o,range){
  const raw=sessionId(o),date=sessionDate(o);
  if(!raw||!date||!range.dates.includes(date))return null;
  const id='polar-'+hex(await crypto.subtle.digest('SHA-256',ENC.encode('polar-flow-session:'+raw)));
  const ex=Array.isArray(o.exercises)?o.exercises:[],one=ex.length===1?ex[0]:null;
  if(ex.length>100)return null;
  const sid=sportId(o);
  const sports=ex.length?ex.map(x=>sportId(x)||(one?sid:null)):sid?[sid]:[];
  const sportIds=[...new Set(sports)];if(sportIds.every(x=>x===null)&&sid)sportIds.splice(0,sportIds.length,sid);
  const out={id,date,sportIds};
  for(const [key,field,max,scale] of [['durationMin','durationMillis',356400000,60000],['distanceKm','distanceMeters',10000000,1000],['avgHr','hrAvg',250,1],['maxHr','hrMax',250,1]]){
    const v=numeric(o[field],max)??numeric(one?.[field],max);
    if(v!==null&&(!key.endsWith('Hr')||v>=20))out[key]=v/scale;
  }
  const zones=cleanHrZones(o)??cleanHrZones(one);
  if(zones&&(out.durationMin===undefined||zones.reduce((n,z)=>n+z.seconds,0)<=out.durationMin*60+5))out.hrZones=zones;
  return out;
}
async function fetchTraining(range,token,onProgress=()=>{},isCancelled=()=>false){
  const result={sessions:[],summaryStatus:'failed',failedDays:[],skippedDays:[],invalid:0};
  if(isCancelled()){result.summaryError='Ei haettu';return result;}
  const list=await get('/training-sessions/list',token,range.from,range.to);
  if(list.error||!Array.isArray(list.data?.trainingSessions)||list.data.trainingSessions.length>1000){
    result.summaryError=list.error||'Tuntematon harjoitusvastaus';return result;
  }
  const rows=new Map(),conflicts=new Set();
  for(const raw of list.data.trainingSessions){
    const r=await cleanTraining(raw,range);if(!r){result.invalid++;continue;}
    if(conflicts.has(r.id))continue;
    if(rows.has(r.id)&&JSON.stringify(rows.get(r.id))!==JSON.stringify(r)){rows.delete(r.id);conflicts.add(r.id);result.invalid++;continue;}
    rows.set(r.id,r);
  }
  result.summaryStatus=result.invalid?'partial':'ok';
  // OAuth + at most 30 activity requests + list + details + sports <= 50.
  // Summary is complete even if the free Worker limit prevents all details.
  const dates=[...new Set([...rows.values()].filter(r=>!r.hrZones).map(r=>r.date))].sort().reverse();
  const budget=Math.max(0,47-range.dates.length);
  const selected=dates.slice(0,budget);result.skippedDays=dates.slice(budget);
  for(let i=0;i<selected.length;i+=3){
    if(isCancelled()){result.failedDays.push(...selected.slice(i).map(date=>({date,error:'Ei haettu'})));break;}
    const batch=selected.slice(i,i+3);
    const responses=await Promise.all(batch.map(async date=>{
      const r=await get('/training-sessions/list',token,date,fmt(dateMs(date)+DAY),['zones']);
      if(r.error||!Array.isArray(r.data?.trainingSessions)||r.data.trainingSessions.length>1000)return {date,error:r.error||'Tuntematon harjoitusvastaus'};
      return {date,list:r.data.trainingSessions};
    }));
    for(const response of responses){
      if(response.error){result.failedDays.push({date:response.date,error:response.error});continue;}
      const detail=new Map(),ambiguous=new Set();
      for(const raw of response.list){
        const r=await cleanTraining(raw,range);
        if(!r||r.date!==response.date){result.invalid++;continue;}
        if(detail.has(r.id)&&JSON.stringify(detail.get(r.id))!==JSON.stringify(r)){ambiguous.add(r.id);result.invalid++;}
        else detail.set(r.id,r);
      }
      for(const r of detail.values())if(!ambiguous.has(r.id)&&!conflicts.has(r.id)){
        const old=rows.get(r.id);
        if(old&&old.date===r.date)rows.set(r.id,{...old,...r,...(!r.sportIds.some(Boolean)?{sportIds:old.sportIds}:{})});
        else if(!old)rows.set(r.id,r); // session synchronized during the same user-initiated fetch
        else result.invalid++;
      }
      if([...rows.values()].some(r=>r.date===response.date&&!r.hrZones&&!detail.has(r.id)))result.failedDays.push({date:response.date,error:'Harjoitus puuttui tarkennetusta vastauksesta'});
    }
    onProgress({phase:'training',processed:i+batch.length,total:selected.length,workouts:rows.size});
    if(responses.some(r=>['HTTP 401','HTTP 403','HTTP 429'].includes(r.error))){
      result.failedDays.push(...selected.slice(i+batch.length).map(date=>({date,error:'Ei haettu'})));break;
    }
  }
  if(result.invalid)result.summaryStatus='partial';
  result.sessions=[...rows.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
  return result;
}
// Only export the public catalogue ID and display name, never personal profile settings.
const safeSportName=v=>typeof v==='string'&&v.trim()&&v.length<=160&&!/[\u0000-\u001f\u007f<>]/.test(v)?v.trim():null;
// Accept only explicit catalogue wrappers, arrays and numeric keyed dictionaries.
const sportCatalogueWrappers=new Set(['sports','sport','sportlist','sportslist','catalog','catalogue','sportcatalog','sportscatalog','data','result','items','results','content','entries','response','payload','list']);
function sportCatalogueRows(data){
  const found=[];let nodes=0;
  const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  const validId=x=>{if(object(x))x=x.id;return (typeof x==='string'||Number.isSafeInteger(x))&&/^\d{1,20}$/.test(String(x))?String(x):null};
  function row(item,key=null){
    if(typeof item==='string'&&key)return {id:key,name:item};
    if(!object(item))return null;
    const id=validId(item.id??item.sportId??item.sport_id??item.identifier)??key;
    if(!id||key&&key!==id)return null;
    return {id,name:item.name??item.sportName??item.displayName,localizedNames:item.localizedNames??item.localized_names??item.names};
  }
  function walk(v,depth){
    if(depth>5||++nodes>80)return;
    if(Array.isArray(v)){
      if(v.length>0&&v.length<=2000){const rows=v.map(x=>row(x));if(rows.every(Boolean))found.push(rows);}
      return;
    }
    if(!object(v))return;
    if(Object.keys(v).some(k=>['error','errors','errormessage'].includes(keyName(k))))return;
    const entries=Object.entries(v);
    if(entries.length&&entries.length<=2000&&entries.every(([k])=>validId(k))){
      const rows=entries.map(([k,x])=>row(x,k));if(rows.every(Boolean))found.push(rows);return;
    }
    for(const [k,x] of entries)if(sportCatalogueWrappers.has(keyName(k)))walk(x,depth+1);
  }
  walk(data,0);
  if(!found.length)return null;
  const sig=rows=>JSON.stringify(rows.map(x=>[x.id,x.name,x.localizedNames]).sort((a,b)=>a[0].localeCompare(b[0])));
  return found.every(x=>sig(x)===sig(found[0]))?found[0]:null;
}
function sportCatalogueShape(data){
  if(Array.isArray(data))return 'lista, '+data.length+' alkiota';
  if(data&&typeof data==='object'){
    const keys=Object.keys(data),known=keys.filter(k=>sportCatalogueWrappers.has(keyName(k))).map(k=>keyName(k)+': '+(Array.isArray(data[k])?'lista '+data[k].length:data[k]&&typeof data[k]==='object'?'objekti':'muu'));
    return 'objekti, '+keys.length+' kenttää'+(known.length?' ('+known.join(', ').slice(0,100)+')':'');
  }
  return 'muu vastaustyyppi';
}
async function fetchSportCatalog(token,isCancelled=()=>false){
  const failed=error=>({status:'failed',entries:[],error});
  if(isCancelled())return failed('Ei haettu');
  const r=await get('/sports/list',token);
  if(r.error)return failed(r.error);
  const rows=sportCatalogueRows(r.data);
  if(!rows)return failed('Tuntematon lajiluettelo (HTTP '+r.status+'): '+sportCatalogueShape(r.data));
  const entries=new Map(),conflicts=new Set();
  for(const item of rows){
    const id=item.id;
    const loc=item.localizedNames&&typeof item.localizedNames==='object'?Object.entries(item.localizedNames):[];
    const nameFor=lang=>loc.filter(([k])=>k.toLowerCase().replace(/_/g,'-').split('-')[0]===lang).map(([,v])=>safeSportName(typeof v==='string'?v:v?.longName??v?.name)).find(Boolean);
    const name=nameFor('fi')||nameFor('en')||safeSportName(item.name);
    if(!name||conflicts.has(id))continue;
    if(entries.has(id)&&entries.get(id)!==name){entries.delete(id);conflicts.add(id);continue}
    entries.set(id,name);
  }
  return {status:entries.size?'ok':'failed',entries:[...entries].map(([id,name])=>({id,name})),...(!entries.size?{error:'Ei tunnistettuja lajeja ('+rows.length+' tietuetta)'}:{})};
}
function base64(bytes){let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s)}
async function exportRecent(length,token,now=Date.now(),onProgress=()=>{},isCancelled=()=>false){
  const range=recentBounds(length,now);if(!range)return null;
  const activity=await fetchRange(range,token,onProgress,isCancelled);
  onProgress({phase:'training',processed:0,total:null,workouts:0});
  const workoutData=await fetchTraining(range,token,onProgress,isCancelled);
  onProgress({phase:'sports'});
  workoutData.sportCatalog=await fetchSportCatalog(token,isCancelled);
  return {format:'polar-activity-v4-range-2',from:range.from,to:range.dates.at(-1),fetchedAt:new Date(now).toISOString(),...activity,workoutData};
}
function recentResult(data,nonce){
  const counts={steps:0,met:0,classes:0};let goals=0;
  for(const day of data.days){
    const series=day.devices.flat();for(const k of Object.keys(counts))if(series.some(s=>s[k]&&(k!=='classes'||s[k].length)))counts[k]++;
    if(day.target?.minDailyMetGoal>0)goals++;
  }
  let s='<section><h2>Aktiivisuus: '+(!data.days.length?'Mittauksia ei saatu':data.failedDays.length?'Haku osittain valmis':'Haku valmis')+'</h2><dl><dt>Tietoja sisältävät päivät</dt><dd>'+data.days.length+' / '+data.expectedDays+'</dd><dt>Askelsarjat</dt><dd>'+counts.steps+' päivää</dd><dt>MET-sarjat</dt><dd>'+counts.met+' päivää</dd><dt>Aktiivisuusluokat</dt><dd>'+counts.classes+' päivää</dd><dt>Polarin päivätavoite (lähtöarvo)</dt><dd>'+goals+' päivää</dd><dt>Ilman tunnistettuja mittauksia</dt><dd>'+data.emptyDays.length+'</dd><dt>Epäonnistuneet / keskeytyneet haut</dt><dd>'+data.failedDays.length+'</dd></dl>';
  if(data.failedDays.length)s+='<details open><summary>Virheet ja hakematta jääneet päivät</summary><ul>'+data.failedDays.map(d=>'<li>'+esc(d.date)+' · '+esc(d.error)+'</li>').join('')+'</ul></details>';
  if(data.emptyDays.length)s+='<details><summary>Päivät ilman tunnistettuja mittauksia</summary>'+data.emptyDays.map(esc).join(', ')+'</details>';
  s+='</section>';
  const w=data.workoutData;
  s+='<section><h2>Harjoitukset</h2><dl><dt>Harjoitusten perustiedot</dt><dd>'+esc(w.summaryStatus==='ok'?'Haku valmis':w.summaryStatus==='partial'?'Osittain valmis':'Haku epäonnistui')+'</dd><dt>Harjoituksia</dt><dd>'+w.sessions.length+'</dd><dt>Sykealueajat saatavilla</dt><dd>'+w.sessions.filter(r=>r.hrZones).length+'</dd><dt>Virheelliset tai ristiriitaiset harjoitukset</dt><dd>'+w.invalid+'</dd></dl>';
  if(w.sportCatalog)s+='<p>Polarin lajiluettelo: '+(w.sportCatalog.status==='ok'?w.sportCatalog.entries.length+' lajia':esc(w.sportCatalog.error||'Haku epäonnistui'))+'</p>';
  if(w.summaryError)s+='<p>'+esc(w.summaryError)+'</p>';
  if(w.failedDays.length)s+='<details open><summary>Harjoitusten tarkennusten virheet</summary><ul>'+w.failedDays.map(d=>'<li>'+esc(d.date)+' · '+esc(d.error)+'</li>').join('')+'</ul></details>';
  if(w.skippedDays.length)s+='<p>Sykealueiden tarkennus jäi pyyntörajan vuoksi hakematta '+w.skippedDays.length+' päivältä. Perustiedot ovat mukana: '+w.skippedDays.map(esc).join(', ')+'</p>';
  s+='</section>';
  if(data.days.length||w.sessions.length||w.sportCatalog?.entries.length){
    const b64=base64(ENC.encode(JSON.stringify(data)));
    s+='<section><label for="transferPassword">Erillinen siirtosalasana (20–128 ASCII-merkkiä)</label><input id="transferPassword" type="password" maxlength="128" autocomplete="off" spellcheck="false"><label for="transferConfirm">Vahvista siirtosalasana</label><input id="transferConfirm" type="password" maxlength="128" autocomplete="off" spellcheck="false"><button id="download" type="button">Salaa ja lataa V4-tiedosto</button><p id="transferStatus" role="status"></p><small>Tuo .polarv4-tiedosto pääsovelluksen versiolla 2.13.0 tai uudemmalla. Älä käytä tietokannan salasanaa. Säilytä siirtosalasana turvallisesti.</small></section>';
    s+='<script nonce="'+nonce+'">('+encryptDownload.toString()+')("'+b64+'","Polar_V4_'+data.from+'_'+data.to+'.polarv4");</script>';
  }
  return s+'<p><a href="/">Aloita uusi manuaalinen haku</a></p>';
}
// Browser-only encryption; transfer password never sent back to Worker.
function encryptDownload(base64Payload,filename){
  const button=document.getElementById("download"),status=document.getElementById("transferStatus");
  button.addEventListener("click",async()=>{
    const a=document.getElementById("transferPassword"),b=document.getElementById("transferConfirm");
    const password=a.value,confirm=b.value;a.value="";b.value="";
    if(password!==confirm||!(/^[\x20-\x7e]{20,128}$/).test(password)||password.trim().length<20){status.textContent="Anna sama vähintään 20 merkin ASCII-salasana kahdesti.";return;}
    button.disabled=true;status.textContent="Salataan tiedostoa…";
    let p,plain;
    try{
      const enc=new TextEncoder(),format="polar-encrypted-transfer",iterations=600000;
      const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));p=enc.encode(password);
      const material=await crypto.subtle.importKey("raw",p,"PBKDF2",false,["deriveKey"]);
      const key=await crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,["encrypt"]);
      plain=Uint8Array.from(atob(base64Payload),c=>c.charCodeAt(0));
      const cipher=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:enc.encode(format+":1:v4:"+iterations),tagLength:128},key,plain));
      const b64=bytes=>{let str="";for(let i=0;i<bytes.length;i+=0x4000)str+=String.fromCharCode(...bytes.subarray(i,i+0x4000));return btoa(str);};
      const envelope={format,version:1,kind:"v4",iterations,salt:b64(salt),iv:b64(iv),ciphertext:b64(cipher)};
      const url=URL.createObjectURL(new Blob([JSON.stringify(envelope)],{type:"application/json"})),link=document.createElement("a");
      link.href=url;link.download=filename;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
      status.textContent="Salattu tiedosto ladattu. Sulje sivu tuonnin jälkeen.";
    }catch(_){status.textContent="Salaus epäonnistui. Salaamatonta tiedostoa ei ladattu.";}
    finally{if(p)p.fill(0);if(plain)plain.fill(0);button.disabled=false;}
  });
}
async function streamRecent(length,token,now=Date.now()){
  const range=recentBounds(length,now),nonce=random();
  if(!range)return fail('Valittu ajanjakso ei kelpaa.',400,true);
  const title='Polar V4 – tiedonhaku';
  const content='<section><h2>'+esc(range.from)+' – '+esc(range.dates.at(-1))+'</h2><label for="progress">Haun eteneminen</label><progress id="progress" max="'+length+'" value="0"></progress><p id="status" role="status" aria-live="polite">0 / '+length+' päivää käsitelty</p><p><small>Pidä sivu auki, kunnes haku valmistuu.</small></p></section><script nonce="'+nonce+'">history.replaceState(null,"","/");</script>';
  const shell=html(title,content,{clear:true,nonce});
  const header=await shell.text();
  let cancelled=false;
  const body=new ReadableStream({
    start(controller){
      const send=t=>{if(!cancelled)controller.enqueue(ENC.encode(t))};
      send(header.replace(/<\/main><\/html>$/,''));
      void (async()=>{
        try{
          const data=await exportRecent(length,token,now,p=>{
            const msg=p.phase==='sports'?'Haetaan Polarin lajiluettelo…':p.phase==='training'?(p.total===null?'Haetaan harjoitusten perustiedot…':'Harjoitusten sykealueet: '+p.processed+' / '+p.total+' päivää · '+p.workouts+' harjoitusta'):p.processed+' / '+length+' päivää käsitelty · '+p.ok+' tietoja · '+p.empty+' tyhjää · '+p.failed+' virhettä';
            send('<script nonce="'+nonce+'">document.getElementById("progress").value='+(p.phase==='training'||p.phase==='sports'?length:p.processed)+';document.getElementById("status").textContent='+JSON.stringify(msg)+';</script>');
          },()=>cancelled);
          if(cancelled)return;
          const attempted=length-data.failedDays.filter(d=>d.error==='Ei haettu').length;
          send('<script nonce="'+nonce+'">document.getElementById("status").textContent='+JSON.stringify(attempted+' / '+length+' päivää haettu. Haku päättynyt.')+';</script>'+recentResult(data,nonce)+'</main></html>');
        }catch{
          send('<section role="alert">Haku keskeytyi odottamattomaan virheeseen. Aloita uusi manuaalinen haku.</section><p><a href="/">Takaisin</a></p></main></html>');
        }finally{if(!cancelled)controller.close()}
      })();
    },
    cancel(){cancelled=true}
  });
  return new Response(body,{headers:shell.headers});
}

export default {async fetch(request,env) {
  try {
    const u=new URL(request.url);
    const validBase=typeof env.BASE_URL==='string' && /^https:\/\/[a-zA-Z0-9.-]+$/.test(env.BASE_URL) && u.origin===env.BASE_URL;
    if(!validBase||!env.POLAR_CLIENT_ID||!env.POLAR_CLIENT_SECRET||typeof env.TEST_PASSWORD!=='string'||env.TEST_PASSWORD.length<32)
      return fail('Asetukset puuttuvat tai osoite ei täsmää. Tarkista Cloudflare-asetukset.',503);
    const redirect=env.BASE_URL+'/callback';
    if(request.method==='GET'&&u.pathname==='/') {
      return html('Polar V4 – manuaalinen tiedonhaku','<p>Hae aktiivisuus- ja harjoitustiedot viimeisimmiltä päättyneiltä kalenteripäiviltä. Kuluva päivä ei ole mukana (Suomen aika).</p><form method="post" action="/start"><label for="length">Ajanjakso</label><select id="length" name="length"><option value="7" selected>Viimeiset 7 päivää</option><option value="14">Viimeiset 14 päivää</option><option value="30">Viimeiset 30 päivää</option></select><label for="password">Erillinen yhteyssalasana</label><input id="password" name="password" type="password" autocomplete="off" required maxlength="512"><button type="submit">Hae tiedot Polarista</button><small>Haku käynnistyy vain tästä painikkeesta ja Polarin kirjautumisen jälkeen.</small></form><p><small>Ei automaattista tai ajastettua hakua. Aineisto käsitellään hetkellisesti Cloudflaressa eikä tallenneta palvelimelle.</small></p>',{form:true});
    }
    if(request.method==='POST'&&u.pathname==='/start') {
      if(request.headers.get('Origin')!==env.BASE_URL) return fail('Lomakkeen alkuperää ei voitu varmistaa. Avaa yhteystyökalu suoraan Chromessa ja yritä uudelleen (4010).',403);
      if(!request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded')) return fail('Lomakkeen tietomuoto ei kelpaa (4011).',403);
      // Fail closed until the owner configures the Cloudflare rate-limit binding.
      if(!env.LOGIN_RATE_LIMITER||typeof env.LOGIN_RATE_LIMITER.limit!=="function")return fail("Tiedonhaun nopeusrajoituksen asetus puuttuu.",503);
      try{
        const ip=request.headers.get("CF-Connecting-IP")||"unknown";
        const key=await sign(env.TEST_PASSWORD,"login:"+ip);
        const verdict=await env.LOGIN_RATE_LIMITER.limit({key});
        if(!verdict.success)return fail("Liian monta kirjautumisyritystä. Odota minuutti.",429);
      }catch(_){return fail("Nopeusrajoitus ei ole käytettävissä. Yritä myöhemmin.",503);}
      const body=await request.text(); if(body.length>8192)return fail('Lomakkeen sisältö on liian pitkä (4012).',400);
      const p=new URLSearchParams(body);
      if(!await equal(p.get('password'),env.TEST_PASSWORD))return fail('Testisalasana ei täsmää.',403);
      const length=p.get('length')||'';
      if(!['7','14','30'].includes(length))return fail('Valitse 7, 14 tai 30 päivää.');
      const state=random(), encoded=state+'.'+length+'.'+(Math.floor(Date.now()/1000)+600);
      const cookie=encoded+'.'+await sign(env.TEST_PASSWORD,encoded);
      const dest=new URL(AUTH);dest.search=new URLSearchParams({client_id:env.POLAR_CLIENT_ID,response_type:'code',scope:'activity:read training_sessions:read sports:read',state,redirect_uri:redirect});
      return new Response(null,{status:303,headers:{Location:dest.href,'Set-Cookie':COOKIE+'='+cookie+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
    }
    if(request.method==='GET'&&u.pathname==='/callback') {
      const raw=(request.headers.get('Cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='))?.slice(COOKIE.length+1)||'';
      const [state,length,expiry,sig,...extra]=raw.split('.');
      if(extra.length||!state||!length||!expiry||!sig||!/^[a-f0-9]{64}$/.test(state)||!['7','14','30'].includes(length)||!/^\d{10}$/.test(expiry)||Number(expiry)<Date.now()/1000||Number(expiry)>Date.now()/1000+600||!await equal(sig,await sign(env.TEST_PASSWORD,state+'.'+length+'.'+expiry))||!await equal(u.searchParams.get('state'),state))return fail('Kirjautumisistunto puuttuu tai vanheni. Aloita uudelleen.',403,true);
      if(u.searchParams.has('error'))return fail('Polar ei myöntänyt oikeuksia. Tarkista V4-oikeudet activity:read ja training_sessions:read sekä suostumus.',400,true);
      const code=u.searchParams.get('code');if(!code||code.length>2048)return fail('Polarin kirjautumiskoodi puuttuu.',400,true);
      let tokenResponse;
      try{tokenResponse=await fetch(TOKEN,{method:'POST',headers:{Authorization:'Basic '+btoa(env.POLAR_CLIENT_ID+':'+env.POLAR_CLIENT_SECRET),'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},body:new URLSearchParams({grant_type:'authorization_code',code,redirect_uri:redirect}),redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(12000)});}catch{return fail('Polarin tunnistepalvelu ei vastannut.',502,true)}
      if(!tokenResponse.ok)return fail('Polarin tunnistepalvelu hylkäsi pyynnön (HTTP '+tokenResponse.status+'). Tarkista client ID, secret ja paluuosoite.',502,true);
      let token;try{token=(await tokenResponse.json()).access_token}catch{}
      if(typeof token!=='string'||!token)return fail('Polar ei palauttanut käyttötunnistetta.',502,true);
      return streamRecent(Number(length),token);
    }
    return fail('Sivua ei löydy.',404);
  } catch { return fail('Haku keskeytyi odottamattomaan virheeseen. Aloita uudelleen.',500,true); }
}};

export {bounds,sampleFlags,diagnose,diagnoseYears,activityRows,schema,monthBounds,cleanActivity,exportMonth,recentBounds,exportRecent,streamRecent,fetchTraining,cleanTraining};
