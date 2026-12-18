"""본선 MVP용 data.js 생성.

입력: 시뮬레이션/sim_data.json (예선 때 만든 을지로·신당 S-DoT 11월 4주 실측 증가분)
출력: 본선/mvp/data.js  (window.DATA = {...})

실행: python3 -I scripts/mvp_data.py   (프로젝트 루트에서)
"""
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "시뮬레이션" / "sim_data.json"
OUT = ROOT / "본선" / "mvp" / "data.js"

SLOT_KEYS = ["21-23", "23-01", "01-03", "03-05"]


def four_weeks(series):
    """null(수집 안 된 주) 뺀 앞 4주."""
    vals = [v for v in series if v is not None]
    return [round(v, 2) for v in vals[:4]]


def main():
    sim = json.loads(SRC.read_text(encoding="utf-8"))

    zones = {
        "euljiro": {
            "name": "을지로12길",
            "dong": "을지로동",
            "type": "연장형",
            "zoning": "일반상업지역",
            "price": 250,           # 원/SP, 기획안 4-3 (영업장 중앙값 67㎡)
            "baseSlots": SLOT_KEYS,  # 지금도 21~05시 옥외 운영
            "newSlot": "21-23",      # 새 야장(도로점용)은 21–23시만
            "newSPWeek": 480,
            "newDb": 0.6,
            "desc": "일반상업지역·야장 밀집. 01–05시는 11월에 이미 허용치를 넘었다. 새 야장은 21–23시만 판다.",
        },
        "sindang": {
            "name": "신당5동",
            "dong": "신당5동",
            "type": "확대형",
            "zoning": "제2종일반주거지역",
            "price": 340,           # 원/SP, 기획안 7-1 (영업장 중앙값 46㎡)
            "baseSlots": ["21-23"],  # 23시 이후 옥외영업 금지
            "newSlot": "23-01",
            "newSPWeek": 960,        # 20곳 × 12㎡ × 2시간 × 금·토 = 960 (연 49,920)
            "newDb": 2.0,
            "desc": "제2종일반주거, 지금은 23시 이후 옥외영업 금지. 11월 4주 내내 조용했다. 23–01시를 신규 예산으로 연다.",
        },
    }
    for k, z in zones.items():
        src = sim[k]
        z["weeks"] = src["weeks"][:4]
        z["inc"] = {s: four_weeks(src["inc"][s]) for s in SLOT_KEYS}

    data = {
        "source": "S-DoT 환경정보(서울 열린데이터광장) 2026.11.2~29 금·토 − 일~목 밤 평균, 팀 자체 분석",
        "slots": [
            {"k": "21-23", "lab": "21–23시", "lim": 3, "hours": 2},
            {"k": "23-01", "lab": "23–01시", "lim": 3, "hours": 2},
            {"k": "01-03", "lab": "01–03시", "lim": 2, "hours": 2},
            {"k": "03-05", "lab": "03–05시", "lim": 2, "hours": 2},
        ],
        # 을지로동 2026년 2분기 외식 추정매출(억 원): 21~24시 125.8, 00~06시 16.5 (기획안 4-4)
        "sales": {"h21_24": 125.8, "h00_06": 16.5},
        "zones": zones,
        # 시연용 가게: 골목마다 20곳, 기본은 슬롯마다 24㎡ × 2시간 = 48 SP
        "shopsPerZone": 20,
        "shopBaseArea": 24,
        "demoShops": {
            "A": {"zone": "euljiro", "name": "상인 A", "kind": "호프"},
            "B": {"zone": "euljiro", "name": "상인 B", "kind": "포차"},
            "C": {"zone": "sindang", "name": "상인 C", "kind": "고깃집"},
        },
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    body = json.dumps(data, ensure_ascii=False, indent=1)
    OUT.write_text(
        "// 자동 생성: python3 -I scripts/mvp_data.py — 직접 고치지 말 것\n"
        f"window.DATA = {body};\n",
        encoding="utf-8",
    )
    print("wrote", OUT, OUT.stat().st_size, "bytes")
    for k, z in zones.items():
        print(k, z["inc"])


if __name__ == "__main__":
    main()
