/* 밤소리 예산 — 발표용 시연 모드
 * 장면 9개, 장면마다 단계가 있고 → / Space 로 넘긴다. ← 뒤로, N 발표 메모, F 전체 화면.
 * 숫자는 모두 engine.js가 그 자리에서 계산한 값 (체험용 원장과는 따로, 매번 같은 결과). */
(function () {
  'use strict';
  const E = window.Engine, D = JSON.parse(JSON.stringify(window.DATA)), M = window.MAPDATA;
  // 기존 발표 시나리오의 가정은 실제 체험용 원장과 분리한다.
  Object.assign(D.zones.euljiro, {newSlot:'21-23', newSPWeek:480});
  Object.assign(D.zones.sindang, {baseSlots:['21-23'], newSlot:'23-01', newSPWeek:960, maxArea:{}});
  const won = (v) => Math.round(v).toLocaleString('ko-KR') + '원';
  const man = (v) => '약 ' + (Math.round(v / 1e5) * 10).toLocaleString('ko-KR') + '만 원';   // 10만 원 단위
  const sg = (v) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1);
  const pct = (v) => (v * 100).toFixed(1) + '%';
  const css = (n) => getComputedStyle(document.body).getPropertyValue(n).trim();
  const cut = (m) => Math.round((1 - m) * 100) + '% 축소';                       // ×0.8 → "20% 축소"
  const m2 = (a) => (Math.round(a * 10) / 10).toLocaleString('ko-KR') + '㎡';      // 2시간 시간대의 야외 면적
  const why = (o) => ({ ALREADY_FILLED: '이미 팔린 자리라 막힘', STALE: '이미 팔린 자리라 막힘', OVER_BUDGET: '쓸 수 있는 자리보다 넓어서 막힘', HOLD_LIMIT: '한 가게 최대 보유량(30%) 초과로 막힘' }[o.error] || o.msg);

  // ── 엔진으로 미리 계산 (장면마다 같은 결과) ─────────────────
  const R = (st, a) => E.reduce(D, st, a);
  const S0 = E.createState(D);
  const sA = R(S0, { type: 'REGISTER', shop: 'A', slot: '21-23', area: 12 });
  const L1 = sA.result.listing;
  const sB = R(sA.state, { type: 'BUY', buyer: 'B', listing: L1.id, version: L1.version });
  const sRace = R(sB.state, { type: 'BUY', buyer: 'euljiro-03', listing: L1.id, version: L1.version });
  const sOver = R(sB.state, { type: 'REGISTER', shop: 'B', slot: '21-23', area: 40 });
  const TR = sB.result.trade.split;
  const sWeek = R(sB.state, { type: 'CLOSE_WEEK', inc: {} });
  const EV = E.zoneView(D, sWeek.state, 'euljiro');
  const SV0 = E.zoneView(D, S0, 'sindang');
  const sNew = R(S0, { type: 'LIST_NEW', zone: 'sindang', slot: '23-01', sp: 24 });
  const sC = R(sNew.state, { type: 'BUY', buyer: 'C', listing: sNew.result.listing.id });
  const NS = sC.result.trade.split;
  const LV1 = {}, LV2 = {};
  EV.forEach((v) => { LV1[v.k] = v.level; LV2[v.k] = v.level ? 2 : 0; });
  const CMP = E.compare(LV1, D.sales);
  const IMP2 = E.impact(LV2, D.sales);
  const SIM_LOUD = E.simulateWeeks(D.zones.sindang, D.slots, D.sales, 'bam', { loud: true, noisyWeeks: [4, 5] });
  const SIM_FREE = E.simulateWeeks(D.zones.sindang, D.slots, D.sales, 'free', { loud: true, noisyWeeks: [4, 5] });
  const PRE = D.zones.sindang.inc['23-01'].length;
  const NEW_YEAR = E.splitNew(D.zones.sindang.newSPWeek * 52, D.zones.sindang.price);
  const med = (zk, k) => E.median(D.zones[zk].inc[k]);

  // 골목 하룻밤: 첫 주 판정이 끝난 시범 2주 금요일 밤 (23–05시 ×0.8)
  const AL = (() => {
    const W0 = sWeek.state;
    const a1 = R(W0, { type: 'REGISTER', shop: 'A', slot: '21-23', area: 12 });
    const a2 = R(a1.state, { type: 'BUY', buyer: 'B', listing: a1.result.listing.id, version: a1.result.listing.version });
    const a3 = R(a2.state, { type: 'REGISTER', shop: 'B', slot: '21-23', area: 36 });
    const N = a3.state;
    const ids = Object.keys(N.shops).filter((id) => N.shops[id].zone === 'euljiro');
    const P7 = 'euljiro-07', reg7 = N.shops[P7].reg['01-03'];
    const obs7 = Math.ceil((reg7 + 10) / 2) * 2;
    const received = R(N, { type: 'REPORT', resident: 'r-demo', shop: P7, slot: '01-03', photo: true });
    const rp = R(received.state, { type: 'REVIEW_REPORT', id: received.result.report.id, confirmed: true });
    const nextNight = R(rp.state, { type: 'END_NIGHT' }).state;
    const pen7 = E.usable(nextNight, nextNight.shops[P7], '01-03') / 2;
    const area = (k) => ids.map((id) => N.shops[id].reg[k]);
    const tot = (k) => area(k).reduce((x, y) => x + y, 0);
    const base = D.shopBaseArea;
    const lvl = {}; EV.forEach((v) => { lvl[v.k] = v; });
    const ok = a1.ok && a2.ok && a3.ok && rp.ok && rp.result.report.confirmed;
    const T = {}; D.slots.forEach((sl) => { T[sl.k] = tot(sl.k); });
    const spBam = D.slots.reduce((x, sl) => x + T[sl.k] * sl.hours, 0);
    const spBan = T['21-23'] * 2;
    return { ok, ids, N, P7, reg7, obs7, pen7, area, T, base, lvl, spBam, spBan, i7: ids.indexOf(P7) };
  })();

  // 주민 기금 (신당5동 확대형): 한 주 신규 예산 → 60/30/10, 시범 8주(시끄러운 가정), 1년, 투표
  const FD = (() => {
    const z = D.zones.sindang;
    const wk = E.splitNew(z.newSPWeek, z.price);                    // 금·토 23–01시 한 주 (960 SP)
    const pilot = SIM_LOUD.slice(PRE).map((w, i) => {
      const open = w.newOn['23-01'], nw = open ? wk.resident : 0;
      return { n: i + 1, open, res: w.fund.resident, nw, tr: w.fund.resident - nw, inc: w.inc['23-01'] };
    });
    const sum = (a) => a.reduce((x, y) => x + y, 0);
    const HH = 300;                                                  // 시범 골목 주변 가구 (기획안 가정)
    const perMonth = Math.round(NEW_YEAR.resident / HH / 12 / 100) * 100;
    // 투표 예시: 엔진 VOTE로 집계 (시연용 가상 주민)
    const EX = { window: 7, sleep: 4, clean: 3 };
    let s = S0, n = 0;
    Object.keys(EX).forEach((k) => { for (let j = 0; j < EX[k]; j++) s = R(s, { type: 'VOTE', zone: 'sindang', resident: `d-${++n}`, option: k }).state; });
    const tal = E.tally(s, 'sindang');
    const top = E.VOTE_OPTIONS.reduce((a, o) => (tal[o.k] > tal[a.k] ? o : a), E.VOTE_OPTIONS[0]);
    return {
      wk, pilot, HH, perMonth, tal, top, votes: n,
      pilotRes: sum(pilot.map((p) => p.res)), openN: pilot.filter((p) => p.open).length,
      lostRes: sum(pilot.filter((p) => !p.open).map(() => wk.resident)),
    };
  })();

  // ── 공통 조각 ─────────────────────────────────────────────
  function slotBars(zk, hi) {
    const vals = D.slots.map((s) => ({ s, v: med(zk, s.k) }));
    const top = Math.max(10, ...vals.map((x) => x.v)) + 1, lo = Math.min(-1.5, ...vals.map((x) => x.v));
    const y = (v) => (1 - (v - lo) / (top - lo)) * 100;
    return `<div class="dm-bars">${vals.map(({ s, v }) => {
      const over = v > s.lim, show = hi && over;
      return `<div class="dm-bar ${show ? 'over' : ''}">
        <div class="col"><span class="lim" style="top:${y(s.lim)}%"><em>기준 +${s.lim}</em></span>
          <span class="zero" style="top:${y(0)}%"></span>
          <i style="top:${Math.min(y(v), y(0))}%;height:${Math.abs(y(v) - y(0))}%"></i>
          <b style="top:calc(${y(Math.max(v, 0))}% - 1.7em)">${sg(v)}dB</b></div>
        <div class="cap">${s.lab}</div></div>`;
    }).join('')}</div>`;
  }

  // 옥외 면적 타일: 4㎡ 한 칸
  function tiles(area, state) {
    const n = Math.round(area / 4);
    return `<div class="dm-tiles">${Array.from({ length: n }, (_, i) => `<i class="${state && state[i] ? state[i] : ''}"></i>`).join('')}</div>`;
  }

  function splitBlock(parts, total, animate) {
    return `<div class="dm-split">${parts.map((p) => `<div class="${p.cls || ''}">
        <span>${p.lab}</span><b>${typeof p.v === 'number' ? won(p.v) : p.v}</b>
        <i data-w="${typeof p.v === 'number' ? Math.max(2, p.v / total * 100) : 0}" style="width:${animate ? 0 : (typeof p.v === 'number' ? p.v / total * 100 : 0)}%"></i></div>`).join('')}</div>`;
  }

  // ── 골목 하룻밤 ───────────────────────────────────────────
  // step → { slot, ban, clock, areas[], over7 }
  const AL_STEPS = [
    { k: '21-23', clock: '21:00' }, { k: '23-01', clock: '23:00', ban: true }, { k: '23-01', clock: '23:00' },
    { k: '01-03', clock: '01:00' }, { k: '01-03', clock: '01:00', ovf: true }, { k: '01-03', clock: '01:00', pen: true },
  ];
  function alAreas(st) {
    const c = AL_STEPS[st];
    const a = c.ban ? AL.ids.map(() => 0) : AL.area(c.k);
    if (c.pen) a[AL.i7] = AL.pen7;
    return a;
  }
  function alley(st) {
    const c = AL_STEPS[st], sl = D.slots.find((x) => x.k === c.k), v = AL.lvl[c.k];
    const now = alAreas(st), prev = st > 0 ? alAreas(st - 1) : now;
    const MAX = 40, H = 96;                                  // 40㎡ = 96px
    const px = (a) => (Math.min(a, MAX) / MAX * H).toFixed(1) + 'px';
    const m = med('euljiro', c.k), over = m > sl.lim;
    const shop = (id, i) => {
      const s = AL.N.shops[id];
      const lab = s.demo ? s.name.replace('상인 ', '') : String(i + 1);
      const is7 = i === AL.i7, ovf = c.ovf && is7, hit = (c.ovf || c.pen) && is7;
      return `<div class="al-shop ${hit ? 'hit' : ''} ${s.demo ? 'demo' : ''}">
        <div class="bd ${c.ban ? '' : 'lit'}"><b>${lab}</b></div>
        <div class="od">
          <i class="gh" style="height:${px(AL.base)}"></i>
          <i class="st" style="height:${px(prev[i])}" data-h="${px(now[i])}"></i>
          ${ovf ? `<i class="ov" style="height:${px(AL.obs7)}"></i>` : ''}
          ${hit ? `<span class="pin">${c.pen ? '20%↓' : '신고'}</span>` : ''}
        </div></div>`;
    };
    const half = AL.ids.length / 2;
    const row = (from) => AL.ids.slice(from, from + half).map((id, j) => shop(id, from + j)).join('');
    const total = now.reduce((x, y) => x + y, 0);
    const G = 12, gw = Math.max(0, Math.min(100, m / G * 100));
    const verdict = c.ban ? '<b class="hot">소음과 상관없이 23시에 전부 걷음</b>'
      : over ? `<b class="hot">기준 초과 → 이번 주 이 시간만 ${cut(v.mult)}</b>` : '<b class="fly">기준 안 → 그대로</b>';
    // 아래 줄: 하룻밤 옥외 면적 (지금 규제 vs 밤소리 예산), 지나온 시간대만
    const reach = { 0: 1, 1: 2, 2: 2, 3: 3, 4: 3, 5: 4 }[st];
    const tl = D.slots.map((x, i) => {
      const ban = x.k === '21-23' ? AL.T[x.k] : 0, bam = AL.T[x.k];
      const show = i < reach, showBam = show && !(st === 1 && i === 1);
      return `<div class="al-tc ${x.k === c.k ? 'cur' : ''}"><span class="t">${x.lab}</span>
        <div class="b ban"><i style="width:${show ? ban / 480 * 100 : 0}%"></i><em>${show ? m2(ban) : ''}</em></div>
        <div class="b bam"><i style="width:${showBam ? bam / 480 * 100 : 0}%"></i><em>${showBam ? m2(bam) : ''}</em></div></div>`;
    }).join('');
    return `<div class="al ${c.ban ? 'ban' : ''} ${over && !c.ban ? 'loud' : ''} ${!c.ban && v.level ? 'cut' : ''}">
      <div class="al-top">
        <div class="al-clock num">${c.clock}</div>
        <div class="al-mode ${c.ban ? 'ban' : ''}">${c.ban ? '지금 규제 · 23시 이후 야외 영업 금지' : '밤소리 예산 · 시범 2주 금요일'}</div>
        <div class="al-g"><div class="al-gl"><span>소음 센서 4주 기록 <b class="num ${over ? 'hot' : ''}">${sg(m)}dB</b></span><span>기준 +${sl.lim}</span></div>
          <div class="al-gb"><i class="${over ? 'over' : ''}" style="width:${gw}%"></i><em style="left:${sl.lim / G * 100}%"></em></div>
          <div class="al-gv">${verdict}</div></div>
      </div>
      <div class="al-st">
        <div class="al-row top">${row(0)}</div>
        <div class="al-road"><span>을지로12길 · 야외 ${m2(total)} · 가게 ${now.filter((a) => a > 0).length}곳</span></div>
        <div class="al-row bot">${row(half)}</div>
      </div>
      <div class="al-tl"><div class="al-tk"><span></span><span class="ban">지금 규제</span><span class="bam">밤소리 예산</span></div>${tl}</div>
      <div class="al-leg"><span><i class="l-st"></i>오늘 밤 야외 자리</span><span><i class="l-gh"></i>첫날 기준 ${m2(AL.base)}</span>${c.ovf ? '<span><i class="l-ov"></i>등록보다 더 펼친 자리</span>' : ''}</div>
    </div>`;
  }

  // ── 주민 기금 ────────────────────────────────────────────
  function fundFlow() {
    const w = FD.wk;
    const T = [
      { cls: 'res', lab: '주민 기금 60%', v: w.resident, sub: '용처는 주민 투표', sw: 30 },
      { cls: 'mg', lab: '관리비 30%', v: w.mgmt, sub: '골목 청소·마감 분산·신고 확인', sw: 15 },
      { cls: 'pf', lab: '운영비 10%', v: w.platform, sub: '기록·센서 판정 운영', sw: 5 },
    ];
    const ys = [50, 150, 250];
    const path = (y) => `M0 150 C55 150 45 ${y} 100 ${y}`;
    return `<div class="fd-flow">
      <div class="fd-src"><span>신당5동 새 야장 · 한 주</span><b class="num">${won(w.total)}</b>
        <em>가게 20곳 × 12㎡ × 밤 11시~새벽 1시 × 금·토</em>
        <small>판매: 상생협의체 (상인회·주민 대표 동수)</small></div>
      <svg class="fd-pipes" viewBox="0 0 100 300" preserveAspectRatio="none" aria-hidden="true">
        ${T.map((t, i) => `<path class="bg ${t.cls}" d="${path(ys[i])}" style="stroke-width:${t.sw}px"/>
          <path class="mv ${t.cls}" d="${path(ys[i])}" style="stroke-width:${Math.max(3, t.sw * 0.45)}px;animation-duration:${1.1 + i * 0.35}s"/>`).join('')}
      </svg>
      <div class="fd-dst">${T.map((t) => `<div class="${t.cls}"><span>${t.lab}</span><b class="num">${won(t.v)}</b><em>${t.sub}</em></div>`).join('')}</div>
    </div>`;
  }

  function fundWeeks() {
    const P = FD.pilot, top = Math.max(...P.map((p) => Math.max(p.res, p.tr + FD.wk.resident)));
    const H = 190, px = (v) => (v / top * H).toFixed(1) + 'px';
    return `<div class="fd-wk">${P.map((p) => `<div class="fd-c ${p.open ? 'open' : 'shut'}">
        <div class="fd-b" style="height:${H}px">
          ${p.open ? '' : `<i class="lost" style="height:${px(p.tr + FD.wk.resident)}"><em>판매 멈춤</em></i>`}
          <i class="tr" style="height:${px(p.tr)}"></i>
          <i class="nw" style="height:0;bottom:${px(p.tr)}" data-h="${px(p.nw)}"></i>
          <b class="num">${Math.round(p.res / 1e3).toLocaleString('ko-KR')}천</b>
        </div>
        <span class="wk">${p.n}주 · ${p.open ? '열림' : '닫힘'}</span>
        <small class="${p.inc > 3 ? 'hot' : ''}">${sg(p.inc)}dB</small></div>`).join('')}</div>
      <div class="fd-sum">
        <div class="us"><span>밤소리 예산 · 시범 8주 주민 기금</span><b class="num fly">${won(FD.pilotRes)}</b><em>${FD.openN}주 열림 · 닫힌 주는 새 야장 몫 0원</em></div>
        <div><span>조건 없는 완화</span><b class="num">0원</b><em>시끄러워도 계속 열지만 주민 몫 없음</em></div>
      </div>
      <div class="al-leg"><span><i class="l-st"></i>새로 연 자리 판매 60%</span><span><i class="l-tr"></i>가게 간 거래 15%</span><span><i class="l-lost"></i>시끄러워 판매가 멈춘 몫</span></div>`;
  }

  function fundPool() {
    const COLS = 25, n = FD.HH, near = COLS * 2;
    const grid = (pool) => `<div class="fd-hh ${pool ? 'pool' : 'split'}"><div class="road">골목</div>
      <div class="dots">${Array.from({ length: n }, (_, i) => `<i class="${pool && i < near ? 'on' : ''}" ${pool && i < near ? `style="animation-delay:${300 + (i % COLS) * 25}ms"` : ''}></i>`).join('')}</div></div>`;
    return `<div class="fd-year"><span>1년 (금·토 52주) 열면</span><b class="num">신규 자리 판매 ${man(NEW_YEAR.total).replace('약 ', '')}</b><i>→</i><b class="num fly">주민 기금 ${man(NEW_YEAR.resident).replace('약 ', '')}</b></div>
      <div class="fd-pool">
        <div class="fd-card"><h4>똑같이 나누면</h4>${grid(false)}<p><b class="num">${FD.HH}가구 × 월 ${FD.perMonth.toLocaleString('ko-KR')}원</b><span>체감하기 어렵다</span></p></div>
        <div class="fd-card us"><h4>모아서 쓰면</h4>${grid(true)}<p><b class="fly">골목에 붙은 가구부터</b><span>방음창 · 수면 지원 (소음은 200~600m 밖이면 1dB 이하)</span></p></div>
      </div>`;
  }

  function fundVote() {
    const max = Math.max(...Object.values(FD.tal));
    return `<div class="fd-vote">${E.VOTE_OPTIONS.map((o) => {
      const v = FD.tal[o.k], win = o.k === FD.top.k;
      return `<div class="fd-opt ${win ? 'win' : ''}"><span>${o.lab}</span>
        <div class="bar"><i style="width:0" data-wd="${(v / max * 100).toFixed(1)}%"></i></div><b class="num">${v}표</b></div>`;
    }).join('')}</div>
      <div class="fd-to"><span>올해 주민 기금 ${man(NEW_YEAR.resident)}</span><i>→</i><b class="fly">${FD.top.lab}</b></div>
      <p class="fd-how">거주 인증한 주민 1인 1표 · 마음이 바뀌면 다시 투표 · 집계는 모두에게 공개 · 주민 앱에서 직접 투표</p>`;
  }

  // ── 지도 (장면 1) ─────────────────────────────────────────
  function drawMap(cv, mode) {
    const r = cv.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    const W = r.width, H = r.height;
    if (!W || !H) return;
    cv.width = W * d; cv.height = H * d;
    const ctx = cv.getContext('2d');
    ctx.setTransform(d, 0, 0, d, 0, 0);
    const xs = M.sensors.map((s) => s[0]), ys = M.sensors.map((s) => s[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const k = Math.min((W - 30) / (x1 - x0), (H - 30) / (y1 - y0));
    const P = (x, y) => [W / 2 + (x - (x0 + x1) / 2) * k, H / 2 - (y - (y0 + y1) / 2) * k];
    const G = M.G;
    for (const [gx, gy, c] of M.grid) {
      const [x, y] = P(gx * G, (gy + 1) * G), s = G * k;
      ctx.fillStyle = `rgba(255,207,98,${Math.min(0.45, 0.04 + Math.log10(c + 1) * 0.12)})`;
      ctx.fillRect(x, y, Math.max(1, s - 0.3), Math.max(1, s - 0.3));
    }
    const hot = css('--hot'), fly = css('--fly'), cool = css('--cool');
    for (const s of M.sensors) {
      const [px, py] = P(s[0], s[1]);
      if (mode === 2) {
        ctx.fillStyle = s[4] ? fly : 'rgba(109,122,166,.35)';
        ctx.beginPath(); ctx.arc(px, py, s[4] ? 4.5 : 2, 0, 7); ctx.fill();
        continue;
      }
      if (mode === 1 && s[3]) continue;
      ctx.fillStyle = mode === 1 ? 'rgba(109,122,166,.5)' : (s[2] > 2 ? hot : s[2] > 0 ? cool : 'rgba(109,122,166,.7)');
      ctx.beginPath(); ctx.arc(px, py, 2.3, 0, 7); ctx.fill();
    }
    if (mode === 1) {
      for (const s of M.sensors) {
        if (!s[3]) continue;
        const [px, py] = P(s[0], s[1]);
        ctx.fillStyle = hot; ctx.beginPath(); ctx.arc(px, py, 5.5, 0, 7); ctx.fill();
        ctx.strokeStyle = hot; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(px, py, 12, 0, 7); ctx.stroke();
      }
    }
    ctx.font = '600 14px "Apple SD Gothic Neo","Malgun Gothic",sans-serif';
    for (const [zk, lab] of [['euljiro', '을지로12길'], ['sindang', '신당5동']]) {
      const c = M.pilot[zk];
      if (!c || c.x === undefined) continue;
      const [px, py] = P(c.x, c.y);
      ctx.strokeStyle = '#f3f1ea'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(px, py, 8, 0, 7); ctx.stroke();
      ctx.fillStyle = '#f3f1ea'; ctx.textAlign = zk === 'sindang' ? 'left' : 'right';
      ctx.fillText(lab, px + (zk === 'sindang' ? 12 : -12), py + (zk === 'sindang' ? 14 : -8));
    }
  }

  // ── 장면 ─────────────────────────────────────────────────
  const SCENES = [
    {
      id: 'seoul', kicker: '문제', steps: 3,
      head: ['서울의 밤, 같은 골목에 매출과 잠이 있다', '시끄러운 곳은 골목 몇 곳뿐이다', '그런데 조용한 동네도 똑같이 막혀 있다'],
      text: [
        `서울 외식업 매출의 <b>20.9%</b>가 21시~새벽 6시에 나온다. 2025년 서울 사업장 소음 민원은 <b>7,003건</b>, 하루 19건꼴이다.`,
        `S-DoT 센서 850개의 11월 4주를 보면 주말 밤 소음이 반복해서 오른 곳은 <b class="hot">13곳(1.5%)</b>뿐이고 주변 200~600m는 1dB 이하다. 문제는 도시가 아니라 <b>골목 단위</b>다.`,
        `4주 내내 조용한 <b class="fly">63개 동</b>도 "23시 이후 야외 영업 일괄 금지" 같은 규제에 똑같이 막힌다. 이 동네들의 자정 이후 음식점 매출만 분기 <b>556억 원</b>이다.`,
      ],
      notes: ['밤 매출과 주민 잠이 부딪친다는 문제 제기. 숫자 두 개만.', '빨간 점 13개를 가리키며: 시끄러운 곳은 이렇게 몇 곳이다.', '노란 점: 조용한데도 막힌 곳. 규제가 골목 사정을 못 본다.'],
      visual: (st) => `<canvas class="dm-map" data-mode="${st}" aria-label="서울 S-DoT 센서 850개 지도"></canvas>
        <div class="dm-legend">${st === 0 ? '<span><i style="background:var(--hot)"></i>주말 +2dB 초과</span><span><i style="background:var(--cool)"></i>0~2dB</span><span><i style="background:var(--fly);opacity:.6"></i>가게 밀도</span>'
          : st === 1 ? '<span><i style="background:var(--hot)"></i>4주 중 2주 이상 반복 상승 13곳</span>' : '<span><i style="background:var(--fly)"></i>조용한 63동의 센서</span>'}</div>`,
    },
    {
      id: 'night', kicker: '을지로12길 · 금요일 밤', steps: 2,
      head: ['01–03시, 평일보다 +9.2dB', '23시 이후를 다 막으면 매출 41%가 사라진다'],
      text: [
        `같은 센서로 잰 <b>주말 밤이 평일 밤보다 얼마나 시끄러운지</b>다. 차 소리와 센서 오차는 빠지고 가게·인파가 더한 소음만 남는다. 11월 4주 기록.`,
        `기준을 넘는 건 <b class="hot">밤 11시~새벽 5시</b>뿐이고 밤 9시~11시는 괜찮다. 그런데 지금 규제는 시간대를 가리지 않고 23시 이후를 통째로 막는다 → 을지로동 밤 외식 매출의 <b class="hot">${pct(CMP.banAll)}</b>.`,
      ],
      notes: ['막대가 기준선 넘는 곳만 보면 된다. 새벽 1시~3시가 압도적.', '일괄 금지의 비용을 숫자로. 다음 장면에서 대안.'],
      visual: (st) => slotBars('euljiro', st >= 1) + `<p class="dm-src">S-DoT 2026.11.2~29 금·토 − 일~목 밤 평균, 4주 중앙값 · 기준 밤 9시~새벽 1시 +3dB, 새벽 1시~5시 +2dB</p>`,
    },
    {
      id: 'rule', kicker: '해법', steps: 3,
      head: ['골목마다 시간대별 야외 자리 총량을 정한다', '남는 자리는 팔고, 15%는 주민에게', '시끄러우면 그 시간만 20% 줄인다'],
      text: [
        `골목마다, 2시간마다 펼 수 있는 야외 자리 총량을 정한다. <b>단위는 야외 면적 1㎡ × 1시간(1 SP).</b> 첫날은 지금 펴는 만큼 그대로라 아무도 손해 보지 않는다.`,
        `일찍 닫는 가게가 남는 자리를 더 펴려는 가게에 판다. 거래액의 <b class="fly">15%</b>는 주민이 용처를 정하는 골목 기금으로 간다.`,
        `센서가 심판이다. 최근 4주 기록의 <b>가운데 값</b>이 기준을 넘으면 다음 주 <b class="hot">그 시간 자리만 20% 축소</b>, 새 자리도 팔지 않는다. 조용해지면 한 단계씩 돌아온다.`,
      ],
      notes: ['규칙은 세 줄이 전부. 첫날 그대로라는 점 강조(상인 반발 없음).', '거래 = 상인 이익 + 주민 몫.', '4주 중 가운데 값(중앙값)이라 한 주 튄 축제·센서 오류는 안 걸리고 반복되면 걸린다.'],
      visual: (st) => `<div class="dm-rules">${[
        ['①', '첫날은 지금 그대로', '골목마다 2시간 단위로 야외 자리 총량'],
        ['②', '남는 자리는 팔고 15%는 주민 기금', '판매 가게 70% · 주민 15% · 관리비 10% · 운영비 5%'],
        ['③', '시끄러우면 그 시간만 20% 축소', '4주 기록이 기준을 넘으면 다음 주 그 시간만, 최대 두 단계'],
      ].map((c, i) => `<div class="dm-rule ${i <= st ? 'on' : ''}"><b>${c[0]}</b><div><strong>${c[1]}</strong><span>${c[2]}</span></div></div>`).join('')}</div>`,
    },
    {
      id: 'alley', kicker: '골목 하룻밤 · 을지로12길', steps: 6,
      head: ['금요일 21시, 을지로12길 가게 20곳', '23시, 지금 규제라면 골목이 통째로 꺼진다', '23시, 밤소리 예산이면 20%만 줄인다',
        '01시, 가장 시끄러운 시간', `01시, 가게 7이 등록보다 넓게 폈다`, '벌은 그 가게만 받는다'],
      text: [
        `칸 하나가 가게 하나, 앞의 노란 면이 그 시간 야외 영업 면적이다. 밤 9시~11시는 소음 <b>${sg(med('euljiro', '21-23'))}dB</b>로 기준 안이라 그대로. 일찍 접는 A의 자리를 B가 사서 넓게 폈다.`,
        `23시 이후 야외 영업 일괄 금지. 소음이 얼마든 20곳 모두 야장을 걷는다 → 을지로동 밤 외식 매출의 <b class="hot">${pct(CMP.banAll)}</b>가 영향을 받는다.`,
        `밤 11시~새벽 1시는 소음 <b class="hot">${sg(med('euljiro', '23-01'))}dB</b>로 기준(+3)을 넘었다. 그래서 이번 주 이 시간 자리만 20% 축소 → 골목 야외 면적 <b>${m2(AL.T['21-23'])} → ${m2(AL.T['23-01'])}</b>. 가게는 계속 열고 점선과의 차이만큼만 걷는다.`,
        `${sg(med('euljiro', '01-03'))}dB, 기준(+2)을 크게 넘는다. 역시 20% 축소이고, 넘는 주가 이어지면 한 단계 더(처음보다 36% 축소). 줄어든 자리는 그 시간에 영업한 가게에서 고르게 뺀다.`,
        `등록은 <b>${m2(AL.reg7)}</b>인데 현장 확인 결과는 <b class="hot">${m2(AL.obs7)}</b>. 주민은 가게와 시간대, 사유만 골라 신고한다(하루 3회). 자치구가 위반 여부를 확인한다. 신고한 주민은 상인에게 보이지 않는다.`,
        `확인되면 <b>가게 7의 자리만 20% 축소</b>(다음 영업 밤 ${m2(AL.pen7)}), 문제없이 3번 영업하면 원래대로. 나머지 19곳은 그대로다. 하룻밤 야외 영업량은 밤소리 예산이 지금 규제의 <b class="fly">${(AL.spBam / AL.spBan).toFixed(1)}배</b>.`,
      ],
      notes: [
        '그림 읽는 법만: 위아래 칸이 가게, 가운데가 골목길, 노란 면이 야장. 점선 = 첫날 기준 24㎡.',
        '전부 꺼지는 장면에서 잠깐 멈추기. 소음 게이지는 그대로인데 골목만 꺼진다.',
        '다시 켜지되 조금씩 작아진다. "20%만 줄이고 장사는 계속".',
        '새벽 1시는 야장만의 소음이 아니라 두 단계로도 기준 밑으로 안 내려간다 → 관리비로 마감 분산. 질문 나오면 정직하게.',
        '빨간 칸 = 등록보다 넓게 편 부분. 주민의 신고가 센서가 못 보는 가게 단위를 잡는다.',
        '연대 책임이 아니라 그 가게만. 아래 줄: 같은 밤, 지금 규제 vs 밤소리 예산의 야외 면적.',
      ],
      visual: (st) => alley(st) + `<p class="dm-src">시범 2주 금요일 가정: 11월 4주 센서로 판정해 밤 11시~새벽 5시 20% 축소 · 가게 20곳 · 면적은 규칙 엔진 계산값 · 가게 7 신고는 시연용 예시</p>`,
    },
    {
      id: 'trade', kicker: '시연 · 사장님 자리 거래', steps: 4,
      head: ['금요일 21시, 상인 A는 일찍 접으려 한다', '남는 자리는 자동으로 판매된다', '상인 B가 사는 순간 바로 나뉜다', '규칙을 어기는 주문은 자동으로 막힌다'],
      text: [
        `두 가게 모두 밤 9시~11시에 야외 <b>24㎡</b>를 편다. 지난주와 같은 양이라 따로 할 일이 없다.`,
        `A가 오늘 자리를 <b>12㎡</b>로 줄이면 남는 <b>12㎡</b>가 기준가로 자동 판매된다. 안 팔리면 그날 사라진다.`,
        `B가 그 자리를 <b>${won(TR.total)}</b>에 사서 12㎡를 더 편다. 사는 순간 판매 가게·주민 기금·관리비·운영비로 나뉜다.`,
        `같은 자리에 두 가게가 동시에 주문하면 한 건만 성사되고, 가진 자리보다 넓게 등록하면 막힌다. 산 자리는 그 밤에만 쓴다.`,
      ],
      notes: ['A·B 카드만 보면 된다. 칸 1개 = 4㎡.', '자동 판매 = 사장님은 면적만 줄이면 끝.', '주민 기금 ' + won(TR.resident) + '을 가리키기. 사장님 앱에서 직접 해 볼 수 있다고 말하기.', '자동으로 막는 규칙 두 개. 독점 방지 보유 한도(골목 전체의 30%)도 있다고 한마디.'],
      visual: (st) => {
        const aState = st >= 1 ? Array.from({ length: 6 }, (_, i) => (i >= 3 ? (st >= 2 ? 'gone' : 'sell') : '')) : null;
        const bState = st >= 2 ? Array.from({ length: 9 }, (_, i) => (i >= 6 ? (st === 2 ? 'new pop' : 'new') : '')) : null;
        const aside = `<div class="dm-shops">
          <div class="dm-shop"><h4>상인 A <small>을지로 호프</small></h4>${tiles(24, aState)}<p>${st >= 1 ? '12㎡ · 12㎡ 판매' : '24㎡'}${st >= 2 ? ` · <b class="fly">+${won(TR.seller)}</b>` : ''}</p></div>
          <div class="dm-arrow ${st >= 1 ? 'on' : ''}">${st >= 1 ? `<span>12㎡<br>${won(TR.total)}</span>` : ''}→</div>
          <div class="dm-shop"><h4>상인 B <small>을지로 포차</small></h4>${tiles(st >= 2 ? 36 : 24, bState)}<p>${st >= 2 ? '36㎡ · 12㎡ 더' : '24㎡'}</p></div></div>`;
        let below = '';
        if (st === 2) {
          below = splitBlock([
            { lab: '상인 A (판매)', v: TR.seller }, { lab: '주민 기금', v: TR.resident, cls: 'res' },
            { lab: '관리비', v: TR.mgmt }, { lab: '운영비', v: TR.platform }], TR.total, true);
        }
        if (st === 3) {
          below = `<div class="dm-checks">
            <div class="ok"><b>상인 B</b> 12㎡ 구매 → 성사</div>
            <div class="ng"><b>가게 3</b> 같은 자리 동시 주문 → ${why(sRace)}</div>
            <div class="ng"><b>상인 B</b> 40㎡ 등록 시도 → ${why(sOver)}</div></div>`;
        }
        return aside + below;
      },
    },
    {
      id: 'sensor', kicker: '시연 · 센서 판정', steps: 3,
      head: ['토요일 밤이 끝나면 센서가 판정한다', '넘은 시간대만 다음 주 20% 축소', '일괄 금지 41% vs 밤소리 예산 7.8%'],
      text: [
        `시간대마다 최근 4주 기록의 가운데 값을 기준과 비교한다. 한 주만 튄 곳은 빠지고 반복되는 곳만 걸린다.`,
        `을지로는 <b class="hot">밤 11시~새벽 5시</b>만 20% 축소, 그 시간 거래엔 30% 할증이 붙어 주민 기금이 더 쌓인다. 밤 9시~11시는 그대로이고 새로 연 자리도 계속 판다.`,
        `줄어드는 건 넘은 시간대 몫뿐이다. 두 단계까지 가도 <b>${pct(IMP2)}</b>. 소음을 깎는 도구가 아니라 <b>완화가 소음을 더하지 않게 막는 안전장치</b>다.`,
      ],
      notes: ['판정 기준 = 4주 중앙값. 기준은 밤 9시~새벽 1시 +3dB, 새벽 1시~5시 +2dB.', '줄어든 자리는 그 시간에 영업한 가게에서 먼저 뺀다.', '새벽 1시~5시는 야장만의 소음이 아니라 두 단계로도 기준 밑으로 안 내려간다 → 관리비로 마감 분산. 정직하게 말하기.'],
      visual: (st) => {
        if (st === 2) {
          return `<div class="dm-big3">
            <div><span>23시 일괄 금지</span><strong class="hot">${pct(CMP.banAll)}</strong><em>23시 이후 전부</em></div>
            <div><span>조건 없는 완화</span><strong>0%</strong><em>넘어도 그대로</em></div>
            <div class="us"><span>밤소리 예산</span><strong class="fly">${pct(CMP.bam)}</strong><em>최대 ${pct(IMP2)}</em></div></div>
            <p class="dm-src">영향받는 밤 야외 매출 · 을지로동 2026년 2분기 외식 추정매출(21~24시 125.8억·00~06시 16.5억)</p>`;
        }
        return `<table class="dm-verdict"><thead><tr><th>시간대</th><th>4주 기록 (dB)</th><th>가운데 값</th><th>기준</th><th>다음 주</th></tr></thead><tbody>${EV.map((v) => {
          const weeks = D.zones.euljiro.inc[v.k];
          const verdict = st >= 1 ? (v.level ? `<b class="hot">${cut(v.mult)}</b>` : `<b class="fly">그대로${v.isNew ? ' · 새 자리 판매' : ''}</b>`) : '…';
          return `<tr class="${st >= 1 && v.level ? 'over' : ''}"><td>${v.lab}</td><td class="wk">${weeks.map((w) => `<span class="${w > v.lim ? 'hot' : ''}">${sg(w)}</span>`).join('')}</td>
            <td><b>${sg(v.median4)}</b></td><td>+${v.lim}</td><td>${verdict}</td></tr>`;
        }).join('')}</tbody></table>`;
      },
    },
    {
      id: 'sindang', kicker: '시연 · 신당5동 (확대형)', steps: 3,
      head: ['조용한 주거 골목은 밤을 더 연다', '새로 연 시간은 팔고, 60%는 주민에게', '시끄러워지면 다음 주 다시 닫힌다'],
      text: [
        `신당5동은 제2종일반주거라 지금 23시 이후 야외 영업 금지다. 그런데 11월 4주 내내 주말 소음이 평일보다 <b class="fly">+0.7dB 이하</b>였다.`,
        `밤 11시~새벽 1시를 <b>신규 자리</b>로 연다. 상인 C가 12㎡를 <b>${won(NS.total)}</b>에 사면 <b class="fly">${won(NS.resident)}(60%)</b>은 주민 기금으로 간다. 가게 20곳이 금·토 52주면 연 <b>${man(NEW_YEAR.total)}</b>, 주민 기금 ${man(NEW_YEAR.resident).replace('약 ', '')}.`,
        `새 야장이 예상보다 시끄러워 4주 기록이 기준을 넘으면 다음 주 신규 판매를 멈춘다(23시 금지로 복귀). 조용해지면 다시 연다. 조건 없는 완화는 넘어도 계속 연다.`,
      ],
      notes: ['확대형 = 금지 시간을 총량 안에서 여는 것. 조례 제6조 ③항 특례.', '주민 몫이 핵심. 나누면 가구당 월 2,800원이라 방음창·수면 지원에 모으자고 제안(용처는 주민 투표).', '아래 줄은 시뮬레이션(가정). 12주 중 시범 8주.'],
      visual: (st) => {
        if (st === 0) return slotBars('sindang', false) + '<p class="dm-src">신당5동 S-DoT 11월 4주 중앙값 · 지금은 23시 이후 야외 영업 금지</p>';
        if (st === 1) {
          return `<div class="dm-shops one"><div class="dm-shop"><h4>상인 C <small>신당5동 고깃집</small></h4>${tiles(12, ['new pop', 'new pop', 'new pop'])}<p>밤 11시~새벽 1시 12㎡ 새로 엶</p></div></div>` +
            splitBlock([{ lab: '상생협의체 판매', v: '신규 자리' }, { lab: '주민 기금 60%', v: NS.resident, cls: 'res' }, { lab: '관리비 30%', v: NS.mgmt }, { lab: '운영비 10%', v: NS.platform }], NS.total, true);
        }
        const row = (sim, lab) => `<div class="dm-weeks"><span class="lab">${lab}</span>${sim.slice(PRE).map((w, i) => {
          const over = w.inc['23-01'] > 3;
          return `<span class="w ${w.newOn['23-01'] ? 'open' : 'shut'} ${over ? 'over' : ''}"><em>${i + 1}주</em>${w.newOn['23-01'] ? '열림' : '닫힘'}<small>${sg(w.inc['23-01'])}</small></span>`;
        }).join('')}</div>`;
        return row(SIM_LOUD, '밤소리 예산') + row(SIM_FREE, '조건 없는 완화') +
          '<p class="dm-src">시뮬레이션(가정): 새 야장이 예상보다 2dB 시끄럽고 시범 1~2주는 특히 시끄러움 · 칸 아래 숫자 = 밤 11시~새벽 1시 소음(기준 +3dB) · 4주 가운데 값으로 판정하므로 한 주만 튄 건 무시하고, 넘는 주가 쌓이면 닫힌다</p>';
      },
    },
    {
      id: 'fund', kicker: '주민 기금 · 신당5동', steps: 4,
      head: [`새 야장 한 주 ${Math.round(FD.wk.total / 1e4)}만 원, 60%는 주민 몫`, '시끄러우면 판매가 멈추고, 기금도 멈춘다',
        `나누면 가구당 월 ${FD.perMonth.toLocaleString('ko-KR')}원, 그래서 모은다`, '어디에 쓸지는 주민이 투표로 정한다'],
      text: [
        `금지였던 밤 11시~새벽 1시를 새로 열면 그 시간 자리(신규 자리)는 상생협의체가 판다. 한 주 <b>${won(FD.wk.total)}</b> 중 <b class="fly">${won(FD.wk.resident)}</b>은 주민 기금으로 간다. 구청은 총량만 정하고 돈을 걷지 않는다.`,
        `시범 8주 시뮬레이션. 새 야장이 예상보다 시끄러워 4주 기록이 기준을 넘으면 다음 주 판매가 멈추고, 그 주 주민 기금도 <b class="hot">${won(FD.wk.resident)}</b> 빠진다. 상인과 주민이 조용히 할 이유가 같은 쪽을 향한다.`,
        `1년 열면 주민 기금 <b class="fly">${man(NEW_YEAR.resident)}</b>. 시범 골목 주변 ${FD.HH}가구에 나누면 <b>가구당 월 ${FD.perMonth.toLocaleString('ko-KR')}원</b>이라 체감이 작다. 소음은 골목 바로 옆에 몰리니 모아서 붙은 가구부터 쓰자고 제안한다.`,
        `용처는 주민 투표로 정한다(거주 인증, 1인 1표). 예시에서는 <b class="fly">${FD.top.lab}</b>이 1순위라 올해 기금이 그쪽으로 간다. 시끄러운 시간에 거래가 붙는 할증도 반은 이 기금으로 온다.`,
      ],
      notes: [
        '굵은 줄 = 주민 몫. 판매 주체는 상생협의체(상인회·주민 대표 동수). 구청이 걷으면 부담금이 되므로 구청은 총량만.',
        '핵심 한 줄: "시끄러우면 기금도 멈춘다". 주민 기금이 소음을 지키는 장치가 된다. 막대는 시뮬레이션(가정).',
        '월 2,800원이 작다는 걸 먼저 인정하고, 그래서 나누지 않고 모은다고 말하기. 300가구는 가정.',
        '투표 숫자는 시연용 예시. 주민 앱에서 바로 투표해 볼 수 있다고 안내하고 정리로 넘어가기.',
      ],
      visual: (st) => [fundFlow, fundWeeks, fundPool, fundVote][st]() +
        `<p class="dm-src">${['신규 자리 한 주 480㎡ × 2시간 × 340원/㎡·시간(신당동 영업장 중앙값 46㎡ 기준) · 분배 60/30/10',
          '시뮬레이션(가정): 장면 7과 같은 조건 · 가게 간 거래는 주 48㎡ × 2시간 가정 · 칸 아래 = 밤 11시~새벽 1시 소음(기준 +3dB)',
          '연 20곳 × 12㎡ × 2시간 × 2밤 × 52주 × 340원 · 주변 300가구는 기획안 가정',
          '투표 결과는 시연용 예시(가상 주민 ' + FD.votes + '명, 규칙 엔진 집계)'][st]}</p>`,
    },
    {
      id: 'end', kicker: '정리', steps: 2,
      head: ['세 가지 안을 같은 데이터로 비교하면', '조용한 골목엔 밤을 더 열고, 시끄러워지면 그 시간만 다시 닫는다'],
      text: [
        `밤소리 예산은 달빛야장·상생특구 같은 규제 완화에 붙는 <b>측정·정산 모듈</b>이다. 새 법 없이 중구 조례 제6조에 ③항 특례 하나면 된다.`,
        `시범: 신당5동 2027년 5~6월, 을지로12길 하반기, 각 8주. 수익은 자치구 구독(구역당 연 2,400만 원)과 통신·카드사 실증.`,
      ],
      notes: ['표의 마지막 열만 읽기.', '마지막 문장은 천천히. 끝.'],
      visual: (st) => {
        if (st === 1) return (publicUrl() ? qrBox(false) : '') + `<div class="dm-close"><p>팀 반딧불이 · 밤소리 예산</p><p class="src">서울 열린데이터: S-DoT 환경정보 · 행정동별 생활인구(서울특별시·KT) · 상권분석 추정매출·점포·상주인구 · 일반음식점 인허가 · 문화행사</p></div>`;
        return `<table class="dm-cmp"><thead><tr><th></th><th>23시 일괄 금지</th><th>조건 없는 완화</th><th class="us">밤소리 예산</th></tr></thead><tbody>
          <tr><td>영향받는 밤 야외 매출</td><td class="hot">${pct(CMP.banAll)}</td><td>0%</td><td class="us">${pct(CMP.bam)} ~ ${pct(IMP2)}</td></tr>
          <tr><td>기준 넘는 시간</td><td>23시 이후 전부 막음</td><td class="hot">그대로</td><td class="us">넘는 시간만 20% 축소, 조용해지면 회복</td></tr>
          <tr><td>조용한 골목</td><td class="hot">똑같이 막힘</td><td>열림</td><td class="us">총량 안에서 열림</td></tr>
          <tr><td>주민 몫</td><td>없음</td><td>없음</td><td class="us">거래 15% · 신규 자리 60%</td></tr></tbody></table>`;
      },
    },
  ];

  // ── QR (관객 휴대폰 체험) ─────────────────────────────────
  // 주소: config.js의 BAMSORI_URL → 없으면 배포된 페이지 자기 주소 → 둘 다 없으면 안내만
  function publicUrl() {
    const c = String(window.BAMSORI_URL || '').trim();
    if (c) return c;
    const local = /^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(location.hostname) || /\.(localhost|test)$/.test(location.hostname);
    return /^https?:$/.test(location.protocol) && !local ? new URL('../', location.href).href : '';
  }
  function qrBox(big) {
    const url = publicUrl();
    if (!url || !window.QR) return `<div class="qr-box none"><b>배포 주소가 아직 없습니다</b><span>공유판으로 실행하면 같은 Wi-Fi에서 사용할 수 있는 QR이 표시됩니다.</span></div>`;
    let code = '';
    try { code = window.QR.svg(url, { label: '체험 페이지 QR 코드' }); } catch (e) { code = ''; }
    return `<div class="qr-box ${big ? 'big' : ''}"><div class="qr-img">${code}</div>
      <div class="qr-t"><b>휴대폰으로 직접 해 보기</b><span class="u">${url.replace(/^https?:\/\//, '')}</span>
      <span>사장님 앱: 야외 자리 사고팔기 · 주민 앱: 소음 예보 · 신고 · 기금 투표</span>
      <small>${window.BAMSORI_SHARED ? '같은 Wi-Fi의 휴대폰이 모두 같은 기록을 함께 봐요.' : '휴대폰마다 따로 저장되는 체험판이에요.'}</small></div></div>`;
  }

  // ── 진행 ─────────────────────────────────────────────────
  const ui = { scene: 0, step: 0, notes: false, qr: false };
  let root = null;

  function render() {
    if (!root) return;
    const sc = SCENES[ui.scene], st = ui.step;
    const position=SCENES.slice(0,ui.scene).reduce((sum,x)=>sum+x.steps,0)+st+1, total=SCENES.reduce((sum,x)=>sum+x.steps,0);
    root.innerHTML = `<div class="dm" data-scene="${ui.scene}"><div class="dm-meter"><i style="width:${position/total*100}%"></i></div>
      <div class="dm-text">
        <p class="dm-kicker"><b>${String(ui.scene+1).padStart(2,"0")}</b> ${sc.kicker}</p>
        <h1>${sc.head[st]}</h1>
        <p class="dm-body">${sc.text[st]}</p>
        ${ui.notes ? `<div class="dm-notes"><b>말할 것</b> ${sc.notes[st]}</div>` : ''}
      </div>
      <div class="dm-vis">${sc.visual(st)}</div>
      <nav class="dm-nav" aria-label="장면">
        <button class="btn ghost" data-dm="prev" aria-label="이전">←</button>
        <div class="dm-dots">${SCENES.map((s, i) => `<button data-dm-go="${i}" class="${i === ui.scene ? 'cur' : ''}" aria-label="${i + 1}. ${s.kicker}">${i + 1}</button>`).join('')}</div>
        <span class="dm-step">${Array.from({ length: sc.steps }, (_, i) => `<i class="${i <= st ? 'on' : ''}"></i>`).join('')}</span>
        <button class="btn go" data-dm="next">다음 →</button>
        <span class="dm-keys"><button data-key="n" aria-pressed="${ui.notes}">메모 <kbd>N</kbd></button><button data-key="q">체험 QR <kbd>Q</kbd></button><button data-key="f">전체 화면 <kbd>F</kbd></button></span>
      </nav>
      ${ui.qr ? `<div class="qr-ov" data-dm="qr">${qrBox(true)}<p>Q 또는 클릭하면 닫힘</p></div>` : ''}</div>`;
    const cv = root.querySelector('.dm-map');
    if (cv) requestAnimationFrame(() => drawMap(cv, Number(cv.dataset.mode)));
    requestAnimationFrame(() => requestAnimationFrame(() => root.querySelectorAll('.dm-split i[data-w]').forEach((i) => { i.style.width = i.dataset.w + '%'; })));
    setTimeout(() => root && root.querySelectorAll('[data-h],[data-wd]').forEach((i) => { if (i.dataset.h) i.style.height = i.dataset.h; if (i.dataset.wd) i.style.width = i.dataset.wd; }), 60);
  }

  function go(delta) {
    const sc = SCENES[ui.scene];
    if (delta > 0) {
      if (ui.step < sc.steps - 1) ui.step++;
      else if (ui.scene < SCENES.length - 1) { ui.scene++; ui.step = 0; }
    } else if (ui.step > 0) ui.step--;
    else if (ui.scene > 0) { ui.scene--; ui.step = SCENES[ui.scene].steps - 1; }
    render();
  }

  function onKey(e) {
    if (!root || !document.body.classList.contains('mode-demo') || document.querySelector('dialog[open]')) return;
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); go(1); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(-1); }
    else if (e.key === 'n' || e.key === 'N' || e.key === 'ㅜ') { ui.notes = !ui.notes; render(); }
    else if (e.key === 'f' || e.key === 'F' || e.key === 'ㄹ') {
      if (document.fullscreenElement) document.exitFullscreen();
      else if(document.documentElement.requestFullscreen)document.documentElement.requestFullscreen().catch(()=>{});
    } else if (e.key === 'q' || e.key === 'Q' || e.key === 'ㅂ') { ui.qr = !ui.qr; render(); }
    else if (e.key === 'Escape' && ui.qr) { ui.qr = false; render(); }
    else if (e.key === 'Home') { ui.scene = 0; ui.step = 0; render(); }
  }
  document.addEventListener('keydown', onKey);
  document.addEventListener('click', (e) => {
    if (!root) return;
    const key = e.target.closest('[data-key]')?.dataset.key;
    if (key) { onKey(new KeyboardEvent('keydown',{key})); return; }
    const b = e.target.closest('[data-dm],[data-dm-go]');
    if (!b || !root.contains(b)) return;
    if (b.dataset.dm === 'next') go(1);
    else if (b.dataset.dm === 'prev') go(-1);
    else if (b.dataset.dm === 'qr') { ui.qr = false; render(); }
    else { ui.scene = Number(b.dataset.dmGo); ui.step = 0; render(); }
  });
  window.addEventListener('resize', () => { const cv = root && root.querySelector('.dm-map'); if (cv) drawMap(cv, Number(cv.dataset.mode)); });

  window.Demo = {
    mount(el) {
      root = el;
      const q = new URLSearchParams(location.search);          // ?s=장면&t=단계 (확인용)
      if (q.has('s')) { ui.scene = Math.min(SCENES.length - 1, Math.max(0, Math.floor(Number(q.get('s'))) || 0)); ui.step = Math.min(SCENES[ui.scene].steps - 1, Math.max(0, Math.floor(Number(q.get('t'))) || 0)); }
      render();
    },
    unmount() { root = null; },
    scenes: SCENES.length,
    goto(s, st) { ui.scene = s; ui.step = st || 0; render(); },
  };
})();
