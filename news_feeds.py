import json
import os
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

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
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'news.json')


def fetch(query):
    url = 'https://news.google.com/rss/search?q=' + urllib.parse.quote(query + ' when:7d') + '&hl=de&gl=DE&ceid=DE:de'
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0', 'Cookie': 'CONSENT=YES+; SOCS=CAI'})
    with urllib.request.urlopen(req, timeout=30) as res:
        root = ET.fromstring(res.read())
    items = []
    for node in root.iter('item'):
        source = node.find('source')
        items.append({
            'title': node.findtext('title', ''),
            'link': node.findtext('link', ''),
            'pubDate': node.findtext('pubDate', ''),
            'publisherUrl': source.get('url', '') if source is not None else '',
        })
    return items[:20]


def main():
    try:
        with open(OUT, encoding='utf-8') as f:
            feeds = json.load(f)['feeds']
    except (OSError, ValueError, KeyError):
        feeds = {}
    ok = 0
    for place, query in PLACES.items():
        try:
            items = fetch(query)
            if items:
                feeds['gn_' + place] = {'ts': int(time.time() * 1000), 'items': items}
                ok += 1
            print(place, len(items))
        except Exception as error:
            print(place, 'Fehler:', error)
        time.sleep(5)
    if ok == 0:
        raise SystemExit('Kein Feed geladen')
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump({'feeds': feeds}, f, ensure_ascii=False)


if __name__ == '__main__':
    main()
