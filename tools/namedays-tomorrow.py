#!/usr/bin/env python3
"""Εορτάζοντες μιας ημέρας (προεπιλογή: αύριο, ώρα Ελλάδος) από τα ιδιωτικά δεδομένα της εφαρμογής.

Ίδια λογική με το Εορτολόγιο (modules/namedays.js): ενεργά μέλη του Μητρώου (όχι διαγραμμένα / χωρίς επικοινωνία),
όνομα → εγγραφές εορτολογίου (σταθερή ημερομηνία, κινητή από το Πάσχα, κανόνες Αγ. Γεωργίου/Μάρκου).
Χρήση: python3 tools/namedays-tomorrow.py --data <nglg-grammateia-data>/data [--date YYYY-MM-DD]
Τυπώνει JSON: {"date": ..., "groups": [{"label", "count", "members": [{"name", "lodges"}]}], "total"}.
Δεν γράφει τίποτα· τα ονόματα μένουν στο τερματικό / στο email (ποτέ στο δημόσιο αποθετήριο).
"""
import argparse, json, re, unicodedata
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo


def fold(v):
    s = unicodedata.normalize('NFD', str(v or ''))
    return ''.join(c for c in s if not unicodedata.combining(c)).lower().replace('ς', 'σ').strip()


def nd_key(first):
    return fold(str(first or '').split(' ')[0].split('-')[0]) if first else ''


def orthodox_easter(y):
    a, b, c = y % 4, y % 7, y % 19
    d = (19 * c + 15) % 30
    e = (2 * a + 4 * b - d + 34) % 7
    mo, da = (d + e + 114) // 31, ((d + e + 114) % 31) + 1
    return date(y, mo, da) + timedelta(days=13)


def has_day(it):
    return bool(re.fullmatch(r'\d{2}-\d{2}', it.get('md') or '')) or re.fullmatch(r'-?\d+', str(it.get('easter') if it.get('easter') is not None else '')) is not None


def nameday_in(it, y):
    ea = it.get('easter')
    if ea is not None and ea != '' and re.fullmatch(r'-?\d+', str(ea)):
        return orthodox_easter(y) + timedelta(days=int(ea))
    md = it.get('md') or ''
    if not re.fullmatch(r'\d{2}-\d{2}', md):
        return None
    m, dd = map(int, md.split('-'))
    try:
        d = date(y, m, dd)
    except ValueError:
        return None
    E = orthodox_easter(y)
    if it.get('rule') == 'george' and d < E:
        return E + timedelta(days=1)
    if it.get('rule') == 'mark' and d < E:
        return E + timedelta(days=2)
    return d


def by_key(nds):
    main = {}
    for it in sorted(nds, key=lambda x: x.get('name_key') or ''):
        k = it.get('name_key')
        if k not in main or (not has_day(main[k]) and has_day(it)):
            main[k] = it
    out = {k: [it] for k, it in main.items() if has_day(it)}
    sig = lambda x: f"{x.get('md') or ''}|{x.get('easter') if x.get('easter') is not None else ''}|{x.get('rule') or ''}"
    for it in sorted(nds, key=lambda x: x.get('id') or 0):
        if not has_day(it) or fold(it.get('name')) != it.get('name_key'):
            continue
        lst = out.setdefault(it['name_key'], [])
        if not any(sig(x) == sig(it) for x in lst):
            lst.append(it)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--data', required=True)
    ap.add_argument('--date')
    a = ap.parse_args()
    target = date.fromisoformat(a.date) if a.date else (datetime.now(ZoneInfo('Europe/Athens')).date() + timedelta(days=1))
    D = Path(a.data)
    nds = json.loads((D / 'namedays.json').read_text(encoding='utf-8'))
    ms = json.loads((D / 'member_registry.json').read_text(encoding='utf-8'))
    mls = json.loads((D / 'member_lodges.json').read_text(encoding='utf-8'))
    lodges = {}
    for l in sorted(mls, key=lambda x: (x.get('seq') or 0, x.get('id') or 0)):
        if re.search('ΔΙΑΓΡΑΦ|ΜΕΤΕΣΘ', unicodedata.normalize('NFD', str(l.get('member_status') or '')).upper()):
            continue
        n = f"{l.get('lodge_name') or ''} {l.get('lodge_number') or ''}".strip()
        if n:
            lodges.setdefault(l.get('member_id'), []).append(n)
    idx = by_key(nds)
    groups = {}
    for m in ms:
        if m.get('active') == 0 or str(m.get('no_contact') or '0') == '1':
            continue
        for it in idx.get(nd_key(m.get('first_name')), []):
            if nameday_in(it, target.year) == target:
                lbl = it.get('official') or it.get('name') or ''
                groups.setdefault(lbl, []).append({'name': f"{m.get('surname') or ''} {m.get('first_name') or ''}".strip(), 'lodges': ', '.join(dict.fromkeys(lodges.get(m.get('id'), [])))})
    out = [{'label': k, 'count': len(v), 'members': sorted(v, key=lambda x: fold(x['name']))} for k, v in sorted(groups.items(), key=lambda kv: fold(kv[0]))]
    print(json.dumps({'date': target.isoformat(), 'groups': out, 'total': sum(g['count'] for g in out)}, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
