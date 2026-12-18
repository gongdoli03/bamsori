"""Quick profile of S-DoT weekly CSVs: area types, noise missing rate, time format."""
import csv, sys, collections
files = sys.argv[1:]
types = collections.Counter(); sensors = set(); miss = 0; total = 0; minutes = collections.Counter()
for f in files:
    with open(f, encoding='cp949', newline='') as fh:
        r = csv.reader(fh)
        h = next(r)
        iS, iT, iA = h.index('시리얼'), h.index('측정시간'), h.index('지역')
        iN = h.index('소음 평균(dB)')
        for row in r:
            total += 1
            types[row[iA]] += 1
            sensors.add(row[iS])
            minutes[row[iT][-5:-3]] += 1
            if row[iN].strip() == '':
                miss += 1
print('rows', total, 'sensors', len(sensors), 'noise missing rate %.1f%%' % (100 * miss / total))
print('area types', types.most_common())
print('minute-of-hour stamps', minutes.most_common(5))
