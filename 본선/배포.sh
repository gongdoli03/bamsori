#!/bin/zsh
# 밤소리 예산 MVP → GitHub 공개 저장소 + Pages
#   처음·고친 뒤 모두:  ./배포.sh bamsori
# 필요: gh 로그인 (gh auth status). 저장소와 사이트는 누구나 볼 수 있게 공개됩니다.
# 주의: 12.19(토) 07:00 이후에는 다시 올리지 말 것 (실격).
set -euo pipefail
NAME="${1:?저장소 이름을 주세요. 예: ./배포.sh bamsori}"
HERE="${0:A:h}"
ROOT="${HERE:h}"
SRC="$HERE/mvp"
OUT="$HERE/배포본"
OWNER="$(gh api user -q .login)"
URL="https://$OWNER.github.io/$NAME/"

# 1) 올릴 파일만 새로 복사 (.git 은 남김)
mkdir -p "$OUT"
find "$OUT" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
for f in index.html style.css config.js data.js engine.js engine.test.html map_data.js qr.js net.js demo.js app.js \
         resident.html merchant.html resident.js merchant.js store.js easy.js easy.css; do
  cp "$SRC/$f" "$OUT/$f"
done
mkdir -p "$OUT/server" "$OUT/scripts" "$OUT/data"
cp "$HERE/공유판.py" "$OUT/server/공유판.py"
for f in "$ROOT"/scripts/*.py; do
  [[ "${f:t}" == make_hwpx.py ]] && continue
  cp "$f" "$OUT/scripts/"
done
cp "$ROOT/시뮬레이션/sim_data.json" "$OUT/data/sim_data.json"
cp "$HERE/배포_README.md" "$OUT/README.md"
printf '공유판_원장*.json\n*.tmp\n__pycache__/\n.env*\n.DS_Store\n' > "$OUT/.gitignore"
touch "$OUT/.nojekyll"

# 2) 비밀 검사: 인증키·.env 가 섞이면 멈춤
if grep -rIlE 'SEOUL_API_KEY=[A-Za-z0-9]' "$OUT" --exclude-dir=.git; then echo "인증키가 들어 있음 — 중단"; exit 1; fi
[[ -z "$(find "$OUT" -name '.env*' -not -path '*/.git/*' -not -name .gitignore)" ]] || { echo ".env 파일 있음 — 중단"; exit 1; }

[[ -z "${DRY:-}" ]] || { echo "DRY: 배포본만 만들고 멈춤"; exit 0; }

# 3) 커밋
cd "$OUT"
[[ -d .git ]] || git init -q -b main
git add -A
git -c user.name="반딧불이" -c user.email="$OWNER@users.noreply.github.com" commit -q -m "밤소리 예산 MVP $(date '+%Y-%m-%d %H:%M')" || echo "바뀐 파일 없음"

# 4) 저장소가 없으면 만들고, 있으면 올리기
if ! gh repo view "$OWNER/$NAME" >/dev/null 2>&1; then
  gh repo create "$NAME" --public --source=. --remote=origin --push --description "밤소리 예산 — 골목 밤 옥외영업 소음 예산 (2026 서울 야간경제 해커톤 · 팀 반딧불이)" --homepage "$URL"
  gh api -X POST "repos/$OWNER/$NAME/pages" -f "source[branch]=main" -f "source[path]=/" >/dev/null
else
  git remote get-url origin >/dev/null 2>&1 || git remote add origin "https://github.com/$OWNER/$NAME.git"
  git push -q -u origin main
fi

echo "사이트: $URL  (처음엔 1~2분 뒤 열립니다)"
echo "저장소: https://github.com/$OWNER/$NAME"
