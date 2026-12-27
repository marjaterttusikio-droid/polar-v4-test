// Polar Activity Analytics: V4-yhteyden tarkistus.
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
function html(title,body,{status=200,clear=false,clean=false,form=false,script=''}={}) {
  const nonce=random(), h=new Headers(headers(nonce));
  // Allow the same-origin form POST to carry its Origin header. Cross-origin referrers remain blocked.
  if(form) h.set('Referrer-Policy','same-origin');
  if(clear) h.set('Set-Cookie',COOKIE+'=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0');
  return new Response(`<!doctype html><html lang="fi"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style nonce="${nonce}">*{box-sizing:border-box}body{font:16px/1.55 system-ui,sans-serif;background:#f0f5f5;color:#142a35;margin:0}main{max-width:640px;margin:auto;padding:24px 16px}h1{font-size:26px;line-height:1.2}section,form{background:white;border:1px solid #d5e0e0;border-radius:16px;padding:18px;margin:16px 0}label{display:block;font-weight:650;margin-top:12px}input,select,button{width:100%;font:inherit;padding:12px;margin:5px 0 12px;border-radius:8px;border:1px solid #819899}button{background:#087e68;color:white;font-weight:700;border:0}small{color:#405c65}dt{font-weight:bold}dd{margin:0 0 12px}a{color:#006d59}</style><main><small>Polar Activity Analytics · V4-aktiivisuus · 1.1.0</small><h1>${esc(title)}</h1>${body}</main>${clean?`<script nonce="${nonce}">history.replaceState(null,'','/');${script}</script>`:''}</html>`,{status,headers:h});
}
const fail=(msg,status=400,clear=false)=>html('Testi ei valmistunut','<section>'+esc(msg)+'</section><p><a href="/">Palaa aloitukseen</a></p>',{status,clear,clean:clear});
function bounds(year,now=Date.now()) {
  const from=Date.UTC(year,0,1), next=Date.UTC(year+1,0,1);
  // Only fully elapsed UTC days; today's incomplete data not included.
  const to=Math.min(next, Math.floor(now/DAY)*DAY);
  if(to<=from) return [];
  let out=[]; for(let d=from;d<to;d+=90*DAY) out.push([fmt(d),fmt(Math.min(to,d+90*DAY))]); return out;
}
async function get(path,token,from,to,features) {
  const u=new URL(API+path); u.searchParams.set('from',from);u.searchParams.set('to',to);
  if(features) u.searchParams.set('features',features);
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
      // Live replies include the final date (91 dates in a nominal 90-day
      // request, or 2 dates in a nominal one-day request). Keep only [from,to).
      if(rows.every(r=>r.date&&r.date>=from&&r.date<=to)){
        const inRange=rows.filter(r=>r.date<to);
        // A nonempty reply consisting solely of the excluded boundary is not zero.
        if(inRange.length)found.push(inRange);
      }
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
const fieldWhitelist=new Set([...wrappers,'date','activitydate','day','localdate','year','month','activitiesperdevice','activitysamples','stepsamples','metsamples','activityinfos','sportinfos','inactivityinfos','device','devices','steps','mets','interval','starttime','activityclass','time','factor','samples','target','physicalinformation','error','errors','errorcode','status','message','success','code','metadata','pagination','count','total','contents','content','value','values','records','entries','body','activitydata','dailyactivitydata','results','responsebody','availabledays']);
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
  if(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v))return 'string (ISO-päivä)';
  if(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(v))return 'string (ISO-ajankohta)';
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
  const selected=blocked?[]:[...new Set([january||(fallbackAllowed?fallback:null)||sorted[0],sorted.at(-1)||sorted[0]].filter(Boolean))];
  const examples=await Promise.all(selected.map(async date=>{
    const to=fmt(dateMs(date)+DAY);
    const r=await get('/activity/list',token,date,to,'samples');
    const arr=activityRows(r.data,date,to);
    const d=arr?.find(x=>x.date===date);
    if(d){
      const flags=sampleFlags(d.row);
      return {date,...flags,...(!Object.values(flags).every(Boolean)?{structure:schema(d.row)}:{})};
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
    s+='<section><h2>'+esc(r.year)+'</h2><dl>'+row('Hakujaksot',r.ok+'/'+r.windows+' onnistui'+(r.errors.length?' · '+[...new Set(r.errors)].join(', '):''))+row('Rajapinnan palauttamat päivämerkinnät',r.ok?r.days+' / '+r.expected+(r.ok<r.windows?' (osittainen tulos)':''):'Ei tiedossa')+'</dl>';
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
  s+='<p><small>Päivämerkintä voi olla tyhjä eikä todista mittauksia. Päivän lopussa palautuva ylimääräinen rajapäivä ohitetaan. Mittaussarjojen saatavuus tarkistetaan erikseen näytepäiviltä. Enintään kaksi päiväkohtaista näytettä vuodessa. Päivittäisiä kaloriyhteenvetoja ei ole dokumentoitu V4-aktiivisuusrajapinnassa. Puuttuva tai epäonnistunut haku ei ole nolla. Kuluva päivä ei ole mukana.</small></p><p>Nykyisen sovelluksen tiedot eivät muuttuneet. Sulje välilehti tarkistuksen jälkeen.</p><p><a href="/">Uusi tarkistus</a></p>';
  return html('V4-yhteyden tulos',s,{clear:true,clean:true});
}
// A single month fits within the ordinary Worker subrequest budget. Export only
// the relevant sample series; no device IDs, GPS, full profile, credentials or notes.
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
  return result.length?{date,devices:result}:null;
}
async function exportMonth(month,token,now=Date.now()){
  const range=monthBounds(month,now);
  if(!range)return null;
  const days=[],failed=[],empty=[];
  for(let i=0;i<range.dates.length;i+=4){
    const chunk=range.dates.slice(i,i+4);
    const results=await Promise.all(chunk.map(async date=>{
      const to=fmt(dateMs(date)+DAY);
      const r=await get('/activity/list',token,date,to,'samples');
      if(r.error)return {date,error:r.error};
      const items=activityRows(r.data,date,to);
      if(!items)return {date,error:'Tuntematon vastausrakenne (HTTP '+r.status+')'};
      const rows=items.filter(x=>x.date===date);
      if(rows.length>1)return {date,error:'Useita ristiriitaisia päivätietueita'};
      return {date,row:rows.length?cleanActivity(rows[0].row,date):null};
    }));
    for(const r of results){if(r.error)failed.push({date:r.date,error:r.error});else if(r.row)days.push(r.row);else empty.push(r.date)}
    if(failed.some(x=>['HTTP 401','HTTP 403','HTTP 429'].includes(x.error))){
      for(const date of range.dates.slice(i+chunk.length))failed.push({date,error:'Ei haettu'});
      break;
    }
  }
  return {format:'polar-activity-v4-samples-1',month,expectedDays:range.dates.length,days,emptyDays:empty,failedDays:failed};
}
function base64(bytes){let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s)}
function exportResult(data){
  if(!data)return fail('Valittu kuukausi ei kelpaa.',400,true);
  const availability={steps:0,met:0,classes:0};
  for(const day of data.days){
    const series=day.devices.flat();
    for(const k of Object.keys(availability))if(series.some(s=>s[k]&&(k!=='classes'||s[k].length)))availability[k]++;
  }
  const b64=base64(ENC.encode(JSON.stringify(data)));
  let s='<section><h2>'+esc(data.month)+'</h2><dl><dt>Näytteitä sisältävät päivät</dt><dd>'+data.days.length+' / '+data.expectedDays+'</dd><dt>Askelsarjat</dt><dd>'+availability.steps+' päivää</dd><dt>MET-sarjat</dt><dd>'+availability.met+' päivää</dd><dt>Aktiivisuusluokat</dt><dd>'+availability.classes+' päivää</dd><dt>Ilman tunnistettuja mittauksia</dt><dd>'+data.emptyDays.length+'</dd><dt>Epäonnistuneet / keskeytyneet haut</dt><dd>'+data.failedDays.length+'</dd></dl></section>';
  if(data.failedDays.length)s+='<p>Haku jäi osittaiseksi: '+esc([...new Set(data.failedDays.map(d=>d.error))].join(', '))+'</p>';
  if(!data.days.length)return html('Mittauksia ei saatu',s+'<p><a href="/">Palaa ja yritä uudelleen</a></p>',{clear:true,clean:true});
  s+='<section><button id="download" type="button">Lataa aktiivisuusaineisto</button><small>JSON sisältää vain valitun kuukauden aktiivisuusnäytteet, ei API-tunnuksia, laitetunnisteita tai profiilitietoja. Säilytä tiedosto puhelimessa; älä lähetä sitä GitHubiin tai keskusteluun.</small></section><p>Nykyisen analyysisovelluksen tietokanta ei ole muuttunut. Tämä tiedosto on tarkoitettu tulevaan V4-tuontiin.</p><p><a href="/">Hae toinen kuukausi</a></p>';
  const script="document.getElementById('download').addEventListener('click',()=>{const text=atob('"+b64+"');const bytes=Uint8Array.from(text,c=>c.charCodeAt(0));const url=URL.createObjectURL(new Blob([bytes],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='Polar_V4_"+data.month+".json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);});";
  return html('V4-aineisto valmis',s,{clear:true,clean:true,script});
}
export default {async fetch(request,env) {
  try {
    const u=new URL(request.url);
    const validBase=typeof env.BASE_URL==='string' && /^https:\/\/[a-zA-Z0-9.-]+$/.test(env.BASE_URL) && u.origin===env.BASE_URL;
    if(!validBase||!env.POLAR_CLIENT_ID||!env.POLAR_CLIENT_SECRET||typeof env.TEST_PASSWORD!=='string'||env.TEST_PASSWORD.length<32)
      return fail('Asetukset puuttuvat tai osoite ei täsmää. Tarkista Cloudflare-asetukset.',503);
    const redirect=env.BASE_URL+'/callback';
    if(request.method==='GET'&&u.pathname==='/') {
      const current=new Date().getUTCFullYear();
      const years=Array.from({length:Math.min(5,current-2022+1)},(_,i)=>current-i);
      const months=years.flatMap(y=>Array.from({length:12},(_,i)=>y+'-'+String(12-i).padStart(2,'0'))).filter(m=>monthBounds(m));
      const names=['tammikuu','helmikuu','maaliskuu','huhtikuu','toukokuu','kesäkuu','heinäkuu','elokuu','syyskuu','lokakuu','marraskuu','joulukuu'];
      const options=months.map(m=>'<option value="'+m+'"'+(m==='2026-01'?' selected':'')+'>'+names[Number(m.slice(5))-1]+' '+m.slice(0,4)+'</option>').join('');
      return html('Polar V4 – aktiivisuushistoria','<p>Valitse ladattava kuukausi tai tarkista historiatietojen saatavuus.</p><form method="post" action="/start"><label for="year">Ajanjakso</label><select id="year" name="year"><optgroup label="Lataa aktiivisuusaineisto">'+options+'</optgroup><optgroup label="Tarkista saatavuus"><option value="recent">Viimeiset kolme kalenterivuotta</option>'+years.map(y=>'<option>'+y+'</option>').join('')+'</optgroup></select><label for="password">Erillinen yhteyssalasana</label><input id="password" name="password" type="password" autocomplete="off" required maxlength="512"><button type="submit">Yhdistä Polariin</button><small>Pyydetään vain aktiivisuustietojen lukuoikeus.</small></form><p><small>Aktiivisuusnäytteet käsitellään hetkellisesti Cloudflaressa. Palvelulla ei ole tietokantaa. Nykyinen sovellus ei muutu.</small></p>',{form:true});
    }
    if(request.method==='POST'&&u.pathname==='/start') {
      if(request.headers.get('Origin')!==env.BASE_URL) return fail('Lomakkeen alkuperää ei voitu varmistaa. Avaa yhteystyökalu suoraan Chromessa ja yritä uudelleen (4010).',403);
      if(!request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded')) return fail('Lomakkeen tietomuoto ei kelpaa (4011).',403);
      const body=await request.text(); if(body.length>8192)return fail('Lomakkeen sisältö on liian pitkä (4012).',400);
      const p=new URLSearchParams(body);
      if(!await equal(p.get('password'),env.TEST_PASSWORD))return fail('Testisalasana ei täsmää.',403);
      const yearStr=p.get('year')||'', year=Number(yearStr);
      if(yearStr!=='recent'&&!monthBounds(yearStr)&&(!/^\d{4}$/.test(yearStr)||year<2022||year>new Date().getUTCFullYear()||!bounds(year).length))return fail('Valitse kelvollinen vuosi.');
      const state=random(), encoded=state+'.'+yearStr+'.'+(Math.floor(Date.now()/1000)+600);
      const cookie=encoded+'.'+await sign(env.TEST_PASSWORD,encoded);
      const dest=new URL(AUTH);dest.search=new URLSearchParams({client_id:env.POLAR_CLIENT_ID,response_type:'code',scope:'activity:read',state,redirect_uri:redirect});
      return new Response(null,{status:303,headers:{Location:dest.href,'Set-Cookie':COOKIE+'='+cookie+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
    }
    if(request.method==='GET'&&u.pathname==='/callback') {
      const raw=(request.headers.get('Cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='))?.slice(COOKIE.length+1)||'';
      const [state,yearStr,expiry,sig,...extra]=raw.split('.');
      if(extra.length||!state||!yearStr||!expiry||!sig||!/^[a-f0-9]{64}$/.test(state)||!(/^(?:\d{4}(?:-\d{2})?|recent)$/.test(yearStr))||!/^\d{10}$/.test(expiry)||Number(expiry)<Date.now()/1000||Number(expiry)>Date.now()/1000+600||!await equal(sig,await sign(env.TEST_PASSWORD,state+'.'+yearStr+'.'+expiry))||!await equal(u.searchParams.get('state'),state))return fail('Kirjautumisistunto puuttuu tai vanheni. Aloita uudelleen.',403,true);
      if(u.searchParams.has('error'))return fail('Polar ei myöntänyt oikeuksia. Tarkista V4-aktiivisuusoikeus ja suostumus.',400,true);
      const code=u.searchParams.get('code');if(!code||code.length>2048)return fail('Polarin kirjautumiskoodi puuttuu.',400,true);
      let tokenResponse;
      try{tokenResponse=await fetch(TOKEN,{method:'POST',headers:{Authorization:'Basic '+btoa(env.POLAR_CLIENT_ID+':'+env.POLAR_CLIENT_SECRET),'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},body:new URLSearchParams({grant_type:'authorization_code',code,redirect_uri:redirect}),redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(12000)});}catch{return fail('Polarin tunnistepalvelu ei vastannut.',502,true)}
      if(!tokenResponse.ok)return fail('Polarin tunnistepalvelu hylkäsi pyynnön (HTTP '+tokenResponse.status+'). Tarkista client ID, secret ja paluuosoite.',502,true);
      let token;try{token=(await tokenResponse.json()).access_token}catch{}
      if(typeof token!=='string'||!token)return fail('Polar ei palauttanut käyttötunnistetta.',502,true);
      if(/^\d{4}-\d{2}$/.test(yearStr))return exportResult(await exportMonth(yearStr,token));
      const current=new Date().getUTCFullYear(), years=yearStr==='recent'?[current,current-1,current-2]:[Number(yearStr)];
      return result(await diagnoseYears(years,token),years);
    }
    return fail('Sivua ei löydy.',404);
  } catch { return fail('Testi keskeytyi odottamattomaan virheeseen. Aloita uudelleen.',500,true); }
}};

export {bounds,sampleFlags,diagnose,diagnoseYears,activityRows,schema,monthBounds,cleanActivity,exportMonth,exportResult};
