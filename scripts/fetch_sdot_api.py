"""S-DoT 환경정보(OA-15969) Open API 수집: 자치구 × 날짜.

사용법: python3 -I scripts/fetch_sdot_api.py 2026-11-02 2026-11-30 data/raw/sdot_api
저장: <out>/<날짜>.csv  (SN, MSRMT_HR, CGG, DONG, AVG_NIS, MAX_NIS, MIN_NIS) — 소음 열만 남김
API는 최근 약 1개월만 제공(2026.12.3 확인: 10.31~12.1).
"""
import csv, datetime, json, os, sys, time, urllib.request, urllib.error
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GU = ['Jongno-gu', 'Jung-gu', 'Yongsan-gu', 'Seongdong-gu', 'Gwangjin-gu', 'Dongdaemun-gu', 'Jungnang-gu',
      'Seongbuk-gu', 'Gangbuk-gu', 'Dobong-gu', 'Nowon-gu', 'Eunpyeong-gu', 'Seodaemun-gu', 'Mapo-gu',
      'Yangcheon-gu', 'Gangseo-gu', 'Guro-gu', 'Geumcheon-gu', 'Yeongdeungpo-gu', 'Dongjak-gu', 'Gwanak-gu',
      'Seocho-gu', 'Gangnam-gu', 'Songpa-gu', 'Gangdong-gu']
COLS = ['SN', 'MSRMT_HR', 'CGG', 'DONG', 'AVG_NIS', 'MAX_NIS', 'MIN_NIS']


def key():
    for line in (ROOT / '.env.local').read_text(encoding='utf-8').splitlines():
        if line.startswith('SEOUL_API_KEY='):
            return line.split('=', 1)[1].strip()
    sys.exit('인증키 없음 (.env.local)')


def get(k, s, e, gu, day):
    url = f'http://openapi.seoul.go.kr:8088/{k}/json/IotVdata017/{s}/{e}/{gu}/{day}'
    for a in range(4):
        try:
            return json.loads(urllib.request.urlopen(url, timeout=60).read().decode('utf-8'))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as ex:
            print(f'  재시도 {gu} {day} {s}: {str(ex).replace(k, "***")}', file=sys.stderr)
            time.sleep(2 * (a + 1))
    sys.exit(f'실패 {gu} {day}')


def main():
    d0, d1, out = sys.argv[1], sys.argv[2], Path(sys.argv[3])
    out.mkdir(parents=True, exist_ok=True)
    k = key()
    day = datetime.date.fromisoformat(d0)
    while day <= datetime.date.fromisoformat(d1):
        f = out / f'{day}.csv'
        if f.exists():
            day += datetime.timedelta(days=1); continue
        rows = []
        for gu in GU:
            s = 1
            while True:
                j = get(k, s, s + 999, gu, str(day))
                b = j.get('IotVdata017')
                if not b:
                    break
                rows += [{c: r.get(c, '') for c in COLS} for r in b.get('row', [])]
                if s + 999 >= int(b['list_total_count']):
                    break
                s += 1000
            time.sleep(0.1)
        with open(f, 'w', encoding='utf-8', newline='') as fo:
            w = csv.DictWriter(fo, fieldnames=COLS); w.writeheader(); w.writerows(rows)
        print(f'{day}: {len(rows):,}행, 센서 {len(set(r["SN"] for r in rows))}개', flush=True)
        day += datetime.timedelta(days=1)


if __name__ == '__main__':
    main()
