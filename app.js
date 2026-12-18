/* 밤소리 예산 MVP — 화면. 규칙은 전부 engine.js, 여기서는 그리기와 버튼만. */
(function () {
  'use strict';
  const E = window.Engine, D = window.DATA;
  const KEY = 'bamsori-mvp-v1';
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
  if (new URLSearchParams(location.search).has('pdf')) document.body.classList.add('pdf');   // 발표자료 PDF 캡처용: 머리·조작 줄 숨김
  let st = seeded(load() || E.createState(D));
  const startTab = (location.hash || '').replace('#', '');
  const ui = { tab: ['home', 'demo', 'gov', 'merchant', 'resident'].includes(startTab) ? startTab : 'home', join: false };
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
    if (ui.tab === 'demo') { renderClock(); renderNet(); } else render();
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
      if (wasReset) { NET.pending = []; toast('노트북에서 시연을 처음 상태로 되돌렸습니다', 'ok'); }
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
      if (NET.host && NET.url) window.BAMSORI_URL = NET.url;   // 발표 마지막 장 QR도 공유판 주소로
      window.BAMSORI_SHARED = true;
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

  // ── 상인·주민 탭: 휴대폰 앱을 그대로 띄운다 (같은 브라우저라 기록도 같이 움직인다) ──
  const PHONES = {
    merchant: { title: '사장님 앱', page: 'merchant.html', what: '오늘 펼 야외 면적을 정하고, 남는 자리를 팔거나 이웃 자리를 사요.',
      phones: [['merchant.html?shop=A', '상인 A'], ['merchant.html?shop=B', '상인 B']],
      tip: '상인 A에서 야외 면적을 줄여 저장하면, 상인 B의 자리 구매에 바로 올라와요.' },
    resident: { title: '주민 앱', page: 'resident.html', what: '오늘 밤 소음 예보를 보고, 야장을 신고하고, 동네 기금 쓰임새에 투표해요.',
      phones: [['resident.html?zone=euljiro', '주민 · 을지로'], ['merchant.html?shop=A', '상인 A · 신고받는 가게']],
      tip: '주민이 상인 A를 신고하면, 확인되는 순간 상인 A의 다음 영업 밤 자리가 줄어요.' },
  };
  function renderPhones(kind) {
    const v = $('view'), P = PHONES[kind];
    if (v.dataset.phones === kind) return;            // 이미 떠 있으면 다시 그리지 않는다 (앱 안 화면 유지)
    v.dataset.phones = kind;
    v.innerHTML = `<section class="ph">
      <div class="ph-side">
        <h1>${P.title}</h1>
        <p>${P.what}</p>
        <p class="ph-tip">${P.tip}</p>
        <a class="ph-open" href="${P.page}" target="_blank" rel="noopener">새 창으로 열기</a>
        <p class="ph-note">휴대폰에서는 발표 화면에서 Q를 누르면 나오는 QR로 열 수 있어요.</p>
      </div>
      <div class="ph-row">${P.phones.map(([src, lab]) => `<figure class="ph-dev">
        <figcaption>${esc(lab)}</figcaption>
        <div class="ph-frame"><iframe src="${src}" title="${esc(lab)} 화면" loading="lazy"></iframe></div>
      </figure>`).join('')}</div>
    </section>`;
  }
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
    if (!base && !v.isNew) return { t: '23시 이후 금지', c: '' };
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

  function zoneCard(zk) {
    const z = D.zones[zk], f = st.funds[zk], views = E.zoneView(D, st, zk);
    const trades = st.trades.filter((t) => t.zone === zk);
    const reps = st.reports.filter((r) => st.shops[r.shop].zone === zk);
    const pen = shopsOf(zk).filter((s) => s.penalty);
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
      <div class="gv-zf">
        <div><span>거래</span><b class="num">${trades.length}건 · ${m2(area(trades.reduce((a, t) => a + t.sp, 0)))}</b></div>
        <div><span>주민 기금</span><b class="num fly">${won(f.resident)}</b></div>
        <div><span>관리비</span><b class="num">${won(f.mgmt)}</b></div>
        <div><span>신고 확인 / 접수</span><b class="num">${reps.filter((r) => r.confirmed).length} / ${reps.length}건${pen.length ? ` · <em class="amb">20% 축소 ${pen.length}곳</em>` : ''}</b></div>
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
    const pen = Object.values(st.shops).filter((s) => s.penalty).length;
    const fund = zoneKeys().reduce((a, zk) => a + st.funds[zk].resident, 0);
    return `<div class="gv-k">
      <div class="card"><span>을지로12길 · 지금 판정으로 줄어드는 밤 야외 매출</span><strong class="num">${pct(cmp.bam)}</strong><em>23시 일괄 금지라면 <b class="hot">${pct(cmp.banAll)}</b></em></div>
      <div class="card"><span>기준을 넘어 줄인 시간대</span><strong class="num ${over ? 'hot' : 'fly'}">${over} / ${all}</strong><em>나머지는 그대로 · 조용해지면 한 단계씩 회복</em></div>
      <div class="card"><span>주민 신고 확인 / 접수</span><strong class="num">${conf} / ${reps.length}건</strong><em>${pen ? `그 가게만 20% 축소 · 지금 ${pen}곳` : '조치 중인 가게 없음'} · 사전 등록과 자동 대조</em></div>
      <div class="card"><span>주민 기금 (두 골목)</span><strong class="num fly">${won(fund)}</strong><em>구청 수입 아님 · 용처는 주민 투표</em></div>
    </div>`;
  }

  function reportLog() {
    const reps = st.reports.slice().reverse().slice(0, 8);
    const rows = reps.map((r) => {
      const s = st.shops[r.shop];
      const state = !r.confirmed ? '<span class="tag">조치 없음</span>'
        : s.penalty && s.penalty.since >= r.day ? `<span class="tag amb">20% 축소 · 문제없이 ${s.penalty.clean}/${E.PENALTY_CLEAN_NIGHTS}밤</span>` : '<span class="tag fly">회복</span>';
      return `<tr><td>${r.day}번째 밤</td><td>${esc(D.zones[s.zone].name)} · ${esc(s.name)}</td><td>${slotLab(r.slot)}</td>
        <td class="r">${m2(r.observedArea)}${r.photo ? '' : ' (사진 없음)'}</td><td>${r.confirmed ? `<b class="hot">${esc(plain(r.reason))}</b>` : esc(plain(r.reason))}</td><td>${state}</td></tr>`;
    }).join('');
    return `<section class="card" aria-labelledby="h-rep">
      <h2 id="h-rep">신고 · 조치 기록</h2>
      <p class="sub">주민 사진 신고를 가게 사전 등록과 자동 대조합니다. 신고자 정보는 상인에게 보이지 않습니다. 구청은 결과만 봅니다.</p>
      ${rows ? `<table class="mkt num"><thead><tr><th>접수</th><th>가게</th><th>시간대</th><th class="r">사진 속 면적</th><th>대조</th><th>조치</th></tr></thead><tbody>${rows}</tbody></table>`
        : '<div class="empty">아직 접수된 신고가 없습니다. 주민 탭에서 사진 신고를 넣어 볼 수 있습니다.</div>'}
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
        ` / 거래 ${trades.length}건 / 주민 기금 ${won(st.funds[zk].resident)} / 신고 확인 ${reps.filter((r) => r.confirmed).length}건(접수 ${reps.length})`);
    });
    const cmp = E.compare(euljiroLevels(), D.sales);
    lines.push(`- 을지로12길 영향받는 밤 야외 매출 ${pct(cmp.bam)} (23시 일괄 금지 시 ${pct(cmp.banAll)})`);
    lines.push('※ 시범 주 소음값은 시뮬레이션(가정), 11월 4주는 S-DoT 실측');
    return lines.join('\n');
  }

  function renderGov() {
    const report = weeklyReport();
    $('view').innerHTML = `
      <div class="gv-top"><div><h2>중구청 · 시범 구역 2곳</h2>
        <p class="sub">구청은 골목 총량과 소음 기준만 정합니다. 센서 판정, 자리 조정, 거래 분배, 신고 대조는 매주 자동으로 처리되고, 여기서는 결과만 봅니다.</p></div></div>
      ${govKpis()}
      <div class="g2 gv-zs">${zoneKeys().map(zoneCard).join('')}</div>
      <div class="g2" style="margin-top:14px">${reportLog()}<div class="gv-side">${govRules()}
        <section class="card" aria-labelledby="h-wr" style="margin-top:14px"><h2 id="h-wr">주간 보고서</h2>
          <p class="sub">민원 대응·의회 보고용 요약. 토요일 밤 마감 때마다 새로 계산됩니다.</p>
          <textarea id="gvReport" class="gv-rep" readonly rows="${report.split('\n').length + 1}">${esc(report)}</textarea>
          <button class="btn sm go" id="gvCopy">보고서 복사</button></section></div></div>`;
  }

  function copyReport() {
    const ta = $('gvReport');
    const fallback = () => { ta.select(); try { document.execCommand('copy'); toast('보고서를 복사했습니다', 'ok'); } catch (e) { toast('복사하지 못했습니다. 직접 선택해 복사하세요.', 'ng'); } };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(ta.value).then(() => toast('보고서를 복사했습니다', 'ok'), fallback);
    else fallback();
  }

  // ── 처음 화면 ───────────────────────────────────────
  // 얼굴은 을지로12길의 오늘 밤 한 줄: 지금 규제(23시 일괄 금지)와 밤소리 예산을 위아래로
  function homeStrip() {
    const zk = 'euljiro', z = D.zones[zk];
    const T = { '21-23': '밤 9시', '23-01': '11시', '01-03': '새벽 1시', '03-05': '3시' };
    const views = E.zoneView(D, st, zk);
    const risk = (v) => { const f = E.forecast(v.median4, 0, v.lim).risk; return f === 'high' ? ['r', '시끄러움'] : f === 'mid' ? ['y', '보통'] : ['g', '조용']; };
    const ban = views.map((v) => v.k === '21-23'
      ? `<div class="hs-seg on"><b>영업</b></div>` : `<div class="hs-seg shut"><b>닫힘</b></div>`).join('');
    const ours = views.map((v) => {
      const [c, t] = risk(v), base = z.baseSlots.includes(v.k);
      const over = v.median4 > v.lim;
      return `<div class="hs-seg ${c}"><b>${base ? '영업' : '닫힘'}</b><span>${t}</span>${over ? '<em>넘으면 다음 주 20% 축소</em>' : ''}</div>`;
    }).join('');
    return `<figure class="hs" aria-label="을지로12길 오늘 밤 비교">
      <div class="hs-row"><p class="hs-lab">23시 이후 다 막으면</p><div class="hs-bar">${ban}</div></div>
      <div class="hs-row ours"><p class="hs-lab">밤소리 예산</p><div class="hs-bar">${ours}</div></div>
      <div class="hs-ruler" aria-hidden="true"><span></span><div>${views.map((v) => `<span>${T[v.k]}</span>`).join('')}<i>5시</i></div></div>
      <figcaption>을지로12길 · 최근 4주 소음 센서 기준</figcaption>
    </figure>`;
  }
  function renderHome() {
    const card = (href, tag, title, desc, cls) => `<a class="hm-card ${cls || ''}" href="${href}"><span class="hm-tag">${tag}</span><b>${title}</b><span>${desc}</span></a>`;
    $('view').innerHTML = `
      <section class="hm">
        <div class="hm-hero">
          <div>
            <p class="hm-kick">팀 반딧불이 · 2026 서울 야간경제 활성화 해커톤</p>
            <h1>조용한 골목엔 밤을 더 열고, 시끄러워지면 그 시간만 다시 닫습니다.</h1>
            <p class="hm-lead">골목마다 시간대별 야외 영업 한도를 정해요. 남는 자리는 이웃 가게에 팔고, 소음 센서가 기준을 넘은 시간대만 다음 주에 줄여요. 판매 금액 일부는 주민 기금으로 쌓여요.</p>
          </div>
          ${homeStrip()}
        </div>
        <div class="hm-grid">
          ${card('#demo', '노트북', '발표 보기', '서울 지도에서 시작해 을지로와 신당5동까지, 9장면으로 봐요. 방향키로 넘겨요.', 'main')}
          ${card('merchant.html', '휴대폰', '사장님 앱', '오늘 펼 야외 면적을 정하고, 남는 자리를 팔거나 이웃 자리를 사요.')}
          ${card('resident.html', '휴대폰', '주민 앱', '오늘 밤 소음 예보를 보고, 야장을 신고하고, 동네 기금 쓰임새에 투표해요.')}
          ${card('#gov', '노트북', '자치구 화면', '골목별 소음 판정, 신고 처리, 주간 보고서를 한 화면에서 봐요.')}
        </div>
        <div class="hm-try">
          <h2>1분 체험</h2>
          <ol>
            <li><a href="#merchant">상인 탭</a>을 열고, 왼쪽 <b>상인 A</b>에서 밤 11시~새벽 1시 야외 면적을 4㎡ 줄여 저장해요.</li>
            <li>오른쪽 <b>상인 B</b>의 자리 구매에서 방금 올라온 자리를 사요. 상인 A 화면에 판매 알림이 떠요.</li>
            <li><a href="#resident">주민 탭</a>에서 상인 A를 밤 11시~새벽 1시 26㎡로 신고해요. 옆 상인 A 화면에 신고 확인 알림이 떠요.</li>
            <li><a href="#gov">자치구 탭</a>에서 거래·신고·주민 기금을 보고, 위쪽 <b>밤 마감</b>을 두 번 눌러 주 판정까지 확인해요.</li>
          </ol>
          <p class="hm-note">${NET.on ? '공유판에 연결돼 있어 같은 Wi-Fi의 휴대폰과 기록을 함께 봐요.' : '기록은 이 브라우저에만 저장돼요.'} 처음으로 돌리려면 자치구 탭 위쪽 <b>시연 초기화</b>를 눌러 주세요.</p>
        </div>
      </section>`;
  }

  function render() {
    document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === ui.tab));
    document.body.classList.toggle('mode-demo', ui.tab === 'demo');
    document.body.classList.toggle('mode-home', ui.tab === 'home');
    document.body.classList.toggle('mode-phones', ui.tab === 'merchant' || ui.tab === 'resident');
    renderClock();
    renderNet();
    if (ui.tab !== 'demo' && window.Demo) window.Demo.unmount();
    if (ui.tab !== 'merchant' && ui.tab !== 'resident') delete $('view').dataset.phones;
    if (ui.tab === 'home') renderHome();
    else if (ui.tab === 'demo') window.Demo.mount($('view'));
    else if (ui.tab === 'gov') renderGov();
    else renderPhones(ui.tab);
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
    if (b.dataset.tab) { ui.tab = b.dataset.tab; history.replaceState(null, '', ui.tab === 'home' ? location.pathname + location.search : '#' + ui.tab); render(); window.scrollTo(0, 0); return; }
    if (b.id === 'gvCopy') { copyReport(); return; }
    if (b.id === 'endNight') { endNight(); return; }
    if (b.id === 'net') { ui.join = !ui.join; renderJoin(); return; }
    if (b.id === 'reset') {
      if (!confirm(NET.on ? '공유판을 처음 상태로 되돌릴까요? 연결된 모든 기기의 거래·기금·신고가 지워집니다. (지운 기록은 파일로 보관)' : '시연을 처음 상태로 되돌릴까요? 거래·기금·신고가 모두 지워집니다.')) return;
      if (NET.on) { hostReset(); return; }
      st = seeded(E.createState(D)); save(); render(); toast('처음 상태로 되돌렸습니다', 'ok');
    }
  });

  // QR·주소창으로 #탭 이 바뀌면 그 탭으로
  window.addEventListener('hashchange', () => {
    const t = (location.hash || '').replace('#', '');
    const want = ['home', 'demo', 'gov', 'merchant', 'resident'].includes(t) ? t : 'home';
    if (want !== ui.tab) { ui.tab = want; render(); }
  });

  // 혼자 쓰는 모드: 상인·주민 탭 안의 앱(같은 브라우저)이 기록을 바꾸면 따라간다
  window.addEventListener('storage', (e) => {
    if (NET.on || e.key !== KEY) return;
    st = seeded(load() || E.createState(D));
    if (ui.tab === 'gov') render(); else { renderClock(); renderNet(); }
  });

  boot();
})();
