// Polar Activity Analytics: erillinen V4-historiatesti.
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
function html(title,body,{status=200,clear=false,clean=false}={}) {
  const nonce=random(), h=new Headers(headers(nonce));
  if(clear) h.set('Set-Cookie',COOKIE+'=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0');
  return new Response(`<!doctype html><html lang="fi"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style nonce="${nonce}">*{box-sizing:border-box}body{font:16px/1.55 system-ui,sans-serif;background:#f0f5f5;color:#142a35;margin:0}main{max-width:640px;margin:auto;padding:24px 16px}h1{font-size:26px;line-height:1.2}section,form{background:white;border:1px solid #d5e0e0;border-radius:16px;padding:18px;margin:16px 0}label{display:block;font-weight:650;margin-top:12px}input,select,button{width:100%;font:inherit;padding:12px;margin:5px 0 12px;border-radius:8px;border:1px solid #819899}button{background:#087e68;color:white;font-weight:700;border:0}small{color:#405c65}dt{font-weight:bold}dd{margin:0 0 12px}a{color:#006d59}</style><main><small>Polar Activity Analytics · erillinen V4-testi</small><h1>${esc(title)}</h1>${body}</main>${clean?`<script nonce="${nonce}">history.replaceState(null,'','/')</script>`:''}</html>`,{status,headers:h});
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
    try{return {data:await r.json()}}catch{return {error:'Virheellinen JSON'}}
  } catch{return {error:'Yhteys tai aikakatkaisu'}}
}
function sampleFlags(day) {
  const samples=Array.isArray(day?.activitiesPerDevice)?day.activitiesPerDevice.flatMap(d=>Array.isArray(d?.activitySamples)?d.activitySamples:[]):[];
  return {steps:samples.some(s=>Array.isArray(s?.stepSamples?.steps)&&s.stepSamples.steps.length>0),activity:samples.some(s=>Array.isArray(s?.activityInfos)&&s.activityInfos.some(x=>typeof x?.activityClass==='string'&&typeof x?.time==='string')),met:samples.some(s=>Array.isArray(s?.metSamples?.mets)&&s.metSamples.mets.length>0)};
}
async function diagnose(year,token,now=Date.now()) {
  const windows=bounds(year,now);
  const dates=new Set(), activityErrors=[], trainingErrors=[];
  let trainings=0, trainingCalories=0, trainingDuration=0, activityOk=0, trainingOk=0;
  // Never send raw responses, IDs, GPS, or metric values to the browser.
  for(const [from,to] of windows) {
    const [a,t]=await Promise.all([get('/activity/list',token,from,to),get('/training-sessions/list',token,from,to)]);
    const ad=a.data?.activities?.activityDays, td=t.data?.trainingSessions;
    if(Array.isArray(ad)){
      activityOk++;
      for(const d of ad) if(typeof d?.date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(d.date) && d.date>=from&&d.date<to) dates.add(d.date);
    } else activityErrors.push(a.error||'Tuntematon vastausrakenne');
    if(Array.isArray(td)){
      trainingOk++;
      trainings+=td.length;
      trainingCalories+=td.filter(x=>typeof x?.calories==='number'&&Number.isFinite(x.calories)).length;
      trainingDuration+=td.filter(x=>typeof x?.durationMillis==='number'&&Number.isFinite(x.durationMillis)).length;
    } else trainingErrors.push(t.error||'Tuntematon vastausrakenne');
  }
  const sorted=[...dates].sort(), examples=[];
  const selected=[...new Set([sorted[0],sorted.at(-1)].filter(Boolean))];
  for(const date of selected) {
    const r=await get('/activity/list',token,date,fmt(dateMs(date)+DAY),'samples');
    const arr=r.data?.activities?.activityDays;
    const d=Array.isArray(arr)?arr.find(x=>x?.date===date):null;
    examples.push(d?sampleFlags(d):{error:r.error||'Päivän tiedot puuttuvat'});
  }
  return {year,windows:windows.length,expected:windows.reduce((n,[a,b])=>n+(dateMs(b)-dateMs(a))/DAY,0),days:dates.size,activityOk,trainingOk,activityErrors,trainingErrors,trainings,trainingCalories,trainingDuration,examples};
}
function result(r) {
  const row=(name,val)=>'<dt>'+esc(name)+'</dt><dd>'+esc(val)+'</dd>';
  const cov=(n,errs)=>n+'/'+r.windows+' hakujaksoa onnistui'+(errs.length?' · '+[...new Set(errs)].join(', '):'');
  let s='<section><dl>'+row('Aktiivisuuden päivälistat',cov(r.activityOk,r.activityErrors))+row('Päiviä, joilla aktiivisuusdataa',r.activityOk?r.days+' / '+r.expected+(r.activityOk<r.windows?' (osittainen tulos)':''):'Ei tiedossa')+row('Harjoituslistat',cov(r.trainingOk,r.trainingErrors))+row('Harjoituksia',r.trainingOk?r.trainings+(r.trainingOk<r.windows?' (osittainen tulos)':''):'Ei tiedossa')+row('Harjoituskalorit saatavilla',r.trainingOk?r.trainingCalories+' / '+r.trainings:'Ei tiedossa')+row('Harjoituksen kesto saatavilla',r.trainingOk?r.trainingDuration+' / '+r.trainings:'Ei tiedossa')+'</dl></section>';
  s+='<section><h2>Päivän yksityiskohtaiset näytteet</h2>';
  if(!r.examples.length)s+='<p>Ei testattavia päivämääriä.</p>';
  r.examples.forEach((v,i)=>{s+='<h3>Näyte '+(i+1)+'</h3>';if(v.error)s+='<p>'+esc(v.error)+'</p>';else s+='<dl>'+row('Askelsarjat',v.steps?'Saatavilla':'Ei löytynyt näytteestä')+row('Aktiivisuusluokat',v.activity?'Saatavilla':'Ei löytynyt näytteestä')+row('MET-sarjat',v.met?'Saatavilla':'Ei löytynyt näytteestä')+'</dl>'});
  s+='<p><small>Vain enintään kaksi päivää testataan yksityiskohtaisesti. Aktiivisuusluokkien löytyminen ei vielä takaa, että koko päivän aktiivinen aika voidaan laskea luotettavasti. Harjoituskalorit eivät tarkoita vuorokauden kokonaiskaloreita. Puuttuva tai epäonnistunut haku ei ole nolla.</small></p></section><p>Mitään ei tuotu nykyiseen sovellukseen. Tuloksia ei tallenneta testipalvelun tietokantaan.</p><p><a href="/">Testaa toinen vuosi</a></p>';
  return html('V4-historiatesti · '+r.year,s,{clear:true,clean:true});
}
export default {async fetch(request,env) {
  try {
    const u=new URL(request.url);
    const validBase=typeof env.BASE_URL==='string' && /^https:\/\/[a-zA-Z0-9.-]+$/.test(env.BASE_URL) && u.origin===env.BASE_URL;
    if(!validBase||!env.POLAR_CLIENT_ID||!env.POLAR_CLIENT_SECRET||typeof env.TEST_PASSWORD!=='string'||env.TEST_PASSWORD.length<32)
      return fail('Asetukset puuttuvat tai osoite ei täsmää. Tarkista Cloudflare-asetukset.',503);
    const redirect=env.BASE_URL+'/callback';
    if(request.method==='GET'&&u.pathname==='/') {
      const current=new Date().getUTCFullYear(), years=Array.from({length:Math.max(1,current-2022+1)},(_,i)=>current-i);
      return html('Selvitä Polarin historiadata','<p>Valitse yksi vuosi. Testi hakee ainoastaan saatavuustiedot näkyviin. Se ei muuta nykyistä sovellusta.</p><form method="post" action="/start"><label for="year">Vuosi</label><select id="year" name="year">'+years.map(y=>'<option>'+y+'</option>').join('')+'</select><label for="password">Erillinen testisalasana</label><input id="password" name="password" type="password" autocomplete="off" required maxlength="512"><button type="submit">Tunnistaudu Polariin ja testaa</button><small>Polarin oma kirjautumissivu avautuu. Testi pyytää vain aktiivisuus- ja harjoitusoikeudet.</small></form><p><small>Terveystiedot kulkevat hetkellisesti Cloudflaren kautta. Testi ei käytä tietokantaa tai pysyvää tunnistetallennusta.</small></p>');
    }
    if(request.method==='POST'&&u.pathname==='/start') {
      if(request.headers.get('Origin')!==env.BASE_URL || !request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded')) return fail('Pyyntö hylättiin.',403);
      const body=await request.text(); if(body.length>2048)return fail('Pyyntö hylättiin.',400);
      const p=new URLSearchParams(body);
      if(!await equal(p.get('password'),env.TEST_PASSWORD))return fail('Testisalasana ei täsmää.',403);
      const yearStr=p.get('year')||'', year=Number(yearStr);
      if(!/^\d{4}$/.test(yearStr)||year<2022||year>new Date().getUTCFullYear()||!bounds(year).length)return fail('Valitse kelvollinen vuosi.');
      const state=random(), encoded=state+'.'+year+'.'+(Math.floor(Date.now()/1000)+600);
      const cookie=encoded+'.'+await sign(env.TEST_PASSWORD,encoded);
      const dest=new URL(AUTH);dest.search=new URLSearchParams({client_id:env.POLAR_CLIENT_ID,response_type:'code',scope:'activity:read training_sessions:read',state,redirect_uri:redirect});
      return new Response(null,{status:303,headers:{Location:dest.href,'Set-Cookie':COOKIE+'='+cookie+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
    }
    if(request.method==='GET'&&u.pathname==='/callback') {
      const raw=(request.headers.get('Cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='))?.slice(COOKIE.length+1)||'';
      const [state,yearStr,expiry,sig,...extra]=raw.split('.');
      if(extra.length||!state||!yearStr||!expiry||!sig||!/^[a-f0-9]{64}$/.test(state)||!/^\d{4}$/.test(yearStr)||!/^\d{10}$/.test(expiry)||Number(expiry)<Date.now()/1000||Number(expiry)>Date.now()/1000+600||!await equal(sig,await sign(env.TEST_PASSWORD,state+'.'+yearStr+'.'+expiry))||!await equal(u.searchParams.get('state'),state))return fail('Kirjautumisistunto puuttuu tai vanheni. Aloita uudelleen.',403,true);
      if(u.searchParams.has('error'))return fail('Polar ei myöntänyt oikeuksia. Tarkista V4-oikeudet ja suostumus.',400,true);
      const code=u.searchParams.get('code');if(!code||code.length>2048)return fail('Polarin kirjautumiskoodi puuttuu.',400,true);
      let tokenResponse;
      try{tokenResponse=await fetch(TOKEN,{method:'POST',headers:{Authorization:'Basic '+btoa(env.POLAR_CLIENT_ID+':'+env.POLAR_CLIENT_SECRET),'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},body:new URLSearchParams({grant_type:'authorization_code',code,redirect_uri:redirect}),redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(12000)});}catch{return fail('Polarin tunnistepalvelu ei vastannut.',502,true)}
      if(!tokenResponse.ok)return fail('Polarin tunnistepalvelu hylkäsi pyynnön (HTTP '+tokenResponse.status+'). Tarkista client ID, secret ja paluuosoite.',502,true);
      let token;try{token=(await tokenResponse.json()).access_token}catch{}
      if(typeof token!=='string'||!token)return fail('Polar ei palauttanut käyttötunnistetta.',502,true);
      return result(await diagnose(Number(yearStr),token));
    }
    return fail('Sivua ei löydy.',404);
  } catch { return fail('Testi keskeytyi odottamattomaan virheeseen. Aloita uudelleen.',500,true); }
}};
