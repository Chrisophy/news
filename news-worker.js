const ERLAUBT = ['https://chrisophy.github.io', 'http://localhost', 'http://127.0.0.1'];
const COOKIE = 'CONSENT=YES+; SOCS=CAI';
const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';
const MAX_ZEICHEN = 3000000;

function corsHeader(origin) {
  return {
    'Access-Control-Allow-Origin': origin || ERLAUBT[0],
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': '*',
    'Vary': 'Origin',
  };
}

function antwort(daten, status, origin) {
  return new Response(JSON.stringify(daten), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeader(origin) },
  });
}

function herkunftErlaubt(origin) {
  if (!origin) return true;
  return ERLAUBT.some(e => origin === e || origin.startsWith(e + ':'));
}

function googleId(adresse) {
  try {
    const u = new URL(adresse);
    if (u.hostname !== 'news.google.com') return null;
    const teile = u.pathname.split('/');
    const i = teile.findIndex(t => t === 'articles' || t === 'read');
    return i >= 0 && teile[i + 1] ? teile[i + 1] : null;
  } catch (e) {
    return null;
  }
}

function adresseAusAntwort(text) {
  try {
    const start = text.indexOf('[[');
    const zeile = text.slice(start).split('\n')[0];
    for (const r of JSON.parse(zeile)) {
      if (Array.isArray(r) && r[1] === 'Fbv4je') {
        const u = JSON.parse(r[2])[1];
        if (/^https?:\/\//.test(u)) return u;
      }
    }
  } catch (e) {}
  const m = text.match(/garturlres\\+",\\+"(https?:[^"]*?)\\+"/);
  if (m) {
    try {
      return JSON.parse('"' + m[1].replace(/\\+$/, '') + '"');
    } catch (e) {}
  }
  return null;
}

async function googleAufloesen(id, debug) {
  const wege = ['https://news.google.com/articles/'];
  const agenten = [UA];
  let params = null;
  for (const weg of wege) {
    for (const agent of agenten) {
      const name = agent.slice(0, 10) + ' ' + weg.replace('https://news.google.com', '');
      try {
        const seite = await fetch(weg + id + '?hl=de&gl=DE&ceid=DE:de', {
          headers: { 'User-Agent': agent, 'Cookie': COOKIE, 'Accept-Language': 'de-DE,de;q=0.9' },
          redirect: 'follow',
        });
        const endHost = new URL(seite.url).hostname;
        if (!/(^|\.)google\.com$/.test(endHost)) return seite.url;
        const html = await seite.text();
        const titel = (html.match(/<title[^>]*>([^<]{0,50})/i) || [])[1] || '';
        const sg = html.match(/data-n-a-sg="([^"]+)"/);
        const ts = html.match(/data-n-a-ts="([^"]+)"/);
        debug.push(name + ': HTTP ' + seite.status + ', ' + endHost + ', ' + html.length + ' Zeichen, Titel "' + titel.trim() + '", Parameter ' + (sg && ts ? 'ja' : 'nein'));
        if (sg && ts) { params = { sg: sg[1], ts: ts[1] }; break; }
      } catch (e) {
        debug.push(name + ': ' + String(e && e.message ? e.message : e));
      }
    }
    if (params) break;
  }
  if (!params) return null;
  const nutzlast = ['Fbv4je', '["garturlreq",[["X","X",["X","X"],null,null,1,1,"US:en",null,1,null,null,null,null,null,0,1],"X","X",1,[1,1,1],1,1,null,0,0,null,0],"' + id + '",' + params.ts + ',"' + params.sg + '"]'];
  const body = 'f.req=' + encodeURIComponent(JSON.stringify([[nutzlast]]));
  const r = await fetch('https://news.google.com/_/DotsSplashUi/data/batchexecute', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'User-Agent': UA, 'Cookie': COOKIE },
    body,
  });
  const text = await r.text();
  const ziel = adresseAusAntwort(text);
  if (!ziel) debug.push('Schritt 2: HTTP ' + r.status + ', ' + text.length + ' Zeichen: ' + text.slice(0, 120).replace(/\s+/g, ' '));
  return ziel;
}

