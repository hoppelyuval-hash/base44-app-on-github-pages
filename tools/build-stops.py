"""Turns the Ministry of Transport's public stops.txt into the small file the app loads.
Usage: python3 build-stops.py path/to/stops.txt YYYY-MM-DD output.json"""
import csv, json, re, sys
src, date, out = sys.argv[1:4]
cities, idx, seen, rows = [], {}, {}, []
for r in csv.DictReader(open(src, encoding='utf-8-sig')):
    code = r['stop_code'].strip()
    if not code.isdigit() or (code in seen and r['location_type'] != '1'):
        continue
    d = r['stop_desc']
    m = re.search(r'רחוב:(.*?)עיר:(.*?)(?:רציף:|$)', d)
    street, city = (' '.join(x.split()) for x in m.groups()) if m else ('', '')
    if city not in idx:
        idx[city] = len(cities); cities.append(city)
    row = [int(code), ' '.join(r['stop_name'].replace("''", '"').split()), street.replace("''", '"'), idx[city],
           round(float(r['stop_lat']) * 1e5), round(float(r['stop_lon']) * 1e5)]
    if code in seen: rows[seen[code]] = row
    else: seen[code] = len(rows); rows.append(row)
json.dump({'date': date, 'cities': [c.replace("''", '"') for c in cities], 'stops': rows}, open(out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(rows), 'stops', len(cities), 'cities')
