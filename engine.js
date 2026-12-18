/* 밤소리 예산 — 규칙 엔진 (기획안 4-3 그대로)
 *
 * 화면과 분리된 순수 함수 모음. DOM을 건드리지 않는다.
 * 원장은 reduce(state, action) → { state, ok, error, msg, result } 로만 바뀐다.
 * state는 JSON으로 저장 가능한 평범한 객체라서 localStorage에 그대로 넣을 수 있다.
 */
(function (root) {
  'use strict';

  // ── 기획안 상수 ─────────────────────────────────────────────
  const MULT = [1, 0.8, 0.64];                 // 소음보정 단계 (최대 두 단계)
  const SPLIT_TRADE = { seller: 0.70, resident: 0.15, mgmt: 0.10, platform: 0.05 };
  const SPLIT_NEW = { resident: 0.60, mgmt: 0.30, platform: 0.10 };
  const SURCHARGE = 1.3;                       // 보정 걸린 슬롯의 가게 간 거래 할증 (1.2~1.5 중 기본값)
  const HOLD_LIMIT = 0.30;                     // 가게당 보유 한도 = 한 슬롯 골목 예산의 30%
  const REPORTS_PER_DAY = 3;                   // 주민 신고 하루 3회
  const REPORT_REASONS = ['영업 구역 이탈', '미등록 영업'];
  const PENALTY = 0.8;                         // 확인된 초과·미등록 가게만 그 몫 ×0.8
  const PENALTY_CLEAN_NIGHTS = 3;              // 영업 밤 3번 무사고면 복귀
  const FORECAST_DB_PER_PCT = 0.09;            // 인파 +10% → +0.9dB (기획안 4-2)
  const BUFFER = 0.7;                          // 상한 = 면적 × 시간 × (1 − 0.7 × 상주인구 밀도)
  const VOTE_OPTIONS = [
    { k: 'window', lab: '골목에 붙은 가구 방음창' },
    { k: 'sleep', lab: '수면 지원 (귀마개·암막·소음 측정)' },
    { k: 'clean', lab: '새벽 골목 청소·귀가 동선 관리' },
  ];

  const ERR = {
    OVER_BUDGET: '예산 초과',
    HOLD_LIMIT: '보유 한도 초과',
    ALREADY_FILLED: '이미 체결된 매물',
    STALE: '다른 주문이 먼저 체결됨',
    SELF_TRADE: '자기 매물은 살 수 없음',
    OTHER_ZONE: '다른 골목의 예산',
    NEW_BLOCKED: '신규 예산 판매 중지',
    NOT_NEW_SLOT: '신규 예산이 없는 시간대',
    NOT_ENOUGH: '팔 수 있는 예산 부족',
    REPORT_REVIEWED: '이미 처리된 신고입니다',
    REPORT_LIMIT: '오늘 신고 3회를 다 씀',
    BAD_INPUT: '입력 오류',
    NO_SUCH: '대상 없음',
  };

  // ── 작은 도구 ─────────────────────────────────────────────
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  function median(arr) {
    const b = arr.filter((v) => v !== null && v !== undefined && !Number.isNaN(v)).sort((x, y) => x - y);
    const n = b.length;
    if (!n) return null;
    return n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2;
  }
  // 정수 원 단위로 나누되 합계가 정확히 total이 되게 (끝수는 마지막 몫에)
  function splitWon(total, parts) {
    const keys = Object.keys(parts);
    const out = {};
    let acc = 0;
    keys.forEach((k, i) => {
      if (i === keys.length - 1) out[k] = total - acc;
      else { out[k] = Math.round(parts[k]); acc += out[k]; }
    });
    return out;
  }

  // ── 소음: 증가분·보정·예보 ─────────────────────────────────
  /** 증가분 = 그 주 금·토 − 같은 주 일~목 밤 평균.
   *  평일 밤이 시작 전 4주(baselineWd)보다 오르면 오른 만큼 더함 (평일로 옮기기 방지). */
  function increment(weekendAvg, weekdayAvg, baselineWd) {
    const shift = baselineWd === undefined || baselineWd === null ? 0 : Math.max(0, weekdayAvg - baselineWd);
    return weekendAvg - weekdayAvg + shift;
  }

  /** 다음 주 보정 단계. last4 = 최근 4주 증가분, lim = 허용치(dB), level = 지금 단계.
   *  중앙값 > 허용치 → 한 단계 내림(최대 2). 중앙값·최근 2주 모두 이내 → 한 단계 회복. */
  function nextLevel(last4, lim, level) {
    const m = median(last4);
    if (m === null) return level;
    if (m > lim) return Math.min(level + 1, MULT.length - 1);
    const last2 = last4.slice(-2);
    if (level > 0 && last2.every((v) => v <= lim)) return level - 1;
    return level;
  }

  /** 오늘 밤 예보: 최근 같은 요일 중앙값 + 인파 변화 × 0.09dB */
  function forecast(medianInc, crowdPct, lim) {
    const db = medianInc + crowdPct * FORECAST_DB_PER_PCT;
    const risk = db > lim ? 'high' : db > lim - 1 ? 'mid' : 'low';
    return { db, risk, lab: { high: '높음', mid: '보통', low: '낮음' }[risk] };
  }

  // ── 예산·가격·분배 ───────────────────────────────────────
  /** 상한 SP = 옥외 면적 × 시간 × (1 − 0.7 × 상주인구 밀도[0~1]) */
  function capSP(area, hours, density) {
    const d = Math.min(1, Math.max(0, density));
    return Math.floor(area * hours * (1 - BUFFER * d));
  }
  function unitPrice(basePrice, level) {
    return level > 0 ? Math.round(basePrice * SURCHARGE) : basePrice;
  }
  /** 가게 간 거래: 기준가 몫을 70/15/10/5로, 할증분은 주민 기금·관리기금 반반 */
  function splitTrade(sp, basePrice, level) {
    const p = unitPrice(basePrice, level);
    const total = sp * p;
    const base = sp * basePrice;
    const sur = total - base;
    return Object.assign({ total, unit: p, surcharge: sur }, splitWon(total, {
      seller: base * SPLIT_TRADE.seller,
      resident: base * SPLIT_TRADE.resident + sur / 2,
      mgmt: base * SPLIT_TRADE.mgmt + sur / 2,
      platform: base * SPLIT_TRADE.platform,
    }));
  }
  /** 신규 예산(상생협의체 판매): 60/30/10 */
  function splitNew(sp, basePrice) {
    const total = sp * basePrice;
    return Object.assign({ total, unit: basePrice, surcharge: 0, seller: 0 }, splitWon(total, {
      resident: total * SPLIT_NEW.resident,
      mgmt: total * SPLIT_NEW.mgmt,
      platform: total * SPLIT_NEW.platform,
    }));
  }

  // ── 3안 비교 (기획안 4-4) ────────────────────────────────
  /** 시간대별 밤 매출 몫(억 원). 옥외 비중은 시간대 무관 가정.
   *  23–24 = 21~24시의 1/3, 00~05시 = 00~06시의 5/6. */
  function salesShare(sales) {
    const a = sales.h21_24, b = sales.h00_06;
    return {
      shares: { '21-23': a * 2 / 3, '23-01': a / 3 + b / 6, '01-03': b * 2 / 6, '03-05': b * 2 / 6 },
      night: a + b,
      after23: a / 3 + b,            // 23시 일괄 금지가 막는 몫 (00~06시 전부)
    };
  }
  /** 보정 단계별로 영향받는 밤 옥외 매출 비율 */
  function impact(levels, sales) {
    const s = salesShare(sales);
    return sum(Object.keys(levels).map((k) => (s.shares[k] || 0) * (1 - MULT[levels[k]]))) / s.night;
  }
  function compare(levels, sales) {
    const s = salesShare(sales);
    return { banAll: s.after23 / s.night, free: 0, bam: impact(levels, sales) };
  }

  // ── 주차 시뮬레이션 (예선 지도·규칙 시연과 같은 식) ──────────
  /** zone 실측 4주 + 시범 weeks주. 시범 주는 실측 흔들림의 80%를 되풀이(가정).
   *  policy: 'bam' 밤소리 예산 | 'free' 조건 없는 완화
   *  opts: { phi: 증가분 중 옥외 몫(0~1), noisyWeeks: Set|Array, loud: 새 야장이 예상보다 시끄러움 } */
  function simulateWeeks(zone, slots, sales, policy, opts) {
    opts = opts || {};
    const N = opts.weeks || 12, PRE = zone.inc[slots[0].k].length;
    const phi = opts.phi === undefined ? 1 : opts.phi;
    const noisy = new Set(opts.noisyWeeks || []);
    const s = salesShare(sales);
    const m0 = {}, dev = {}, newE = {}, lvl = {};
    slots.forEach((sl) => {
      const r = zone.inc[sl.k];
      m0[sl.k] = median(r);
      dev[sl.k] = r.map((v) => v - m0[sl.k]);
      lvl[sl.k] = 0;
      newE[sl.k] = sl.k === zone.newSlot
        ? Math.pow(10, (m0[sl.k] + zone.newDb + (opts.loud ? 2 : 0)) / 10) - Math.pow(10, m0[sl.k] / 10) : 0;
    });
    const out = [];
    for (let t = 0; t < N; t++) {
      const w = { t, measured: t < PRE, inc: {}, lvl: {}, newOn: {}, impact: 0, fund: { resident: 0, mgmt: 0, platform: 0 } };
      slots.forEach((sl) => {
        const k = sl.k;
        if (t < PRE) { w.inc[k] = zone.inc[k][t]; w.lvl[k] = 0; w.newOn[k] = false; return; }
        if (policy === 'bam') lvl[k] = nextLevel(out.slice(t - 4, t).map((x) => x.inc[k]), sl.lim, lvl[k]);
        const L = lvl[k], mult = MULT[L], isNew = k === zone.newSlot;
        const use = isNew && (policy === 'free' || L === 0) ? 1 : 0;
        const extraNoisy = noisy.has(t) && (zone.baseSlots.includes(k) || isNew) ? 3 : 0;
        const b = m0[k] + 0.8 * dev[k][(t - PRE) % PRE] + extraNoisy;
        const extra = Math.pow(10, b / 10) - 1, od = phi * Math.max(extra, 0);
        const tot = 1 + (extra - od) + od * mult + newE[k] * use;
        w.inc[k] = 10 * Math.log10(Math.max(tot, 0.05));
        w.lvl[k] = L;
        w.newOn[k] = use > 0;
        w.impact += (s.shares[k] || 0) * (1 - mult) / s.night;
        if (policy === 'bam') {
          if (zone.baseSlots.includes(k)) {           // 가게 간 거래 10% 가정 (96 SP)
            const f = splitTrade(Math.round(96 * mult), zone.price, L);
            w.fund.resident += f.resident; w.fund.mgmt += f.mgmt; w.fund.platform += f.platform;
          }
          if (use) {
            const f = splitNew(zone.newSPWeek, zone.price);
            w.fund.resident += f.resident; w.fund.mgmt += f.mgmt; w.fund.platform += f.platform;
          }
        }
      });
      out.push(w);
    }
    return out;
  }

  // ── 원장 ────────────────────────────────────────────────
  /** 처음 상태. 골목마다 가게 shopsPerZone곳, 기본은 슬롯마다 shopBaseArea㎡ × 2시간. */
  function createState(DATA) {
    const st = {
      v: 1, seq: 0, day: 1, week: 1,
      zones: {}, shops: {}, listings: [], trades: [], reports: [], votes: {}, log: [],
      funds: {},
    };
    Object.keys(DATA.zones).forEach((zk) => {
      const z = DATA.zones[zk];
      const slots = {};
      DATA.slots.forEach((sl) => {
        const has = z.baseSlots.includes(sl.k);
        const baseSP = has ? DATA.shopsPerZone * DATA.shopBaseArea * sl.hours : 0;
        slots[sl.k] = {
          level: 0, history: z.inc[sl.k].slice(),
          baseSP, totalSP: baseSP,
          maxHoldSP: z.maxArea?.[sl.k] != null ? z.maxArea[sl.k] * sl.hours : null,
          newSPWeek: sl.k === z.newSlot ? z.newSPWeek : 0, newSold: 0,
        };
      });
      st.zones[zk] = { slots };
      st.funds[zk] = { resident: 0, mgmt: 0, platform: 0, sellers: 0 };
      for (let i = 1; i <= DATA.shopsPerZone; i++) {
        const demo = Object.keys(DATA.demoShops).filter((id) => DATA.demoShops[id].zone === zk)[i - 1];
        const id = demo || `${zk}-${String(i).padStart(2, '0')}`;
        const info = demo ? DATA.demoShops[demo] : { name: `가게 ${i}`, kind: '' };
        const hold = {}, reg = {};
        DATA.slots.forEach((sl) => {
          const has = z.baseSlots.includes(sl.k);
          hold[sl.k] = has ? DATA.shopBaseArea * sl.hours : 0;
          reg[sl.k] = has ? DATA.shopBaseArea : 0;     // 기본 등록 = 지난주 그대로
        });
        st.shops[id] = { id, zone: zk, name: info.name, kind: info.kind, demo: !!demo, hold, reg, penalty: null, cash: 0 };
      }
    });
    return st;
  }

  function slotOf(DATA, k) { return DATA.slots.find((s) => s.k === k); }
  /** 한 슬롯 골목 예산(보정 뒤 기존 몫 + 이번 주 신규 예산)의 30% */
  function holdLimit(st, zk, k) {
    const zs = st.zones[zk].slots[k];
    const total = Math.round(zs.baseSP * MULT[zs.level]) + (zs.level === 0 ? zs.newSPWeek : 0);
    return Math.min(zs.maxHoldSP ?? Infinity, Math.floor(total * HOLD_LIMIT));
  }
  function listedSP(st, shopId, k) {
    return sum(st.listings.filter((l) => l.status === 'open' && l.seller === shopId && l.slot === k).map((l) => l.sp));
  }
  /** 최초 확인일은 예고만 한다. 조치 중 재신고가 확인돼도 오늘의 제한은 유지한다. */
  function penaltyActive(st, shop) {
    return !!shop.penalty && st.day > shop.penalty.since;
  }
  /** 쓸 수 있는 예산 (벌점 중이면 ×0.8) */
  function usable(st, shop, k) {
    const h = shop.hold[k];
    return penaltyActive(st, shop) ? Math.floor(h * PENALTY) : h;
  }
  function usedSP(DATA, shop, k) { return shop.reg[k] * slotOf(DATA, k).hours; }
  /** 팔 수 있는 몫 = 쓸 수 있는 예산 − 등록 사용분 − 이미 내놓은 매물 */
  function sellable(DATA, st, shopId, k) {
    const shop = st.shops[shopId];
    return Math.max(0, usable(st, shop, k) - usedSP(DATA, shop, k) - listedSP(st, shopId, k));
  }

  function fail(state, code, msg) { return { state, ok: false, error: code, msg: msg || ERR[code] }; }
  function done(st, result, logText) {
    if (logText) st.log.push({ seq: st.seq, day: st.day, text: logText });
    return { state: st, ok: true, result };
  }
  function newListing(st, o) {
    st.seq += 1;
    const l = Object.assign({ id: 'L' + st.seq, version: 0, status: 'open', day: st.day }, o);
    st.listings.push(l);
    return l;
  }

  /** reduce(DATA, state, action) — 원장을 바꾸는 유일한 입구 */
  function reduce(DATA, state, a) {
    const st = clone(state);
    switch (a.type) {

      // 사전 등록: 이 슬롯에 옥외 area㎡를 쓰겠다. 남는 몫은 기준가로 자동 매물.
      case 'REGISTER': {
        const shop = st.shops[a.shop];
        if (!shop || !slotOf(DATA, a.slot)) return fail(state, 'NO_SUCH');
        if (!(a.area >= 0)) return fail(state, 'BAD_INPUT');
        const need = a.area * slotOf(DATA, a.slot).hours;
        const have = usable(st, shop, a.slot);
        if (need > have) return fail(state, 'OVER_BUDGET', `예산 초과: ${need} SP가 필요한데 쓸 수 있는 예산은 ${have} SP`);
        // 이전 자동 매물 거두고 다시 계산
        st.listings.forEach((l) => {
          if (l.status === 'open' && l.auto && l.seller === a.shop && l.slot === a.slot) l.status = 'cancelled';
        });
        shop.reg[a.slot] = a.area;
        shop.selling = shop.selling || {};
        const rest = sellable(DATA, st, a.shop, a.slot);
        shop.selling[a.slot] = rest > 0;                  // 스스로 줄인 가게만 다음 밤에도 자동 매물
        let listing = null;
        if (rest > 0) {
          const z = DATA.zones[shop.zone], L = st.zones[shop.zone].slots[a.slot].level;
          listing = newListing(st, { kind: 'trade', auto: true, seller: a.shop, zone: shop.zone, slot: a.slot, sp: rest, unit: unitPrice(z.price, L) });
        }
        return done(st, { need, listing }, `${shop.name} ${slotOf(DATA, a.slot).lab} 옥외 ${a.area}㎡ 등록` + (listing ? ` → 남는 ${rest} SP 자동 매물` : ''));
      }

      // 직접 내놓기
      case 'LIST': {
        const shop = st.shops[a.shop];
        if (!shop) return fail(state, 'NO_SUCH');
        if (!(a.sp > 0)) return fail(state, 'BAD_INPUT');
        const can = sellable(DATA, st, a.shop, a.slot);
        if (a.sp > can) return fail(state, 'NOT_ENOUGH', `팔 수 있는 예산은 ${can} SP`);
        const z = DATA.zones[shop.zone], L = st.zones[shop.zone].slots[a.slot].level;
        const listing = newListing(st, { kind: 'trade', auto: false, seller: a.shop, zone: shop.zone, slot: a.slot, sp: a.sp, unit: unitPrice(z.price, L) });
        return done(st, { listing }, `${shop.name} ${slotOf(DATA, a.slot).lab} ${a.sp} SP 판매 등록`);
      }

      // 상생협의체가 신규 예산을 내놓음 (보정 걸린 슬롯·신규 슬롯 아님 → 막힘)
      case 'LIST_NEW': {
        const z = DATA.zones[a.zone], zs = st.zones[a.zone] && st.zones[a.zone].slots[a.slot];
        if (!z || !zs) return fail(state, 'NO_SUCH');
        if (!z.newSlot || a.slot !== z.newSlot) return fail(state, 'NOT_NEW_SLOT');
        if (zs.level > 0) return fail(state, 'NEW_BLOCKED', `${slotOf(DATA, a.slot).lab}이 허용치를 넘어 이번 주 신규 예산은 팔지 않음`);
        const left = zs.newSPWeek - zs.newSold - sum(st.listings.filter((l) => l.status === 'open' && l.kind === 'new' && l.zone === a.zone).map((l) => l.sp));
        if (!(a.sp > 0) || a.sp > left) return fail(state, 'NOT_ENOUGH', `이번 주 남은 신규 예산은 ${left} SP`);
        const listing = newListing(st, { kind: 'new', auto: false, seller: 'council:' + a.zone, zone: a.zone, slot: a.slot, sp: a.sp, unit: z.price });
        return done(st, { listing }, `${z.name} 상생협의체 ${slotOf(DATA, a.slot).lab} 신규 예산 ${a.sp} SP 판매 등록`);
      }

      // 사기. version은 화면이 매물을 읽었을 때의 값 → 그 사이 다른 주문이 체결됐으면 STALE.
      case 'BUY': {
        const buyer = st.shops[a.buyer];
        const l = st.listings.find((x) => x.id === a.listing);
        if (!buyer || !l) return fail(state, 'NO_SUCH');
        if (l.status !== 'open') return fail(state, 'ALREADY_FILLED');
        if (a.version !== undefined && a.version !== l.version) return fail(state, 'STALE');
        if (l.seller === a.buyer) return fail(state, 'SELF_TRADE');
        if (l.zone !== buyer.zone) return fail(state, 'OTHER_ZONE');
        const sp = a.sp === undefined ? l.sp : a.sp;
        if (!(sp > 0) || sp > l.sp) return fail(state, 'BAD_INPUT');
        const zs = st.zones[l.zone].slots[l.slot];
        if (l.kind === 'new' && DATA.zones[l.zone].newSlot !== l.slot) return fail(state, 'NOT_NEW_SLOT');
        if (l.kind === 'new' && zs.level > 0) return fail(state, 'NEW_BLOCKED');
        const lim = holdLimit(st, l.zone, l.slot);
        if (buyer.hold[l.slot] + sp > lim) return fail(state, 'HOLD_LIMIT', zs.maxHoldSP === lim ? `가게당 최대 ${lim / slotOf(DATA, l.slot).hours}㎡까지 가능해요` : `보유 한도 초과: 이 시간대 최대 ${lim} SP (골목 예산의 30%)`);
        const z = DATA.zones[l.zone];
        const split = l.kind === 'new' ? splitNew(sp, z.price) : splitTrade(sp, z.price, zs.level);
        // 이동
        buyer.hold[l.slot] += sp;
        if (l.kind === 'trade') {
          st.shops[l.seller].hold[l.slot] -= sp;
          st.shops[l.seller].cash += split.seller;
          st.funds[l.zone].sellers += split.seller;
        } else {
          zs.newSold += sp;
          zs.totalSP += sp;
        }
        buyer.cash -= split.total;
        st.funds[l.zone].resident += split.resident;
        st.funds[l.zone].mgmt += split.mgmt;
        st.funds[l.zone].platform += split.platform;
        l.sp -= sp;
        l.version += 1;
        if (l.sp === 0) l.status = 'filled';
        st.seq += 1;
        const trade = { id: 'T' + st.seq, day: st.day, listing: l.id, kind: l.kind, zone: l.zone, slot: l.slot, seller: l.seller, buyer: a.buyer, sp, split };
        st.trades.push(trade);
        const who = l.kind === 'new' ? `${z.name} 신규 예산` : st.shops[l.seller].name;
        return done(st, { trade }, `${buyer.name} ← ${who} ${slotOf(DATA, l.slot).lab} ${sp} SP ${split.total.toLocaleString('ko-KR')}원 (주민 기금 ${split.resident.toLocaleString('ko-KR')}원)`);
      }

      // 신고 접수와 자치구 판정을 구분한다. 주민의 추정치나 사진 유무로 제재하지 않는다.
      case 'REPORT': {
        const shop = st.shops[a.shop];
        if (!shop || !slotOf(DATA, a.slot)) return fail(state, 'NO_SUCH');
        if (!a.resident || (a.reason != null && !REPORT_REASONS.includes(a.reason))) return fail(state, 'BAD_INPUT');
        const today = st.reports.filter((r) => r.resident === a.resident && r.day === st.day).length;
        if (today >= REPORTS_PER_DAY) return fail(state, 'REPORT_LIMIT');
        const rep = { id: 'R' + (++st.seq), day: st.day, resident: a.resident, shop: a.shop, slot: a.slot,
          reason: a.reason ?? REPORT_REASONS[0], photo: !!a.photo, confirmed: null };
        st.reports.push(rep);
        return done(st, { report: rep, left: REPORTS_PER_DAY - today - 1 },
          `신고 접수 · ${shop.name} ${slotOf(DATA, a.slot).lab} · ${rep.reason}`);
      }

      case 'REVIEW_REPORT': {
        const rep = st.reports.find((r) => r.id === a.id);
        if (!rep) return fail(state, 'NO_SUCH');
        if (rep.confirmed !== null) return fail(state, 'REPORT_REVIEWED');
        if (typeof a.confirmed !== 'boolean') return fail(state, 'BAD_INPUT');
        rep.confirmed = a.confirmed;
        rep.reviewDay = st.day;
        const shop = st.shops[rep.shop];
        if (rep.confirmed) shop.penalty = { since: shop.penalty?.since ?? st.day, lastReport: st.day, clean: 0 };
        return done(st, { report: rep }, `${shop.name} ${slotOf(DATA, rep.slot).lab} · ${rep.confirmed ? '위반 확인' : '조치 없음'}`);
      }

      // 기금 투표: 주민 1명 1표 (다시 투표하면 바뀜)
      case 'VOTE': {
        if (!VOTE_OPTIONS.some((o) => o.k === a.option)) return fail(state, 'BAD_INPUT');
        st.votes[a.zone] = st.votes[a.zone] || {};
        st.votes[a.zone][a.resident] = a.option;
        return done(st, { tally: tally(st, a.zone) });
      }

      // 영업 밤 마감: 산 예산은 그 밤에만 쓰고 원래 주인에게 돌아감, 안 팔린 매물 만료, 벌점 가게 무사고 밤 세기
      case 'END_NIGHT': {
        settleNight(st);
        // 토요일에는 CLOSE_WEEK도 정산한다. 영업일은 END_NIGHT에서만 넘어간다.
        for (const shop of Object.values(st.shops)) {
          const p = shop.penalty;
          if (!p) continue;
          p.clean = st.day - (p.lastReport ?? p.since); // 이전 원장에는 since만 저장됨
          if (p.clean >= PENALTY_CLEAN_NIGHTS) shop.penalty = null;
        }
        st.day += 1;
        openNight(DATA, st);
        return done(st, {}, `${st.day - 1}일째 밤 마감 · 산 예산 반납 · 안 팔린 매물 만료`);
      }

      // 주 마감: 이번 주 증가분을 넣고 다음 주 단계·예산을 정함.
      // a.inc = { zone: { slot: dB } }
      case 'CLOSE_WEEK': {
        settleNight(st);
        const changes = [];
        Object.keys(st.zones).forEach((zk) => {
          const z = DATA.zones[zk];
          DATA.slots.forEach((sl) => {
            const zs = st.zones[zk].slots[sl.k];
            const v = a.inc && a.inc[zk] && a.inc[zk][sl.k];
            if (typeof v === 'number') zs.history.push(v);
            const before = zs.level;
            zs.level = nextLevel(zs.history.slice(-4), sl.lim, zs.level);
            const target = Math.round(zs.baseSP * MULT[zs.level]);
            const cutOrAdd = applyBaseTotal(DATA, st, zk, sl.k, target);
            zs.newSold = 0;
            if (zs.level !== before) {
              changes.push({ zone: zk, slot: sl.k, from: before, to: zs.level, mult: MULT[zs.level], delta: cutOrAdd,
                newStopped: sl.k === z.newSlot && zs.level > 0 });
            }
          });
        });
        st.listings.forEach((l) => { if (l.status === 'open') l.status = 'expired'; });
        st.week += 1;
        openNight(DATA, st);
        const txt = changes.length
          ? changes.map((c) => `${DATA.zones[c.zone].name} ${slotOf(DATA, c.slot).lab} ×${c.mult}` + (c.newStopped ? ' · 신규 판매 중지' : '')).join(', ')
          : '바뀐 예산 없음';
        return done(st, { changes }, `${st.week - 1}주 마감 → ${txt}`);
      }

      default:
        return fail(state, 'BAD_INPUT', '알 수 없는 동작: ' + a.type);
    }
  }

  /** 기존(무상) 몫의 골목 합계를 target으로 맞춘다.
   *  줄일 때는 그 시간에 예산을 쓴(등록한) 가게에서 먼저 사용량 비율로 빼고, 모자라면 나머지에서.
   *  늘릴 때(회복)는 줄었던 비율대로 돌려준다(가게 수로 고르게). 바뀐 SP 반환. */
  function applyBaseTotal(DATA, st, zk, k, target) {
    const zs = st.zones[zk].slots[k];
    const shops = Object.values(st.shops).filter((s) => s.zone === zk);
    const cur = sum(shops.map((s) => s.hold[k]));
    let delta = target - cur;
    if (delta === 0 || !shops.length) { zs.totalSP = target; return 0; }
    if (delta < 0) {
      let cut = -delta;
      const users = shops.filter((s) => s.reg[k] > 0 && s.hold[k] > 0);
      // 비율대로 내림해 나누고, 남는 끝수는 1 SP씩 앞에서부터 고르게 (한 가게에 몰리지 않게)
      const takeFrom = (group, amount) => {
        const wt = (s) => s.reg[k] || s.hold[k];
        const w = sum(group.map(wt));
        const share = group.map((s) => Math.min(s.hold[k], Math.floor(amount * wt(s) / w)));
        let rest = amount - sum(share), moved = true;
        while (rest > 0 && moved) {
          moved = false;
          group.forEach((s, i) => { if (rest > 0 && share[i] < s.hold[k]) { share[i] += 1; rest -= 1; moved = true; } });
        }
        group.forEach((s, i) => { s.hold[k] -= share[i]; });
        return sum(share);
      };
      cut -= takeFrom(users, cut);
      if (cut > 0) cut -= takeFrom(shops.filter((s) => s.hold[k] > 0), cut);
    } else if (zs.maxHoldSP != null) {
      // 회복분은 한도에 여유가 있는 가게에만 나눠 준다.
      let left = delta;
      while (left > 0) {
        const eligible = shops.filter(s => s.hold[k] < zs.maxHoldSP);
        if (!eligible.length) break;
        const share = Math.max(1, Math.floor(left / eligible.length));
        for (const s of eligible) {
          const add = Math.min(share, left, zs.maxHoldSP - s.hold[k]);
          s.hold[k] += add;
          left -= add;
        }
      }
    } else {
      const each = Math.floor(delta / shops.length);
      let rest = delta - each * shops.length;
      shops.forEach((s) => { s.hold[k] += each + (rest > 0 ? 1 : 0); if (rest > 0) rest -= 1; });
    }
    zs.totalSP = target;
    return delta;
  }

  /** 그 밤의 거래를 정리: 사용권은 그 밤 한정이라 SP는 되돌리고 돈은 그대로 둔다. */
  function settleNight(st) {
    st.trades.forEach((t) => {
      if (t.settled) return;
      t.settled = true;
      st.shops[t.buyer].hold[t.slot] -= t.sp;
      if (t.kind === 'trade') st.shops[t.seller].hold[t.slot] += t.sp;
      else st.zones[t.zone].slots[t.slot].totalSP -= t.sp;
    });
    st.listings.forEach((l) => { if (l.status === 'open') l.status = 'expired'; });
  }

  /** 새 밤 열기: 등록은 지난번 그대로(줄어든 예산을 넘으면 맞춰 줄임), 남는 몫은 다시 자동 매물. */
  function openNight(DATA, st) {
    Object.values(st.shops).forEach((shop) => {
      DATA.slots.forEach((sl) => {
        const k = sl.k;
        const maxArea = Math.floor(usable(st, shop, k) / sl.hours);
        if (shop.reg[k] > maxArea) shop.reg[k] = maxArea;
        if (st.listings.some((l) => l.status === 'open' && l.seller === shop.id && l.slot === k)) return;
        if (!shop.selling || !shop.selling[k]) return;           // 등록을 줄여 둔 가게만
        const rest = sellable(DATA, st, shop.id, k);
        if (rest > 0) {
          const z = DATA.zones[shop.zone], L = st.zones[shop.zone].slots[k].level;
          newListing(st, { kind: 'trade', auto: true, seller: shop.id, zone: shop.zone, slot: k, sp: rest, unit: unitPrice(z.price, L) });
        }
      });
    });
  }

  function tally(st, zk) {
    const v = st.votes[zk] || {};
    const t = {};
    VOTE_OPTIONS.forEach((o) => { t[o.k] = 0; });
    Object.values(v).forEach((k) => { t[k] += 1; });
    return t;
  }

  /** 화면용 요약: 골목 한 곳의 슬롯별 상태 */
  function zoneView(DATA, st, zk) {
    const z = DATA.zones[zk];
    return DATA.slots.map((sl) => {
      const zs = st.zones[zk].slots[sl.k];
      const last4 = zs.history.slice(-4);
      return {
        k: sl.k, lab: sl.lab, lim: sl.lim, level: zs.level, mult: MULT[zs.level],
        last: zs.history[zs.history.length - 1], median4: median(last4),
        baseSP: zs.baseSP, totalSP: zs.totalSP, unit: unitPrice(z.price, zs.level),
        isNew: sl.k === z.newSlot, newOpen: sl.k === z.newSlot && zs.level === 0,
        newLeft: Math.max(0, zs.newSPWeek - zs.newSold), holdLimit: holdLimit(st, zk, sl.k),
      };
    });
  }

  const Engine = {
    MULT, SPLIT_TRADE, SPLIT_NEW, SURCHARGE, HOLD_LIMIT, REPORTS_PER_DAY, PENALTY, PENALTY_CLEAN_NIGHTS,
    VOTE_OPTIONS, REPORT_REASONS, ERR,
    median, increment, nextLevel, forecast, capSP, unitPrice, splitTrade, splitNew,
    salesShare, impact, compare, simulateWeeks,
    createState, reduce, sellable, holdLimit, usable, penaltyActive, tally, zoneView,
  };
  root.Engine = Engine;
  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
})(typeof window !== 'undefined' ? window : globalThis);