function entitaeten(t) {
  return t.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim();
}

function tag(block, name) {
  const m = block.match(new RegExp('<' + name + '[^>]*>([\\s\\S]*?)</' + name + '>', 'i'));
  return m ? entitaeten(m[1]) : '';
}

function norm(t) {
  return t.toLowerCase().replace(/[^a-z0-9äöüß]+/g, ' ').trim();
}

const UA_DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const SUCHSEITEN = /(^|\.)(bing|microsoft|msn|google|duckduckgo|brave|mojeek|yahoo|yimg|w3|schema|facebook|twitter|x|instagram|youtube|wikipedia)\.(com|org|net|de)$/i;

const STOPP = new Set(['der', 'die', 'das', 'und', 'mit', 'für', 'von', 'den', 'dem', 'ein', 'eine', 'einer', 'nach', 'bei', 'auf', 'aus', 'ist', 'sind', 'wird', 'werden', 'nicht', 'auch', 'über', 'zum', 'zur', 'als', 'wie', 'nur', 'noch', 'sich', 'hat', 'haben', 'dass', 'oder', 'vor', 'bis', 'sein', 'ihre', 'mehr', 'neue', 'neuer', 'neues', 'dies', 'diese', 'dieser']);

const VERLAGE = {
  'rp online': 'rp-online.de', 'rponline': 'rp-online.de', 'rheinische post': 'rp-online.de',
  'welle niederrhein': 'welleniederrhein.de',
  'lokalklick': 'lokalklick.eu', 'lokalklick eu': 'lokalklick.eu',
  'extra tipp am sonntag': 'extra-tipp-am-sonntag.de', 'extra tipp': 'extra-tipp-am-sonntag.de',
  'westdeutsche zeitung': 'wz.de', 'wz': 'wz.de', 'waz': 'waz.de', 'nrz': 'nrz.de',
  'express': 'express.de', 'express de': 'express.de', 'bild': 'bild.de', 'wdr': 'wdr.de',
  'lokalkompass': 'lokalkompass.de', 'n tv': 'n-tv.de', 'ntv': 'n-tv.de', 'stern': 'stern.de',
  'focus online': 'focus.de', 'focus': 'focus.de', 'spiegel': 'spiegel.de', 'der spiegel': 'spiegel.de',
  'welt': 'welt.de', 'tagesschau': 'tagesschau.de', 'zdfheute': 'zdf.de', 'zdf': 'zdf.de',
  't online': 't-online.de', 'stadt willich': 'stadt-willich.de', 'presseportal': 'presseportal.de',
  'derwesten de': 'derwesten.de', 'rtl': 'rtl.de', 'rtl de': 'rtl.de', 'ksta': 'ksta.de',
  'neuss grevenbroicher zeitung': 'rp-online.de', 'ngz': 'rp-online.de', 'sueddeutsche zeitung': 'sueddeutsche.de',
  'frankfurter allgemeine': 'faz.net', 'faz': 'faz.net', 'zeit online': 'zeit.de', 'die zeit': 'zeit.de',
};

function woerter(t) {
  return norm(t).split(' ').filter(w => w.length >= 4 && !STOPP.has(w));
}

function aehnlichkeit(tw, text) {
  if (!tw.length) return 0;
  const n = ' ' + norm(text) + ' ';
  let treffer = 0;
  for (const w of tw) {
    if (n.includes(' ' + w.slice(0, Math.max(4, w.length - 2)))) treffer++;
  }
  return treffer / tw.length;
}

function verlagsDomain(quelle, d) {
  let dom = (d || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  if (dom && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(dom)) return dom;
  const q = (quelle || '').trim();
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(q)) return q.toLowerCase().replace(/^www\./, '');
  return VERLAGE[norm(q)] || '';
}

