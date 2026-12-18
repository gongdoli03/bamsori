/* 밤소리 예산 MVP — 화면. 규칙은 전부 engine.js, 여기서는 그리기와 버튼만. */
(function () {
  'use strict';
  const E = window.Engine, D = window.DATA;
  const KEY = Bam.ledgerKey;
  const $ = (id) => document.getElementById(id);
  const won = (v) => Math.round(v).toLocaleString('ko-KR') + '원';
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slotLab = (k) => D.slots.find((s) => s.k === k).lab;

  // 시범 주 증가분: 예선 시뮬레이션과 같은 식 (실측 4주 다음부터)
  const SIM = {};
  Object.keys(D.zones).forEach((zk) => { SIM[zk] = E.simulateWeeks(D.zones[zk], D.slots, D.sales, 'bam', { weeks: 12 }); });
  const PRE = D.zones.euljiro.inc['21-23'].length;

  // ── 상태 ────────────────────────────────────────────
  // 시연용 가상 주민 투표 (화면에 '가상'이라고 밝힘). 내 표는 'me-골목'.
  const SEED_VOTES = { euljiro: { window: 5, sleep: 4, clean: 2 }, sindang: { clean: 3, window: 2, sleep: 3 } };
  function seeded(s) {
    Object.keys(SEED_VOTES).forEach((zk) => {
      if (s.votes[zk] && Object.keys(s.votes[zk]).length) return;
      let i = 0;
      Object.keys(SEED_VOTES[zk]).forEach((opt) => {
        for (let j = 0; j < SEED_VOTES[zk][opt]; j++) {
          const r = E.reduce(D, s, { type: 'VOTE', zone: zk, resident: `v-${zk}-${++i}`, option: opt });
          if (r.ok) s = r.state;
        }
      });
    });
    return s;
  }
  let st = seeded(load() || E.createState(D));
  function currentTab() {
    const tab = location.hash.slice(1);
    if (tab === 'gov') return tab;
    if (window.Live) return tab === 'resident' ? 'resident' : 'merchant';
    if (tab === 'merchant' || tab === 'resident') location.replace(tab + '.html');
    return 'home';
  }
  const ui = { tab: currentTab(), join: false };
  function load() {
    try { const s = JSON.parse(localStorage.getItem(KEY)); return s && s.v === 1 ? s : null; } catch (e) { return null; }
  }
  function save() { if (NET.on) return; try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* 저장 못 해도 시연은 계속 */ } }

  // ── 원장 쓰기 ───────────────────────────────────────
  // 동작 묶음(items)을 차례로 reduce. 하나라도 막히면 아무것도 안 바뀐다.
  // 항목이 함수면 (직전 상태, 직전 결과)로 동작을 만든다 → 공유판에서 남이 먼저 적어도 새 원장 위에서 다시 만든다.
  function step(s, items) {
    const acts = [];
    let r = null;
    for (const it of items) {
      const a = typeof it === 'function' ? it(s, r) : it;
      if (!a) return { ok: false, msg: '그 사이 상황이 바뀌어 처리하지 않았습니다' };
      try { r = E.reduce(D, s, a); } catch (e) { return { ok: false, msg: '처리할 수 없는 동작입니다' }; }
      if (!r.ok) return r;
      s = r.state; acts.push(a);
    }
    return { ok: true, state: s, acts, result: r && r.result };
  }
  /** 화면에는 바로 반영. 공유판이면 서버에 적힐 때까지 '대기' 줄에 두고, 밀리면 onLost. */
  function commit(items, quiet, onLost) {
    const out = step(st, items);
    if (!out.ok) { if (!quiet) toast(out.msg, 'ng'); return out; }
    st = out.state;
    if (NET.on) { NET.pending.push({ items, onLost }); flush(); } else save();
    return out;
  }
  function dispatch(action, quiet) { return commit([action], quiet); }

  // ── 공유판 ──────────────────────────────────────────
  // 노트북의 공유판.py가 동작 순서만 적고, 모든 기기가 같은 순서로 engine을 다시 돌린다.
  const NET = { on: false, host: false, url: '', epoch: '', n: 0, base: null, pending: [], busy: false, online: true, devices: 0, dirty: false };
  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const fresh = () => seeded(E.createState(D));
  const lost = (it, msg) => { toast('다른 기기가 먼저 처리해 취소됨 · ' + msg, 'ng'); if (it.onLost) it.onLost(); };

  // 확정 원장(base) 위에 아직 안 적힌 내 동작을 다시 얹는다
  function refold() {
    let s = NET.base;
    NET.pending = NET.pending.filter((it) => {
      const o = step(s, it.items);
      if (!o.ok) { lost(it, o.msg); return false; }
      s = o.state; return true;
    });
    st = s;
    paint();
  }
  // 입력 중(슬라이더·선택)이면 손을 떼고 나서 다시 그린다
  function paint() {
    const a = document.activeElement;
    if (a && a.closest && a.closest('#view') && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) { NET.dirty = true; renderClock(); renderNet(); return; }
    NET.dirty = false;
    render();
  }
  function rebuild(epoch) {
    NET.epoch = epoch; NET.n = 0; NET.base = fresh();
  }
  // 서버에서 새 줄을 받아 base에 더한다. 받은 줄이 이미 아는 줄이면 건너뜀.
  async function pull(wait) {
    const r = await Net.log(NET.epoch, NET.n, wait);
    if (r.status !== 200 || !r.body || !Array.isArray(r.body.acts)) throw new Error('log ' + r.status);
    const b = r.body;
    NET.devices = b.devices || 0;
    let changed = false;
    if (b.epoch !== NET.epoch || b.n < NET.n) {
      const wasReset = !!NET.epoch && b.epoch !== NET.epoch;
      rebuild(b.epoch); changed = true;
      if (wasReset) { NET.pending = []; toast('노트북에서 체험을 처음 상태로 되돌렸습니다', 'ok'); }
    }
    const skip = NET.n - b.from;
    if (skip < 0) { rebuild(b.epoch); return pull(false); }
    b.acts.slice(skip).forEach((acts) => {
      const o = step(NET.base, acts);
      if (o.ok) NET.base = o.state;   // 막히는 줄은 모든 기기에서 똑같이 건너뛴다
      changed = true;
    });
    NET.n = Math.max(NET.n, b.n);
    return changed;
  }
  function setOnline(v) { if (NET.online !== v) { NET.online = v; renderNet(); } }

  // 대기 줄을 하나씩 서버에 적는다. 409(그 사이 남이 적음)면 새 원장을 받아 규칙을 다시 확인.
  async function flush() {
    if (NET.busy) return;
    NET.busy = true;
    try {
      while (NET.pending.length) {
        const it = NET.pending[0];
        const o = step(NET.base, it.items);
        if (!o.ok) { NET.pending.shift(); lost(it, o.msg); continue; }
        let r;
        try { r = await Net.act(NET.epoch, NET.n, o.acts); } catch (e) { setOnline(false); await sleep(1500); continue; }
        setOnline(true);
        if (r.status === 200) { NET.base = o.state; NET.n = r.body.n; NET.pending.shift(); continue; }
        if (r.status === 409) { try { await pull(false); } catch (e) { await sleep(800); } continue; }
        NET.pending.shift(); lost(it, (r.body && r.body.error) || '공유판이 받지 않았습니다');
      }
    } finally {
      NET.busy = false;
      refold();   // 그 사이 받은 남의 줄까지 화면에
    }
  }
  async function listen() {
    for (;;) {
      try { const changed = await pull(true); setOnline(true); if (changed && !NET.busy) refold(); }
      catch (e) { setOnline(false); await sleep(2000); }
    }
  }
  async function hostReset() {
    try {
      const r = await Net.reset();
      if (r.status !== 200) { toast((r.body && r.body.error) || '초기화하지 못했습니다', 'ng'); return; }
      rebuild(r.body.epoch); NET.pending = [];
      refold(); toast('공유판을 처음 상태로 되돌렸습니다 (지운 기록은 따로 보관)', 'ok');
    } catch (e) { toast('공유판 서버에 닿지 않습니다', 'ng'); }
  }

  // 머리의 연결 표시 + 참여 QR
  function renderNet() {
    const el = $('net');
    document.body.classList.toggle('net-guest', NET.on && !NET.host);
    if (!el) return;
    if (!NET.on) { el.hidden = true; return; }
    el.hidden = false;
    const wait = NET.pending.length;
    el.className = 'net ' + (NET.online ? 'on' : 'off');
    el.innerHTML = NET.online
      ? `<i></i><span class="nl">공유판 · </span>${NET.devices}대${wait ? ` · 보내는 중 ${wait}` : ''}`
      : `<i></i>연결 끊김${wait ? `<span class="nl"> · 대기 ${wait}</span>` : ''}`;
    el.title = NET.online ? '같은 기록을 보는 기기 수 (최근 40초). 눌러서 참여 QR 보기' : '공유판 서버에 닿지 않습니다. 다시 연결되면 대기 중인 동작을 보냅니다.';
    renderJoin();
  }
  function renderJoin() {
    let ov = $('joinOv');
    if (!ui.join || !NET.on || !NET.url) { if (ov) ov.remove(); return; }
    if (!ov) { ov = document.createElement('div'); ov.id = 'joinOv'; ov.className = 'qr-ov join-ov'; document.body.appendChild(ov); }
    const box = (page, title, what) => {
      let code = '';
      try { code = window.QR.svg(NET.url + '/' + page, { label: title + ' QR 코드' }); } catch (e) { code = ''; }
      return `<div class="join-q"><div class="qr-img">${code}</div><b>${title}</b><span>${what}</span></div>`;
    };
    ov.innerHTML = `<div class="join-box">
      <h2>휴대폰으로 함께 쓰기</h2>
      <p class="u">${esc(NET.url.replace(/^https?:\/\//, ''))}</p>
      <div class="join-qs">${box('merchant.html', '사장님 앱', '야외 자리 관리 · 자리 구매 · 정산')}${box('resident.html', '주민 앱', '소음 예보 · 야장 신고 · 동네 기금')}</div>
      <p>노트북과 같은 Wi-Fi에서 열립니다. 폰에서 한 거래·신고가 노트북 자치구 화면에 바로 반영됩니다.</p>
      <p class="x">아무 곳이나 누르면 닫힘</p></div>`;
  }
  document.addEventListener('focusout', () => { if (NET.dirty) setTimeout(() => { if (NET.dirty) paint(); }, 0); });

  async function boot() {
    if (!window.Net || !/^https?:$/.test(location.protocol)) { render(); return; }   // file:// → 바로 혼자 쓰는 모드
    const h = await window.Net.hello();
    if (h) {
      NET.on = true; NET.host = !!h.host; NET.url = h.url || ''; NET.devices = h.devices || 0;
      rebuild(h.epoch);
      try { await pull(false); } catch (e) { NET.online = false; }
      st = NET.base;
      listen();
    }
    render();
  }

  let toastTimer = null;
  function toast(msg, kind) {
    const t = $('toast');
    t.textContent = msg; t.className = 'toast ' + (kind || ''); t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
  }

  // 금·토 두 밤이 한 주
  const nightName = () => ((st.day - 1) % 2 === 0 ? '금요일 밤' : '토요일 밤');
  function renderClock() {
    $('when').innerHTML = `시범 ${st.week}주 · ${nightName()}<small>${st.day}번째 영업 밤</small>`;
  }

  // ── 상인 탭 ─────────────────────────────────────────
  function shopsOf(zk) { return Object.values(st.shops).filter((s) => s.zone === zk); }
  const sign = (v) => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v).toFixed(1);

  const pct = (v) => (v * 100).toFixed(1) + '%';
  // 화면 말: SP(1㎡·1시간) → 2시간 시간대의 야외 면적(㎡), ×0.8 → 20% 축소
  const area = (sp) => sp / 2;                                    // 2시간 시간대의 SP → ㎡
  const m2 = (a) => (a % 1 ? a.toFixed(1) : a) + '㎡';
  const cutTxt = (m) => (m >= 1 ? '원래대로' : Math.round((1 - m) * 100) + '% 축소');
  /** 엔진 기록 문장을 쉬운 말로 (엔진은 그대로 둔다) */
  const plain = (t) => String(t)
    .replace(/옥외 (\d+)㎡ 등록/g, (_, a) => `야외 ${a}㎡로 저장`)
    .replace(/(\d+) SP/g, (_, a) => m2(area(Number(a))))
    .replace(/×(0?\.\d+|1)\b/g, (_, m) => cutTxt(Number(m)))
    .replace(/자동 매물/g, '자동 판매').replace(/매물/g, '자리').replace(/신규 예산/g, '신규 자리')
    .replace(/산 예산 반납/g, '산 자리 반납').replace(/만료/g, '정리').replace(/몫/g, '자리')
    .replace(/바뀐 예산 없음/g, '바뀐 시간대 없음').replace(/판매 등록/g, '판매 시작');
  const zoneKeys = () => Object.keys(D.zones);

  function slotVerdict(zk, v) {
    const z = D.zones[zk], base = z.baseSlots.includes(v.k);
    if (!base && !v.isNew) return { t: '영업 제한', c: '' };
    if (!base) return v.newOpen ? { t: '새 자리 판매', c: 'fly' } : { t: '판매 중지', c: 'hot' };
    if (v.level) return { t: `${cutTxt(v.mult)} (${v.level}단계)`, c: 'hot' };
    return v.median4 > v.lim ? { t: '기준 초과', c: 'amb' } : { t: '그대로', c: 'fly' };
  }

  // 판정 이력: 11월 실측 4주 + 시범 주. 막대 = 주말 − 평일 증가분, 선 = 기준
  function histBars(hist, lim) {
    const lo = -2, hi = 12, y = (v) => (1 - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * 100, z0 = y(0);
    return `<div class="gv-h" aria-label="주별 주말 소음">${hist.map((v, i) => `<i class="${v > lim ? 'over' : ''} ${i >= PRE ? 'pilot' : ''}" title="${i < PRE ? '11월 ' + (i + 1) + '주' : '시범 ' + (i - PRE + 1) + '주'} ${sign(v)}dB" style="top:${Math.min(y(v), z0)}%;height:${Math.max(2, Math.abs(z0 - y(v)))}%;left:${i / Math.max(hist.length, 8) * 100}%;width:${100 / Math.max(hist.length, 8) - 2}%"></i>`).join('')}
      <em style="top:${y(lim)}%"></em></div>`;
  }

  function penaltySummary(shops) {
    const affected = shops.filter((s) => s.penalty);
    const active = affected.filter((s) => E.penaltyActive(st, s)).length;
    const pending = affected.length - active;
    return [active && `${cutTxt(E.PENALTY)} 중 ${active}곳`,
      pending && `다음 영업일부터 ${cutTxt(E.PENALTY)} ${pending}곳`].filter(Boolean).join(' · ');
  }

  function zoneCard(zk) {
    const z = D.zones[zk], f = st.funds[zk], views = E.zoneView(D, st, zk);
    const trades = st.trades.filter((t) => t.zone === zk);
    const reps = st.reports.filter((r) => st.shops[r.shop].zone === zk);
    const pen = penaltySummary(shopsOf(zk));
    const weeks = st.week - 1;
    return `<section class="card gv-z" aria-labelledby="gz-${zk}">
      <div class="gv-zh"><div><h2 id="gz-${zk}">${z.name} <span class="tag">${z.type}</span></h2>
        <p class="sub">${z.dong} · ${z.zoning} · 가게 ${D.shopsPerZone}곳 · 기준가 1㎡·1시간 ${won(z.price)}</p></div>
        <div class="gv-wk num">11월 실측 4주${weeks ? ` + 시범 ${weeks}주` : ''}</div></div>
      <table class="gv-t num"><thead><tr><th>시간대</th><th>주별 소음 (주말 − 평일)</th><th class="r">가운데 값</th><th class="r">기준</th><th>이번 주</th><th class="r">야외 면적</th></tr></thead><tbody>${views.map((v) => {
        const vd = slotVerdict(zk, v), hist = st.zones[zk].slots[v.k].history;
        const closed = !z.baseSlots.includes(v.k) && !v.isNew;
        const tot = v.isNew && !z.baseSlots.includes(v.k)
          ? (v.newOpen ? `+${m2(st.zones[zk].slots[v.k].newSPWeek / 4)} (금·토)` : '0㎡')
          : closed ? '—' : `${area(v.totalSP)} / ${m2(area(v.baseSP))}`;
        return `<tr class="${v.level ? 'over' : ''}"><td>${v.lab}</td><td>${histBars(hist, v.lim)}</td>
          <td class="r ${v.median4 > v.lim ? 'hot' : ''}"><b>${sign(v.median4)}</b></td><td class="r">+${v.lim}</td>
          <td><span class="tag ${vd.c}">${vd.t}</span></td><td class="r">${tot}</td></tr>`;
      }).join('')}</tbody></table>
      ${Bam.hoursNotice(zk)}
      <div class="gv-zf">
        <div><span>거래</span><b class="num">${trades.length}건 · ${m2(area(trades.reduce((a, t) => a + t.sp, 0)))}</b></div>
        <div><span>주민 기금</span><b class="num fly">${won(f.resident)}</b></div>
        <div><span>관리비</span><b class="num">${won(f.mgmt)}</b></div>
        <div><span>위반 확인 / 접수</span><b class="num">${reps.filter((r) => r.confirmed).length} / ${reps.length}건${pen ? ` · <em class="amb">${pen}</em>` : ''}</b></div>
      </div>
    </section>`;
  }

  function euljiroLevels() {
    const lv = {};
    E.zoneView(D, st, 'euljiro').forEach((v) => { lv[v.k] = v.level; });
    return lv;
  }

  function govKpis() {
    const cmp = E.compare(euljiroLevels(), D.sales);
    let over = 0, all = 0;
    zoneKeys().forEach((zk) => E.zoneView(D, st, zk).forEach((v) => {
      const z = D.zones[zk];
      if (!z.baseSlots.includes(v.k) && !v.isNew) return;
      all += 1; if (v.level) over += 1;
    }));
    const reps = st.reports, conf = reps.filter((r) => r.confirmed).length;
    const pen = penaltySummary(Object.values(st.shops));
    const fund = zoneKeys().reduce((a, zk) => a + st.funds[zk].resident, 0);
    return `<div class="gv-k">
      <div class="card"><span>을지로 야간 매출 영향 비중</span><strong class="num">${pct(cmp.bam)}</strong><em>23시 일괄 금지라면 <b class="hot">${pct(cmp.banAll)}</b></em></div>
      <div class="card"><span>소음 기준 초과로 축소된 시간대</span><strong class="num ${over ? 'hot' : 'fly'}">${over} / ${all}</strong><em>나머지는 그대로 · 조용해지면 한 단계씩 회복</em></div>
      <div class="card"><span>위반 확인 / 신고 접수</span><strong class="num">${conf} / ${reps.length}건</strong><em>${pen || '확인 대기 ' + reps.filter(r => r.confirmed === null).length + '건'}</em></div>
      <div class="card"><span>누적 주민 기금</span><strong class="num fly">${won(fund)}</strong><em>두 골목 합계 · 사용처는 주민 투표</em></div>
    </div>`;
  }

  function reviewQueue() {
    const pending = st.reports.filter(r => r.confirmed === null);
    if (!pending.length) return '';
    return `<section class="card review-queue" aria-labelledby="qTitle">
      <h2 id="qTitle">주민 신고 <span class="tag">확인 대기 ${pending.length}건</span></h2>
      ${pending.map(r => {
        const shop = st.shops[r.shop];
        return `<article class="review-case">
          <div><b>${esc(shop.name)} · ${esc(shop.kind || D.zones[shop.zone].name)}　${esc(r.reason)}</b>
          <p>${esc(D.zones[shop.zone].name)} · ${r.day}번째 밤 · ${slotLab(r.slot)}${r.photo ? ' · 모의 사진 첨부' : ''}</p></div>
          ${NET.on && !NET.host ? '<span class="tag">노트북에서 처리</span>' :
            `<div class="review-buttons"><button class="btn sm" data-review="${esc(r.id)}" data-action="dismiss">조치 없음</button>
            <button class="btn sm go" data-review="${esc(r.id)}" data-action="confirm">위반 확인</button></div>`}
        </article>`;
      }).join('')}
    </section>`;
  }

  function reportLog() {
    const reps = st.reports.filter(r => r.confirmed !== null).slice(-8).reverse();
    const rows = reps.map((r) => {
      const s = st.shops[r.shop];
      let state = '<span class="tag">조치 없음</span>';
      if (r.confirmed) {
        if (!s.penalty || (r.reviewDay ?? r.day) < s.penalty.since) state = '<span class="tag fly">회복</span>';
        else if (!E.penaltyActive(st, s)) state = `<span class="tag amb">다음 영업일부터 ${cutTxt(E.PENALTY)}</span>`;
        else state = `<span class="tag amb">${cutTxt(E.PENALTY)} 중 · 무사고 ${s.penalty.clean}/${E.PENALTY_CLEAN_NIGHTS}회</span>`;
      }
      return `<tr><td>${r.day}번째 밤</td><td>${esc(D.zones[s.zone].name)} · ${esc(s.name)}</td><td>${slotLab(r.slot)}</td>
        <td>${esc(r.reason)}</td><td>${state}</td></tr>`;
    }).join('');
    return `<section class="card" aria-labelledby="h-rep">
      <h2 id="h-rep">신고 처리 내역</h2>
      ${rows ? `<table class="mkt num"><thead><tr><th>접수</th><th>가게</th><th>시간대</th><th>사유</th><th>조치</th></tr></thead><tbody>${rows}</tbody></table>`
        : '<div class="empty">처리한 신고가 없습니다.</div>'}
      <h2 style="margin-top:16px">최근 기록</h2>
      <ul class="log">${st.log.slice(-6).reverse().map((l) => `<li><b>${l.day}번째 밤</b>${esc(plain(l.text))}</li>`).join('') || '<li>아직 기록이 없습니다.</li>'}</ul>
    </section>`;
  }

  function govRules() {
    const slots = D.slots.map((s) => `${s.lab} +${s.lim}dB`).join(' · ');
    const rows = [
      ['단위', '1 SP = 야외 영업 면적 1㎡ × 1시간 · 화면의 ㎡는 2시간 시간대마다 펴는 면적'],
      ['골목 총량 (첫날)', `지금 펴는 만큼 그대로 · 가게 ${D.shopsPerZone}곳 × ${D.shopBaseArea}㎡ = 시간대마다 ${D.shopsPerZone * D.shopBaseArea}㎡`],
      ['소음 기준 (주말 밤이 평일 밤보다)', slots],
      ['판정', '최근 4주 가운데 값이 기준을 넘으면 다음 주 그 시간만 20% 축소, 최대 두 단계(36% 축소)'],
      ['신규 자리', zoneKeys().filter((zk) => D.zones[zk].newSPWeek).map((zk) => `${D.zones[zk].name} ${slotLab(D.zones[zk].newSlot)} 금·토 밤마다 ${m2(D.zones[zk].newSPWeek / 4)}`).join(' · ')],
      ['분배', '가게끼리 거래: 판매 가게 70 · 주민 기금 15 · 관리비 10 · 운영비 5 / 신규 자리: 주민 기금 60 · 관리비 30 · 운영비 10'],
      ['독점·신고', `한 가게 최대 보유 골목 전체의 30% · 신고 하루 ${E.REPORTS_PER_DAY}회 · 문제없이 ${E.PENALTY_CLEAN_NIGHTS}번 영업하면 회복`],
    ];
    return `<section class="card" aria-labelledby="h-rule">
      <h2 id="h-rule">구청이 정하는 값</h2>
      <p class="sub">협약(상생협의체)과 조례 특례로 시범 전에 정하고, 시범 중에는 바꾸지 않습니다. 구청은 돈을 걷지 않습니다.</p>
      <dl class="gv-dl">${rows.map((r) => `<dt>${r[0]}</dt><dd>${r[1]}</dd>`).join('')}</dl>
    </section>`;
  }

  function weeklyReport() {
    const lines = [`[밤소리 예산 주간 보고] 시범 ${st.week}주 · ${st.day}번째 영업 밤 기준`];
    zoneKeys().forEach((zk) => {
      const z = D.zones[zk], views = E.zoneView(D, st, zk);
      const cut = views.filter((v) => v.level && z.baseSlots.includes(v.k)).map((v) => `${v.lab} ${cutTxt(v.mult)}`);
      const nw = views.find((v) => v.isNew && !z.baseSlots.includes(v.k));
      const trades = st.trades.filter((t) => t.zone === zk);
      const reps = st.reports.filter((r) => st.shops[r.shop].zone === zk);
      lines.push(`- ${z.name}(${z.type}): ${cut.length ? cut.join(', ') : '기준 이내, 그대로'}` +
        (nw ? ` / 새 자리 ${nw.lab} ${nw.newOpen ? '판매 중' : '판매 중지'}` : '') +
        ` / 거래 ${trades.length}건 / 주민 기금 ${won(st.funds[zk].resident)} / 위반 확인 ${reps.filter((r) => r.confirmed).length}건(접수 ${reps.length})`);
    });
    const cmp = E.compare(euljiroLevels(), D.sales);
    lines.push(`- 을지로12길 영향받는 밤 야외 매출 ${pct(cmp.bam)} (23시 일괄 금지 시 ${pct(cmp.banAll)})`);
    lines.push('※ 시범 주 소음값은 시뮬레이션(가정), 11월 4주는 S-DoT 실측');
    return lines.join('\n');
  }

  function renderGov() {
    const report = weeklyReport();
    $('view').innerHTML = `
      <div class="gv-top"><div><p>${Bam.icon('pin',16)} 서울 중구 · 시범 구역 2곳</p><h2>야간 영업 현황</h2></div><span>11월 4주 실측 · 시범 주 시뮬레이션</span></div>
      ${govKpis()}
      ${reviewQueue()}
      <div class="g2 gv-zs">${zoneKeys().map(zoneCard).join('')}</div>
      <div class="g2" style="margin-top:14px">${reportLog()}<div class="gv-side">${govRules()}
        <section class="card" aria-labelledby="h-wr" style="margin-top:14px"><h2 id="h-wr">주간 보고서</h2>
          <textarea id="gvReport" class="gv-rep" readonly rows="${report.split('\n').length + 1}">${esc(report)}</textarea>
          <button class="btn sm go" id="gvCopy">보고서 복사</button></section></div></div>`;
    document.querySelectorAll('.gv-k .card').forEach((el,i)=>el.insertAdjacentHTML('afterbegin',Bam.icon(['chart','sound','flag','wallet'][i],19)));
    document.querySelectorAll('.gv-z,.card[aria-labelledby="h-rep"]').forEach(el=>{
      const t=el.querySelector('table');
      if(t){ const scroller=document.createElement('div');scroller.className='table-scroll';t.before(scroller);scroller.append(t); }
    });
  }

  function copyReport() {
    const ta = $('gvReport');
    const fallback = () => { ta.select(); try { document.execCommand('copy'); toast('보고서를 복사했습니다', 'ok'); } catch (e) { toast('복사하지 못했습니다. 직접 선택해 복사하세요.', 'ng'); } };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(ta.value).then(() => toast('보고서를 복사했습니다', 'ok'), fallback);
    else fallback();
  }

  // ── 처음 화면 ───────────────────────────────────────
  // 역할별 골목 건물
  function building(kind) {
    const shop=kind==='shop', gov=kind==='gov';
    const c=gov?'#4169c6':shop?'#ed7047':'#239882';
    const facade=gov?`<path fill="#8ca9e5" d="M16 42h84v44H16z"/><path d="M16 44h84M13 86h90M11 92h94" stroke="#274885" stroke-width="5"/>
      ${[19,38,57,76,92].map(x=>`<path fill="#fff" d="M${x} 46h6v37h-6z"/>`).join('')}
      <path fill="#385ba1" d="M8 43 58 16l50 27Z"/><path fill="#d8e4fa" d="M21 40 58 21l37 19Z"/><circle cx="58" cy="33" r="5" fill="#fff" stroke="#5480d7" stroke-width="2"/>
      <path stroke="#294782" stroke-width="2" d="M58 17V3"/><path fill="#f19d46" d="M59 3h17l-4 5 4 4H59z"/>`
      :shop?`<rect x="18" y="27" width="78" height="63" rx="3" fill="#ffdc9c"/><path fill="#774a47" d="M23 46h66v44H23z"/><path fill="#283e63" d="M26 49h39v29H26zm44 0h16v41H70z"/><path fill="#ffcf69" d="M29 54h14v20H29zm17 0h16v20H46zm27 0h10v17H73z"/>
      ${Array.from({length:7},(_,i)=>`<path fill="${i%2?'#fff2cf':c}" d="M${18+i*11} 27h11l${(i-2)*2} 17q0 12-6.5 12t-6.5-12Z"/>`).join('')}<rect x="18" y="21" width="78" height="8" rx="3" fill="#a9473d"/><rect x="39" y="12" width="36" height="12" rx="3" fill="#fff4db" stroke="#dd7042" stroke-width="3"/><path d="M34 92V81m22 0v11m-29-11h36" stroke="#72432a" stroke-width="4"/>`
      :`<path fill="#6cb9a9" d="M17 89V37h34V13h37v76Z"/><path fill="#b5e7d5" d="M12 89V36h30V13h34v76Z"/><path stroke="#245667" stroke-width="5" d="M10 36h33m-4-23h51"/><path fill="#236478" d="M23 90V72h11v18m18 0V72h12v18"/>
      ${[20,33,48,61].map((x,i)=>[24,43,59].filter(y=>i>1||y>25).map(y=>`<rect width="8" height="9" rx="1" x="${x}" y="${y}" fill="${(x+y)%2?'#ffe18a':'#2d6c83'}"/>`).join('')).join('')}` ;
    return `<svg class="building" viewBox="0 0 120 104" aria-hidden="true"><ellipse cx="60" cy="94" rx="55" ry="6" fill="${c}" opacity=".16"/><circle cx="55" cy="55" r="44" fill="${c}" opacity=".1"/>${facade}<path d="M99 94V73" stroke="#544033" stroke-width="4"/><rect x="91" y="51" width="17" height="32" rx="9" fill="#368970"/><circle cx="105" cy="73" r="8" fill="#78b470"/><path d="M7 91q-2-10 7-10 4-13 10 0 9 0 5 10" fill="#459475"/><path d="M20 13v10m-5-5h10M101 22v8m-4-4h8" stroke="#f6b743" stroke-width="3" stroke-linecap="round"/></svg>`;
  }
  function renderHome() {
    const card=(href,kind,title,desc)=>`<a class="hm-card ${kind}" href="${href}"><div><b>${title} ${Bam.icon('next',17)}</b><span>${desc}</span></div>${building(kind)}</a>`;
    $('view').innerHTML = `
      <section class="hm">
        <div class="hm-hero">
          <div>
            <p class="hm-kick">${Bam.icon('pin',18)} 서울 중구 · 을지로12길과 신당5동</p>
            <h1>조용한 골목에<br> 더 긴 <em>밤을.</em></h1>
            <p class="hm-lead">남는 야외 자리를 이웃과 거래하고 수익을 주민과 나눠요.</p>
          </div>
        </div>
        <div class="hm-roles"><h2>어떤 역할로 시작할까요?</h2><span>체험용 · 실제 결제와 민원 접수는 없어요</span></div>
        <div class="hm-grid">
          ${card('merchant.html','shop','사장님으로 시작하기','야외 자리 등록 · 구매 · 정산')}
          ${card('resident.html','house','주민으로 시작하기','소음 예보 · 신고 · 기금 투표')}
          ${card('#gov','gov','자치구 관리자로 시작하기','소음 판정 · 거래 현황 · 주간 보고')}
        </div>
      </section>`;
  }

  function render() {
    document.querySelectorAll('[data-tab]').forEach((tab) => {
      if (tab.dataset.tab === ui.tab) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });
    document.body.classList.toggle('mode-gov', ui.tab === 'gov');
    document.body.classList.toggle('mode-home', ui.tab === 'home');
    document.body.classList.toggle('mode-phones', ui.tab === 'merchant' || ui.tab === 'resident');
    renderClock();
    renderNet();
    if (ui.tab === 'home') renderHome();
    else if (ui.tab === 'gov') {
      delete $('view').dataset.phones;
      renderGov();
    } else window.Live.renderPhones(ui.tab);
  }

  // ── 동작 ────────────────────────────────────────────
  function endNight() {
    const day = st.day, sat = (day - 1) % 2 === 1;
    // 밤 마감과 주 마감은 한 묶음. 같은 밤을 두 번 넘기지 않도록 그 밤일 때만.
    const items = [(s) => (s.day === day ? { type: 'END_NIGHT' } : null)];
    if (sat) items.push((s) => {
      const t = PRE + s.week - 1;                   // 이번 시범 주의 센서 값
      const inc = {};
      Object.keys(D.zones).forEach((zk) => { inc[zk] = SIM[zk][t] ? SIM[zk][t].inc : {}; });
      return { type: 'CLOSE_WEEK', inc };
    });
    const r = commit(items);
    if (!r.ok) return;
    let msg = '밤 마감 · 산 자리는 반납하고, 안 팔린 자리는 정리했어요';
    if (sat) {
      const ch = r.result.changes || [];
      msg = `주 마감 · 센서 판정 → ` + (ch.length ? ch.map((c) => `${D.zones[c.zone].name} ${slotLab(c.slot)} ${cutTxt(c.mult)}${c.newStopped ? ' (새 자리 판매 중지)' : ''}`).join(', ') : '바뀐 시간대 없음');
    }
    render();
    toast(msg, 'ok');
  }

  document.addEventListener('click', (e) => {
    if (ui.join && e.target.closest('#joinOv')) { ui.join = false; renderJoin(); return; }
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.review && ui.tab === 'gov' && (!NET.on || NET.host)) {
      const confirmed = b.dataset.action === 'confirm';
      const result = dispatch({ type: 'REVIEW_REPORT', id: b.dataset.review, confirmed });
      if (result.ok) {
        render();
        toast(confirmed ? '위반 확인 · 다음 영업일부터 한도 20% 축소' : '조치 없이 종료했어요', 'ok');
      }
      return;
    }
    if (b.id === 'gvCopy') { copyReport(); return; }
    if (b.id === 'endNight') { endNight(); return; }
    if (b.id === 'net') { ui.join = !ui.join; renderJoin(); return; }
    if (b.id === 'reset') {
      if (!confirm(NET.on ? '공유판을 처음 상태로 되돌릴까요? 연결된 모든 기기의 거래·기금·신고가 지워집니다. (지운 기록은 파일로 보관)' : '체험을 처음 상태로 되돌릴까요? 거래·기금·신고가 모두 지워집니다.')) return;
      if (NET.on) { hostReset(); return; }
      st = seeded(E.createState(D)); save(); render(); toast('처음 상태로 되돌렸습니다', 'ok');
    }
  });

  window.addEventListener('hashchange', () => {
    const next = currentTab();
    if (next !== ui.tab) { ui.tab = next; render(); window.scrollTo(0, 0); }
  });

  // 브라우저 뒤로 가기로 복원된 화면에도 다른 역할의 최신 기록을 반영한다.
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted || NET.on) return;
    st = seeded(load() || E.createState(D));
    render();
  });

  // 혼자 쓰는 모드: 상인·주민 탭 안의 앱(같은 브라우저)이 기록을 바꾸면 따라간다
  window.addEventListener('storage', (e) => {
    if (NET.on || e.key !== KEY) return;
    st = seeded(load() || E.createState(D));
    if (ui.tab === 'gov') render(); else { renderClock(); renderNet(); }
  });

  boot();
})();
