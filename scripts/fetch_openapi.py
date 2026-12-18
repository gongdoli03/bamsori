"""서울 열린데이터광장 Open API 수집기.

사용법:
  python3 -I scripts/fetch_openapi.py LOCALDATA_072404 data/raw/openapi/licenses
  python3 -I scripts/fetch_openapi.py LOCALDATA_072404 /tmp/x --sample   # 샘플키, 5건
  ... --keep OPNSFTEAMCODE=3010000   # 받은 뒤 이 조건에 맞는 행만 저장 (중구)

인증키는 프로젝트 루트의 .env.local (SEOUL_API_KEY=...) 또는 환경변수에서 읽는다.
키는 화면·파일 어디에도 출력하지 않는다.
한 번에 최대 1,000건(서울시 안내) → 1,000건씩 나눠 받는다.
"""
import json, os, sys, time, urllib.request, urllib.error
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGE = 1000


def load_key(sample):
    if sample:
        return "sample"
    key = os.environ.get("SEOUL_API_KEY", "").strip()
    env = ROOT / ".env.local"
    if not key and env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            if line.startswith("SEOUL_API_KEY="):
                key = line.split("=", 1)[1].strip().strip('"').strip("'")
    if not key:
        sys.exit("인증키 없음: 프로젝트 폴더의 .env.local 에 SEOUL_API_KEY=발급받은키 를 적어 주세요.")
    return key


def call(key, service, start, end):
    url = f"http://openapi.seoul.go.kr:8088/{key}/json/{service}/{start}/{end}/"
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                return json.loads(r.read().decode("utf-8"))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
            msg = str(e).replace(key, "***")
            print(f"  {start}-{end} 실패({attempt + 1}/4): {msg}", file=sys.stderr)
            time.sleep(2 * (attempt + 1))
    sys.exit(f"{start}-{end} 구간을 받지 못했습니다.")


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    sample = "--sample" in sys.argv
    keep = None
    for a in sys.argv[1:]:
        if a.startswith("--keep="):
            k, v = a[7:].split("=", 1)
            keep = (k, v)
    if "--keep" in sys.argv:
        k, v = sys.argv[sys.argv.index("--keep") + 1].split("=", 1)
        keep = (k, v)
        args.remove(f"{k}={v}")
    if len(args) != 2:
        sys.exit(__doc__)
    service, out = args
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    key = load_key(sample)

    first = call(key, service, 1, 5 if sample else PAGE)
    body = first.get(service)
    if body is None:  # 오류 응답은 {"RESULT": {...}} 형태
        sys.exit(f"API 오류: {json.dumps(first.get('RESULT', first), ensure_ascii=False)}")
    total = int(body["list_total_count"])
    print(f"{service}: 전체 {total:,}건 · 결과 {body['RESULT']['CODE']} {body['RESULT']['MESSAGE']}")

    def save(start, data):  # 받는 즉시 저장 → 메모리 절약, 끊겨도 이어받기 가능
        rows = data[service].get("row", [])
        if keep:
            rows = [r for r in rows if str(r.get(keep[0], "")) == keep[1]]
        (out / f"page_{start:07d}.json").write_text(
            json.dumps(rows, ensure_ascii=False), encoding="utf-8")
        return len(rows)

    n = save(1, first)
    if not sample:
        for start in range(PAGE + 1, total + 1, PAGE):
            f = out / f"page_{start:07d}.json"
            if f.exists():  # 이전 실행에서 받은 구간
                n += len(json.loads(f.read_text(encoding="utf-8")))
                continue
            end = min(start + PAGE - 1, total)
            n += save(start, call(key, service, start, end))
            if (start // PAGE) % 50 == 0:
                print(f"  {end:,}/{total:,} · 저장 {n:,}건")
            time.sleep(0.2)
    meta = {"service": service, "total": total, "rows_saved": n,
            "fetched_at": time.strftime("%Y-%m-%d %H:%M:%S"), "sample": sample,
            "keep": "=".join(keep) if keep else None}
    (out / "_meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"저장 {n:,}건 → {out}")


if __name__ == "__main__":
    main()
