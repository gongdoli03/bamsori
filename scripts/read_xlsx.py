"""Minimal stdlib xlsx reader: prints first sheet rows as lists."""
import sys, zipfile, re
import xml.etree.ElementTree as ET
NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}

def read_rows(path, sheet=None):
    """sheet: e.g. 'xl/worksheets/sheet4.xml' (default: first sheet)."""
    z = zipfile.ZipFile(path)
    shared = []
    if 'xl/sharedStrings.xml' in z.namelist():
        root = ET.fromstring(z.read('xl/sharedStrings.xml'))
        for si in root.findall('m:si', NS):
            shared.append(''.join(t.text or '' for t in si.iter('{%s}t' % NS['m'])))
    sheet = sheet or sorted(n for n in z.namelist() if n.startswith('xl/worksheets/sheet'))[0]
    root = ET.fromstring(z.read(sheet))
    rows = []
    for r in root.iter('{%s}row' % NS['m']):
        row = {}
        for c in r.findall('m:c', NS):
            col = re.match(r'[A-Z]+', c.get('r')).group()
            v = c.find('m:v', NS)
            t = c.get('t')
            if t == 'inlineStr':
                val = ''.join(x.text or '' for x in c.iter('{%s}t' % NS['m']))
            elif v is None:
                val = ''
            elif t == 's':
                val = shared[int(v.text)]
            else:
                val = v.text
            row[col] = val
        rows.append(row)
    cols = sorted({k for r in rows for k in r}, key=lambda s: (len(s), s))
    return [[r.get(c, '') for c in cols] for r in rows]

if __name__ == '__main__':
    rows = read_rows(sys.argv[1])
    n = int(sys.argv[2]) if len(sys.argv) > 2 else 5
    print(len(rows), 'rows')
    for r in rows[:n]:
        print(r)