function echteAdresse(href) {
  let u;
  try {
    let h = entitaeten(href);
    if (h.startsWith('//')) h = 'https:' + h;
    u = new URL(h, 'https://www.bing.com');
  } catch (e) {
    return '';
  }
  if (/bing\.com$/.test(u.hostname)) {
    const direkt = u.searchParams.get('url');
    if (direkt) return direkt;
    const c = u.searchParams.get('u');
    if (c && c.startsWith('a1')) {
      try {
        let b64 = c.slice(2).replace(/-/g, '+').replace(/_/g, '/');
        while (b64.length % 4) b64 += '=';
        return atob(b64);
      } catch (e) {}
    }
    return '';
  }
  if (/duckduckgo\.com$/.test(u.hostname)) return u.searchParams.get('uddg') || '';
  if (/search\.yahoo\.com$/.test(u.hostname)) {
    const m = u.href.match(/\/RU=([^/]+)\/R[KS]=/);
    if (m) {
      try { return decodeURIComponent(m[1]); } catch (e) {}
    }
    return '';
  }
  return u.href;
}

function kandidaten(text) {
  const out = [];
  for (const it of text.split(/<item>/i).slice(1)) {
    out.push({ text: tag(it, 'title'), alt: tag(it, 'description'), href: tag(it, 'link'), quelle: tag(it, 'News:Source') });
  }
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(text))) {
    const href = (m[1].match(/href="([^"]+)"/i) || [])[1];
    if (!href) continue;
    const alt = entitaeten((m[1].match(/\btitle="([^"]*)"/i) || [])[1] || '');
    const inner = entitaeten(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
    out.push({ text: inner, alt, href, quelle: '' });
  }
  return out;
}

async function holen(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA_DESKTOP, 'Accept-Language': 'de-DE,de;q=0.9' },
    signal: AbortSignal.timeout(7000),
  });
  return { res, text: await res.text() };
}

async function pruefeSeite(name, url, tw, domain, quelleKurz, basis) {
  try {
    const { res, text: voll } = await holen(url);
    const text = voll.slice(0, 70000);
    const liste = kandidaten(text);
    let bester = null;
    for (const k of liste) {
      if (!k.href) continue;
      let hr = k.href;
      if (basis) {
        try { hr = new URL(entitaeten(hr), basis).href; } catch (e) { continue; }
      } else if (/^(#|\/(?!\/)|javascript:|mailto:)/i.test(hr)) {
        continue;
      }
      const echt = echteAdresse(hr);
      if (!/^https?:\/\//.test(echt)) continue;
      let u;
      try { u = new URL(echt); } catch (e) { continue; }
      if (SUCHSEITEN.test(u.hostname) || u.pathname.length < 2) continue;
      const wert = Math.max(aehnlichkeit(tw, k.text), k.alt ? aehnlichkeit(tw, k.alt) : 0);
      const hostNorm = u.hostname.replace(/[^a-z0-9]/gi, '').toLowerCase();
      const passtHost = !!((domain && (u.hostname === domain || u.hostname.endsWith('.' + domain))) || (quelleKurz.length >= 5 && hostNorm.includes(quelleKurz.slice(0, 8))));
      if (wert < (basis ? 0.6 : (passtHost ? 0.4 : 0.5))) continue;
      const punkte = wert + (passtHost ? 0.25 : 0);
      if (!bester || punkte > bester.punkte) bester = { url: echt, punkte, wert, passtHost, host: u.hostname };
    }
    return { name, status: res.status, laenge: voll.length, links: liste.length, bester };
  } catch (e) {
    return { name, fehler: String(e && e.message ? e.message : e) };
  }
}

async function bestaetigt(url, tw) {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA_DESKTOP, 'Accept-Language': 'de-DE,de;q=0.9' },
      redirect: 'follow',
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return false;
    const html = (await res.text()).slice(0, 120000);
    const teile = [];
    const t = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (t) teile.push(t[1]);
    for (const m of html.matchAll(/<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']+)["']/gi)) teile.push(m[1]);
    for (const m of html.matchAll(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/gi)) teile.push(m[1]);
    let n = 0;
    for (const m of html.matchAll(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/gi)) {
      teile.push(m[1].replace(/<[^>]+>/g, ' '));
      if (++n >= 6) break;
    }
    return aehnlichkeit(tw, entitaeten(teile.join(' '))) >= 0.6;
  } catch (e) {
    return false;
  }
}

