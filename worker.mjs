// Polar Activity Analytics: päivittäisen aktiivisuuden tuonti.
const API = 'https://www.polaraccesslink.com/v3/users';
const AUTH = 'https://flow.polar.com/oauth2/authorization';
const TOKEN = 'https://polarremote.com/v2/oauth2/token';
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
  return {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store, private, max-age=0','Pragma':'no-cache','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','X-Robots-Tag':'noindex, nofollow','Content-Security-Policy':"default-src 'none'; style-src 'nonce-"+nonce+"'; script-src 'nonce-"+nonce+"'; form-action 'self' https://flow.polar.com; base-uri 'none'; frame-ancestors 'none'"};
}
function html(title,body,{status=200,clear=false,clean=false,script=""}={}) {
  const nonce=random(), h=new Headers(headers(nonce));
  if(clear) h.set('Set-Cookie',COOKIE+'=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0');
  return new Response(`<!doctype html><html lang="fi"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style nonce="${nonce}">*{box-sizing:border-box}body{font:16px/1.55 system-ui,sans-serif;background:#f0f5f5;color:#142a35;margin:0}main{max-width:640px;margin:auto;padding:24px 16px}h1{font-size:26px;line-height:1.2}section,form{background:white;border:1px solid #d5e0e0;border-radius:16px;padding:18px;margin:16px 0}label{display:block;font-weight:650;margin-top:12px}input,select,button{width:100%;font:inherit;padding:12px;margin:5px 0 12px;border-radius:8px;border:1px solid #819899}button{background:#087e68;color:white;font-weight:700;border:0}small{color:#405c65}dt{font-weight:bold}dd{margin:0 0 12px}a{color:#006d59}</style><main><small>Polar Activity Analytics · aktiivisuustietojen tuonti</small><h1>${esc(title)}</h1>${body}</main>${clean?`<script nonce="${nonce}">history.replaceState(null,'','/');${script}</script>`:''}</html>`,{status,headers:h});
}
const fail=(msg,status=400,clear=false)=>html('Tuonti ei valmistunut','<section>'+esc(msg)+'</section><p><a href="/">Palaa aloitukseen</a></p>',{status,clear,clean:clear});
const num=(v,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=max?v:null;
function minute(v){
  if(typeof v!=='string')return null;
  const m=/^P(?:(\d+(?:\.\d+)?)D)?T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(v);
  return m&&m.slice(1).some(Boolean)?num(Number(m[1]||0)*1440+Number(m[2]||0)*60+Number(m[3]||0)+Number(m[4]||0)/60,1440):null;
}
function parseDay(x,from,to){
  if(typeof x?.start_time!=='string'||!/^\d{4}-\d{2}-\d{2}T/.test(x.start_time))return null;
  const date=x.start_time.slice(0,10);
  if(date<from||date>to||!Number.isFinite(dateMs(date))||fmt(dateMs(date))!==date)return null;
  // A dated summary across two calendar dates is not assigned to a single date.
  if(typeof x.end_time==='string'&&x.end_time.slice(0,10)!==date)return null;
  const out={date};
  for(const [key,val] of Object.entries({steps:num(x.steps,250000),activeMinutes:minute(x.active_duration),totalCalories:num(x.calories,30000),activeCalories:num(x.active_calories,30000)}))if(val!==null)out[key]=val;
  if(out.activeCalories!==undefined&&out.totalCalories!==undefined&&out.activeCalories>out.totalCalories)delete out.activeCalories;
  return Object.keys(out).length>1?out:null;
}
async function api(path,token,init={}){
  try{
    const r=await fetch(API+path,{...init,headers:{Accept:'application/json',Authorization:'Bearer '+token,...(init.body?{'Content-Type':'application/json'}:{})},redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(20000)});
    return r;
  }catch{return {status:0,ok:false}}
}
function dayRanges(now=Date.now()){
  // Do not request today's unfinished day, or the exact API age boundary.
  const today=Math.floor(now/DAY)*DAY,end=today-DAY,start=today-364*DAY;
  const ranges=[];
  for(let d=start;d<=end;){const last=Math.min(d+27*DAY,end);ranges.push([fmt(d),fmt(last)]);if(last===end)break;d=last;}
  return {ranges,from:fmt(start),to:fmt(end)};
}
async function loadDays(token,now=Date.now()){
  const {ranges,from,to}=dayRanges(now), dates=new Map(), conflict=new Map(), errors=[], keys=['steps','activeMinutes','totalCalories','activeCalories'];let ok=0;
  for(let i=0;i<ranges.length;i+=3){
    const results=await Promise.all(ranges.slice(i,i+3).map(async ([a,b])=>{
      const r=await api('/activities?'+new URLSearchParams({from:a,to:b,steps:'false',activity_zones:'false',inactivity_stamps:'false'}),token);
      if(!r.ok)return {error:'HTTP '+r.status};
      try{const rows=await r.json();return Array.isArray(rows)?{rows,a,b}:{error:'Tuntematon vastausrakenne'}}catch{return {error:'Virheellinen JSON'}}
    }));
    for(const result of results){
      if(result.error){errors.push(result.error);continue}ok++;
      for(const row of result.rows){
        const d=parseDay(row,result.a,result.b);if(!d)continue;
        const old=dates.get(d.date)||{date:d.date}, bad=conflict.get(d.date)||new Set();
        for(const k of keys){if(d[k]===undefined||bad.has(k))continue;if(old[k]!==undefined&&old[k]!==d[k]){bad.add(k);delete old[k]}else old[k]=d[k]}
        dates.set(d.date,old);conflict.set(d.date,bad);
      }
    }
  }
  const rows=[...dates.values()].filter(x=>Object.keys(x).length>1).sort((a,b)=>a.date.localeCompare(b.date));
  return {rows,from,to,errors,ok,total:ranges.length,conflicts:[...conflict.values()].reduce((n,s)=>n+s.size,0)};
}
// Uncompressed ZIP, compatible with the existing local Polar archive importer.
const CRC=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;return c>>>0});
function crc(a){let c=0xffffffff;for(const b of a)c=CRC[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0}
function zip(rows){
  const local=[],central=[];let off=0,cenlen=0;
  for(const row of rows){
    const n=ENC.encode('activity-'+row.date+'.json'),d=ENC.encode(JSON.stringify(row)),c=crc(d);
    const l=new Uint8Array(30+n.length),v=new DataView(l.buffer);
    v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint32(14,c,true);v.setUint32(18,d.length,true);v.setUint32(22,d.length,true);v.setUint16(26,n.length,true);l.set(n,30);
    const h=new Uint8Array(46+n.length),w=new DataView(h.buffer);w.setUint32(0,0x02014b50,true);w.setUint16(4,20,true);w.setUint16(6,20,true);w.setUint32(16,c,true);w.setUint32(20,d.length,true);w.setUint32(24,d.length,true);w.setUint16(28,n.length,true);w.setUint32(42,off,true);h.set(n,46);
    local.push(l,d);central.push(h);off+=l.length+d.length;cenlen+=h.length;
  }
  const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,rows.length,true);e.setUint16(10,rows.length,true);e.setUint32(12,cenlen,true);e.setUint32(16,off,true);
  const bytes=new Uint8Array(off+cenlen+22);let p=0;for(const b of [...local,...central,end]){bytes.set(b,p);p+=b.length}return bytes;
}
function base64(a){let s='';for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s)}
function result(r){
  if(!r.rows.length)return fail('Saatavilla olevia päivittäisiä yhteenvetoja ei löytynyt. Onnistuneita hakuja '+r.ok+'/'+r.total+'. '+[...new Set(r.errors)].join(', ')+'. Tietoja ei muutettu.',400,true);
  const keys=[['steps','Askeleet'],['activeMinutes','Aktiivinen aika'],['totalCalories','Kokonaiskalorit'],['activeCalories','Aktiiviset kalorit']];
  const counts=keys.map(([k,label])=>'<dt>'+esc(label)+'</dt><dd>'+r.rows.filter(x=>x[k]!==undefined).length+' päivää</dd>').join('');
  const b64=base64(zip(r.rows));const script="document.getElementById('download').addEventListener('click',()=>{const raw=atob('"+b64+"'),a=Uint8Array.from(raw,c=>c.charCodeAt(0)),u=URL.createObjectURL(new Blob([a],{type:'application/zip'})),link=document.createElement('a');link.href=u;link.download='polar-aktiivisuus-tuonti.zip';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);})";
  return html('Aktiivisuustiedot valmiina','<section><p>'+esc(r.from)+' – '+esc(r.to)+'</p><p>'+r.rows.length+' päivätietuetta. Hakujaksoja onnistui '+r.ok+'/'+r.total+'.</p><dl>'+counts+'</dl>'+(r.errors.length?'<p>Osittainen haku. '+esc([...new Set(r.errors)].join(', '))+'</p>':'')+(r.conflicts?'<p>Ristiriitaisia mittareita jätettiin pois: '+r.conflicts+'</p>':'')+'<button id="download" type="button">Lataa aktiivisuustiedot ZIP-tiedostona</button><p>Avaa nykyisessä Polar Activity Analytics -sovelluksessa Polar Flow -historiatietojen tuonti ja valitse tämä ZIP. Vanhat arvot säilyvät, puuttuvat täydentyvät. ZIP on salaamaton: poista se tuonnin jälkeen.</p></section><p><a href="/">Sulje tulos</a></p>',{clear:true,clean:true,script});
}
export default {async fetch(request,env) {
  try {
    const u=new URL(request.url);
    const validBase=typeof env.BASE_URL==='string' && /^https:\/\/[a-zA-Z0-9.-]+$/.test(env.BASE_URL) && u.origin===env.BASE_URL;
    if(!validBase||!env.POLAR_CLIENT_ID||!env.POLAR_CLIENT_SECRET||typeof env.TEST_PASSWORD!=='string'||env.TEST_PASSWORD.length<32)
      return fail('Asetukset puuttuvat tai osoite ei täsmää. Tarkista Cloudflare-asetukset.',503);
    const redirect=env.BASE_URL+'/callback';
    if(request.method==='GET'&&u.pathname==='/') {
      return html('Lataa Polarin aktiivisuustiedot','<p>Hae enintään viimeisen vuoden päivittäiset yhteenvedot. Vanhat tietosi eivät muutu.</p><form method="post" action="/start"><label for="password">Erillinen tuontisalasana</label><input id="password" name="password" type="password" autocomplete="off" required maxlength="512"><button type="submit">Tunnistaudu Polariin ja lataa tiedot</button></form><p><small>Cloudflare käsittelee tiedot hetkellisesti. Tiedot ladataan puhelimellesi ZIP-tiedostona, joka ei itsessään ole salattu. Poista ZIP tuonnin jälkeen.</small></p>');
    }
    if(request.method==='POST'&&u.pathname==='/start') {
      if(request.headers.get('Origin')!==env.BASE_URL || !request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded')) return fail('Pyyntö hylättiin.',403);
      const body=await request.text(); if(body.length>2048)return fail('Pyyntö hylättiin.',400);
      const p=new URLSearchParams(body);
      if(!await equal(p.get('password'),env.TEST_PASSWORD))return fail('Testisalasana ei täsmää.',403);
      const state=random(), encoded=state+'.v3.'+(Math.floor(Date.now()/1000)+600);
      const cookie=encoded+'.'+await sign(env.TEST_PASSWORD,encoded);
      const dest=new URL(AUTH);dest.search=new URLSearchParams({client_id:env.POLAR_CLIENT_ID,response_type:'code',scope:'accesslink.read_all',state,redirect_uri:redirect});
      return new Response(null,{status:303,headers:{Location:dest.href,'Set-Cookie':COOKIE+'='+cookie+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
    }
    if(request.method==='GET'&&u.pathname==='/callback') {
      const raw=(request.headers.get('Cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='))?.slice(COOKIE.length+1)||'';
      const [state,yearStr,expiry,sig,...extra]=raw.split('.');
      if(extra.length||!state||!yearStr||!expiry||!sig||!/^[a-f0-9]{64}$/.test(state)||yearStr!=='v3'||!/^\d{10}$/.test(expiry)||Number(expiry)<Date.now()/1000||Number(expiry)>Date.now()/1000+600||!await equal(sig,await sign(env.TEST_PASSWORD,state+'.'+yearStr+'.'+expiry))||!await equal(u.searchParams.get('state'),state))return fail('Kirjautumisistunto puuttuu tai vanheni. Aloita uudelleen.',403,true);
      if(u.searchParams.has('error'))return fail('Polar ei myöntänyt oikeuksia. Tarkista käyttöoikeudet ja suostumus.',400,true);
      const code=u.searchParams.get('code');if(!code||code.length>2048)return fail('Polarin kirjautumiskoodi puuttuu.',400,true);
      let tokenResponse;
      try{tokenResponse=await fetch(TOKEN,{method:'POST',headers:{Authorization:'Basic '+btoa(env.POLAR_CLIENT_ID+':'+env.POLAR_CLIENT_SECRET),'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},body:new URLSearchParams({grant_type:'authorization_code',code,redirect_uri:redirect}),redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(12000)});}catch{return fail('Polarin tunnistepalvelu ei vastannut.',502,true)}
      if(!tokenResponse.ok)return fail('Polarin tunnistepalvelu hylkäsi pyynnön (HTTP '+tokenResponse.status+'). Tarkista client ID, secret ja paluuosoite.',502,true);
      let auth;try{auth=await tokenResponse.json()}catch{}
      const token=auth?.access_token, uid=auth?.x_user_id;
      if(typeof token!=='string'||!token||!/^\d+$/.test(String(uid)))return fail('Polar ei palauttanut käyttötunnistetta.',502,true);
      const member=hex(await crypto.subtle.digest('SHA-256',ENC.encode('polar-local-import:'+uid)));
      const registration=await api('',token,{method:'POST',body:JSON.stringify({'member-id':member})});
      if(![200,201,204,409].includes(registration.status))return fail('Polarin käyttäjän rekisteröinti epäonnistui (HTTP '+registration.status+').',502,true);
      const loaded=await loadDays(token);
      return result(loaded);
    }
    return fail('Sivua ei löydy.',404);
  } catch { return fail('Tuonti keskeytyi odottamattomaan virheeseen. Aloita uudelleen.',500,true); }
}};
