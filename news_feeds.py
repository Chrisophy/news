import json
import os
import re
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'news.json')
PAGE = os.path.join(HERE, 'index.html')
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

PLACES = {
    'willich': 'Willich',
    'kaarst': 'Kaarst',
    'meerbusch': 'Meerbusch',
    'duesseldorf': 'Düsseldorf',
    'neuss': 'Neuss',
    'krefeld': 'Krefeld',
    'viersen': 'Viersen',
    'tonisvorst': 'Tönisvorst',
    'kempen': 'Kempen',
    'moenchengladbach': 'Mönchengladbach',
    'kreis_viersen': '"Kreis Viersen" OR Nettetal OR Grefrath OR Schwalmtal OR Brüggen',
    'rhein_kreis_neuss': '"Rhein-Kreis Neuss" OR Dormagen OR Grevenbroich OR Korschenbroich',
}

MEDIA_NS = 'http://search.yahoo.com/mrss/'


def get(url, tries=2, pause=6):
    last = None
    for versuch in range(tries):
        try:
            req = urllib.request.Request(url, headers={
                'User-Agent': UA,
                'Accept': 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5',
                'Accept-Language': 'de-DE,de;q=0.9',
                'Cookie': 'CONSENT=YES+; SOCS=CAI',
            })
            with urllib.request.urlopen(req, timeout=30) as res:
                return res.read()
        except Exception as error:
            last = error
            if versuch + 1 < tries:
                time.sleep(pause)
    raise last


def lokal(tag):
    return tag.rsplit('}', 1)[-1] if isinstance(tag, str) else ''


def kind_text(node, *namen):
    for kind in node:
        if lokal(kind.tag) in namen and not kind.tag.startswith('{' + MEDIA_NS):
            text = ''.join(kind.itertext()).strip() if len(kind) else (kind.text or '').strip()
            if text:
                return text
    return ''


def parse_feed(daten, limit, text_max=800, content_max=6000):
    root = ET.fromstring(daten)
    items = []
    for node in root.iter():
        if lokal(node.tag) not in ('item', 'entry'):
            continue
        link = ''
        for kind in node:
            if lokal(kind.tag) == 'link':
                href = kind.get('href')
                if href and kind.get('rel', 'alternate') == 'alternate':
                    link = href.strip()
                    break
                if kind.text and kind.text.strip():
                    link = kind.text.strip()
                    break
        publisher = ''
        for kind in node:
            if lokal(kind.tag) == 'source' and kind.get('url'):
                publisher = kind.get('url')
        kategorien = []
        bild = ''
        for kind in node:
            name = lokal(kind.tag)
            if name == 'category':
                wert = (kind.text or kind.get('term') or '').strip()
                if wert:
                    kategorien.append(wert)
            elif name in ('enclosure', 'content', 'thumbnail') and kind.get('url') and not bild:
                art = kind.get('type', '')
                if name != 'enclosure' or art.startswith('image') or not art:
                    bild = kind.get('url')
        titel = kind_text(node, 'title')
        if not titel:
            continue
        inhalt = ''
        for kind in node:
            if lokal(kind.tag) == 'encoded' or (lokal(kind.tag) == 'content' and not kind.tag.startswith('{' + MEDIA_NS)):
                inhalt = (kind.text or ''.join(kind.itertext())).strip()
                if inhalt:
                    break
        items.append({
            'title': titel,
            'link': link,
            'pubDate': kind_text(node, 'pubDate', 'published', 'updated', 'date'),
            'summary': kind_text(node, 'description', 'summary')[:text_max],
            'content': inhalt[:content_max],
            'categories': kategorien[:6],
            'image': bild,
            'publisherUrl': publisher,
        })
        if len(items) >= limit:
            break
    return items


def google_items(query):
    url = 'https://news.google.com/rss/search?q=' + urllib.parse.quote(query + ' when:7d') + '&hl=de&gl=DE&ceid=DE:de'
    items = parse_feed(get(url, tries=3, pause=10), 20)
    for item in items:
        item.pop('summary', None)
        item.pop('content', None)
        item.pop('categories', None)
        item.pop('image', None)
    return items


def quellen_aus_seite():
    try:
        with open(PAGE, encoding='utf-8') as f:
            seite = f.read()
    except OSError:
        return {}
    treffer = list(re.finditer(r"\bid:\s*'([a-z0-9_]+)'", seite))
    quellen = {}
    for i, m in enumerate(treffer):
        ende = treffer[i + 1].start() if i + 1 < len(treffer) else m.end() + 800
        block = seite[m.end():min(ende, m.end() + 800)]
        url = re.search(r"\burl:\s*'(https?://[^']+)'", block)
        if not url or "kind: 'gnews'" in block or m.group(1).startswith('gn_'):
            continue
        if re.search(r"\benabled:\s*false", block):
            continue
        quellen[m.group(1)] = url.group(1)
    return quellen


def main():
    try:
        with open(OUT, encoding='utf-8') as f:
            feeds = json.load(f)['feeds']
    except (OSError, ValueError, KeyError):
        feeds = {}
    ok = 0
    jetzt = lambda: int(time.time() * 1000)

    for place, query in PLACES.items():
        try:
            items = google_items(query)
            if items:
                feeds['gn_' + place] = {'ts': jetzt(), 'items': items}
                ok += 1
            print('Google', place, len(items))
        except Exception as error:
            print('Google', place, 'Fehler:', error)
        time.sleep(4)

    quellen = quellen_aus_seite()
    print(len(quellen), 'Portale aus index.html')
    for sid, url in quellen.items():
        try:
            items = parse_feed(get(url), 15)
            if items:
                feeds[sid] = {'ts': jetzt(), 'items': items}
                ok += 1
            print(sid, len(items))
        except Exception as error:
            print(sid, 'Fehler:', error)
        time.sleep(1)

    if ok == 0:
        raise SystemExit('Kein Feed geladen')

    daten = json.dumps({'feeds': feeds}, ensure_ascii=False)
    if len(daten) > 3000000:
        for eintrag in feeds.values():
            for item in eintrag.get('items', []):
                item.pop('content', None)
        daten = json.dumps({'feeds': feeds}, ensure_ascii=False)
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write(daten)
    print('Fertig:', ok, 'Feeds,', len(daten) // 1024, 'KB')


if __name__ == '__main__':
    main()