async function suche(titel, quelle, domain, debug) {
  const tw = woerter(titel);
  if (tw.length < 2) return null;
  const kurz = titel.replace(/[„“"']/g, '').split(/\s+/).filter(Boolean).slice(0, 9).join(' ');
  const qSite = encodeURIComponent((domain ? 'site:' + domain + ' ' : '') + kurz);
  const qTitel = encodeURIComponent(titel + (quelle ? ' ' + quelle : ''));
  const noetig = tw.length >= 3 ? 0.6 : 0.8;
  const quelleKurz = norm(quelle).replace(/ /g, '');

  const schritte = [
    ['BingNews', 'https://www.bing.com/news/search?q=' + qSite + '&format=rss&setlang=de-DE&mkt=de-DE'],
  ];
  if (domain) {
    schritte.push(['Verlag-Start', 'https://' + domain + '/', 'https://' + domain + '/']);
    schritte.push(['Verlag-Feed', 'https://' + domain + '/feed/', 'https://' + domain + '/']);
  }
  schritte.push(['BingNews', 'https://www.bing.com/news/search?q=' + qTitel + '&format=rss&setlang=de-DE&mkt=de-DE']);
  schritte.push(['BingWeb', 'https://www.bing.com/search?q=' + qSite + '&setlang=de-DE&mkt=de-DE&cc=DE']);
  const gesehen = new Set();
  const geprueft = new Set();
  let pruefungen = 0;
  for (const [name, url, basis] of schritte) {
    if (gesehen.has(url)) continue;
    gesehen.add(url);
    const r = await pruefeSeite(name, url, tw, domain, quelleKurz, basis);
    if (r.fehler) {
      debug.push(r.name + ': ' + r.fehler);
      continue;
    }
    debug.push(r.name + ': HTTP ' + r.status + ', ' + r.laenge + ' Z., ' + r.links + ' Links, ' + (r.bester ? 'Treffer ' + Math.round(r.bester.wert * 100) + '% ' + r.bester.host : 'kein Treffer'));
    if (r.bester) {
      if (r.bester.wert >= noetig) return r.bester.url;
      if (pruefungen < 3 && !geprueft.has(r.bester.url)) {
        pruefungen++;
        geprueft.add(r.bester.url);
        if (await bestaetigt(r.bester.url, tw)) return r.bester.url;
        debug.push('Prüfung ' + r.bester.host + ': Überschrift passt nicht');
      }
    }
  }
  return null;
}

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || '';
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeader(origin) });
    if (!herkunftErlaubt(origin)) return antwort({ fehler: 'Herkunft nicht erlaubt' }, 403, null);

    const u = new URL(request.url).searchParams.get('u');
    if (!u || !/^https?:\/\//i.test(u)) return antwort({ fehler: 'Parameter u fehlt' }, 400, origin);
    const nurAdresse = new URL(request.url).searchParams.get('modus') === 'adresse';

    try {
      let ziel = u;
      const id = googleId(u);
      if (id) {
        const debug = [];
        const titel = new URL(request.url).searchParams.get('t') || '';
        const quelle = new URL(request.url).searchParams.get('s') || '';
        const domain = verlagsDomain(quelle, new URL(request.url).searchParams.get('d') || '');
        ziel = titel ? await suche(titel, quelle, domain, debug) : null;
        if (!ziel) ziel = await googleAufloesen(id, debug);
        if (!ziel) return antwort({ fehler: 'Verlagsadresse nicht gefunden', technik: debug }, 502, origin);
      }
      if (nurAdresse) return antwort({ url: ziel }, 200, origin);

      const host = new URL(ziel).hostname;
      if (host === 'localhost' || /^[\d.]+$/.test(host) || host.includes(':')) {
        return antwort({ fehler: 'Adresse nicht erlaubt' }, 400, origin);
      }
      const res = await fetch(ziel, {
        headers: { 'User-Agent': UA, 'Accept-Language': 'de-DE,de;q=0.9', 'Cookie': '' },
        redirect: 'follow',
      });
      const html = (await res.text()).slice(0, MAX_ZEICHEN);
      return antwort({ url: res.url || ziel, status: res.status, html }, 200, origin);
    } catch (e) {
      return antwort({ fehler: String(e && e.message ? e.message : e) }, 502, origin);
    }
  },
};
