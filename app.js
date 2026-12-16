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
  let st = seeded(load() || E.createState(D));
  const startTab = (location.hash || '').replace('#', '');
  const ui = { tab: ['demo', 'gov', 'merchant', 'resident'].includes(startTab) ? startTab : 'merchant', shop: 'A', draft: {}, receipt: null, race: null,
    res: 'euljiro', crowd: 0, rep: null, repResult: null, join: false };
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
      if (wasReset) { NET.pending = []; ui.draft = {}; ui.receipt = null; ui.race = null; ui.rep = null; ui.repResult = null; toast('노트북에서 시연을 처음 상태로 되돌렸습니다', 'ok'); }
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
      ui.draft = {}; ui.receipt = null; ui.race = null; ui.rep = null; ui.repResult = null;
      refold(); toast('공유판을 처음 상태로 되돌렸습니다 (지운 원장은 따로 보관)', 'ok');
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
    el.title = NET.online ? '같은 원장을 쓰는 기기 수 (최근 40초). 눌러서 참여 QR 보기' : '공유판 서버에 닿지 않습니다. 다시 연결되면 대기 중인 동작을 보냅니다.';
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
      <h2>휴대폰으로 같은 원장에 참여</h2>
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

  function slotRow(shop, v) {
    const k = v.k, z = D.zones[shop.zone];
    const hold = shop.hold[k], usable = E.usable(st, shop, k);
    const reg = ui.draft[shop.id + k] !== undefined ? ui.draft[shop.id + k] : shop.reg[k];
    const regSaved = shop.reg[k];
    const used = regSaved * 2;
    const sell = E.sellable(D, st, shop.id, k);
    const listed = st.listings.filter((l) => l.status === 'open' && l.seller === shop.id && l.slot === k).reduce((a, l) => a + l.sp, 0);
    const banned = !z.baseSlots.includes(k) && !v.isNew;
    const noBudget = hold === 0 && !banned;
    const tags = [];
    if (banned) tags.push('<span class="tag">23시 이후 금지</span>');
    if (v.level > 0) tags.push(`<span class="tag hot">센서 초과 ×${v.mult} · 거래 ${v.unit}원</span>`);
    if (v.isNew) tags.push(v.newOpen ? '<span class="tag fly">신규 예산 판매 중</span>' : '<span class="tag hot">신규 판매 중지</span>');
    if (shop.penalty) tags.push('<span class="tag amb">신고 확인 ×0.8</span>');
    const max = Math.max(hold, 1);
    const changed = reg !== regSaved;
    if (banned) {
      return `<div class="slot off"><div class="lab">${v.lab}<small>허용 +${v.lim}dB</small></div>
        <div class="mid"><div class="kv">${tags.join(' ')}<span>이 시간대엔 예산이 없음</span></div></div><div></div></div>`;
    }
    return `<div class="slot">
      <div class="lab">${v.lab}<small>허용 +${v.lim}dB</small></div>
      <div class="mid">
        <div class="meter" aria-hidden="true"><i style="width:${Math.min(100, used / max * 100)}%"></i><i class="sell" style="left:${Math.min(100, used / max * 100)}%;width:${Math.min(100, listed / max * 100)}%"></i></div>
        <div class="kv num"><span>보유 <b>${hold} SP</b>${usable !== hold ? ` (쓸 수 있는 ${usable})` : ''}</span><span>등록 <b>${regSaved}㎡ = ${used} SP</b></span>${listed ? `<span>판매 중 <b>${listed} SP</b></span>` : ''}${sell ? `<span>안 쓰는 예산 <b>${sell} SP</b> (등록을 늘려 쓰거나 팔기)</span>` : ''}</div>
        <div class="kv">${tags.join(' ')}${noBudget ? '<span>보유 예산 없음 → 마켓에서 사기</span>' : ''}</div>
      </div>
      <div class="act">
        <div class="step" aria-label="${v.lab} 옥외 면적">
          <button data-step="-2" data-k="${k}" aria-label="2㎡ 줄이기">−</button>
          <output class="num">${reg}㎡</output>
          <button data-step="2" data-k="${k}" aria-label="2㎡ 늘리기">+</button>
        </div>
        <button class="btn sm ${changed ? 'go' : ''}" data-reg="${k}" ${changed ? '' : 'disabled'}>등록</button>
      </div>
    </div>`;
  }

  function marketRows(shop) {
    const ls = st.listings.filter((l) => l.status === 'open' && l.zone === shop.zone && l.kind === 'trade');
    if (!ls.length) return `<div class="empty">지금 올라온 매물이 없습니다. 일찍 닫는 가게가 등록 면적을 줄이면 남는 몫이 여기 자동으로 올라옵니다.</div>`;
    return `<table class="mkt num"><thead><tr><th>시간대</th><th>판매</th><th class="r">SP</th><th class="r">단가</th><th class="r">합계</th><th></th></tr></thead><tbody>` +
      ls.map((l) => {
        const mine = l.seller === shop.id;
        return `<tr class="${mine ? 'mine' : ''}"><td>${slotLab(l.slot)}</td><td>${esc(st.shops[l.seller].name)}${l.auto ? ' <span class="tag">자동</span>' : ''}</td>
          <td class="r">${l.sp}</td><td class="r">${l.unit}원</td><td class="r">${won(l.sp * l.unit)}</td>
          <td class="r">${mine ? '내 매물' : `<button class="btn sm go" data-buy="${l.id}" data-ver="${l.version}">사기</button>`}</td></tr>`;
      }).join('') + '</tbody></table>';
  }

  function newBudgetCard(shop) {
    const z = D.zones[shop.zone];
    const v = E.zoneView(D, st, shop.zone).find((x) => x.isNew);
    if (!v) return '';
    const chunk = 24;
    if (!v.newOpen) {
      return `<div class="newcard blocked"><div class="t"><b>상생협의체 신규 예산 · ${v.lab} · 판매 중지</b>
        <span>센서 4주 중앙값이 허용치(+${v.lim}dB)를 넘어 이번 주는 새 예산을 팔지 않습니다${z.type === '확대형' ? ' (23시 금지로 복귀)' : ''}.</span></div></div>`;
    }
    const split = E.splitNew(chunk, z.price);
    return `<div class="newcard"><div class="t"><b>상생협의체 신규 예산 · ${v.lab} · 이번 주 남은 ${v.newLeft} SP</b>
      <span>${z.type === '확대형' ? '23시 금지 시간을 예산 안에서 엽니다.' : '도로점용으로 늘린 야장 면적입니다.'} ${chunk} SP = 옥외 12㎡ × 2시간 · ${won(split.total)} → 60% 주민 기금</span></div>
      <button class="btn go" data-buynew="${chunk}" ${v.newLeft < chunk ? 'disabled' : ''}>${chunk} SP 사기 · ${won(split.total)}</button></div>`;
  }

  function receiptHtml() {
    const r = ui.receipt;
    if (!r) return '';
    const s = r.split, isNew = r.kind === 'new';
    const parts = isNew
      ? [['상생협의체 판매', '신규 예산', 0], ['주민 기금', s.resident, 1], ['관리기금', s.mgmt, 0], ['플랫폼', s.platform, 0]]
      : [[`${r.sellerName} (판매)`, s.seller, 0], ['주민 기금', s.resident, 1], ['관리기금', s.mgmt, 0], ['플랫폼', s.platform, 0]];
    return `<div class="receipt" aria-live="polite">
      <div class="top"><span>체결 즉시 분배 · ${esc(r.buyerName)} ← ${esc(isNew ? '상생협의체' : r.sellerName)} · ${slotLab(r.slot)} ${r.sp} SP${s.surcharge ? ` · 할증 ${won(s.surcharge)}` : ''}</span><span class="tot num">${won(s.total)}</span></div>
      <div class="parts num">${parts.map((p) => `<div class="${p[2] ? 'res' : ''}">${esc(p[0])}<b>${typeof p[1] === 'number' ? won(p[1]) : p[1]}</b><i data-w="${typeof p[1] === 'number' ? Math.round(p[1] / s.total * 100) : 0}"></i></div>`).join('')}</div>
    </div>`;
  }

  function raceHtml() {
    const r = ui.race;
    if (!r) return '';
    return `<div class="race-res">${r.map((x) => `<div class="${x.ok ? 'ok' : 'ng'}"><b>${esc(x.who)}</b> — ${x.ok ? '체결' : esc(x.msg)}</div>`).join('')}</div>`;
  }

  function fundsHtml(zk) {
    const f = st.funds[zk], z = D.zones[zk];
    const trades = st.trades.filter((t) => t.zone === zk);
    return `<div class="g3">
      <div class="card fund"><span>${z.name} 주민 기금 (용처는 주민 투표)</span><strong class="num">${won(f.resident)}</strong></div>
      <div class="card fund"><span>관리기금 · 플랫폼</span><strong class="num" style="color:var(--ink)">${won(f.mgmt)} · ${won(f.platform)}</strong></div>
      <div class="card fund"><span>체결 거래</span><strong class="num" style="color:var(--ink)">${trades.length}건 · ${trades.reduce((a, t) => a + t.sp, 0)} SP</strong></div>
    </div>`;
  }

  function renderMerchant() {
    const shop = st.shops[ui.shop], z = D.zones[shop.zone];
    const views = E.zoneView(D, st, shop.zone);
    const demo = Object.keys(D.demoShops);
    const log = st.log.slice(-8).reverse();
    $('view').innerHTML = `
      <div class="who" role="group" aria-label="상인 고르기">${demo.map((id) => {
        const s = st.shops[id], dz = D.zones[s.zone];
        return `<button data-shop="${id}" aria-pressed="${id === ui.shop}"><b>${esc(s.name)} · ${esc(dz.name)}</b><span>${esc(s.kind)} · ${dz.type}${s.cash ? ` · 정산 ${s.cash > 0 ? '+' : ''}${won(s.cash)}` : ''}</span></button>`;
      }).join('')}</div>
      <p class="zline"><span><b>${z.name}</b> ${z.zoning} · ${z.type}</span><span>기준가 <b>${z.price}원/SP</b> (1 SP = 옥외 1㎡ × 1시간)</span><span>가게당 보유 한도 = 골목 예산의 30%</span></p>
      <div class="g2">
        <section class="card" aria-labelledby="h-mine">
          <h2 id="h-mine">내 예산 · 오늘 밤 사전 등록</h2>
          <p class="sub">기본은 지난주 그대로. 면적을 줄이면 남는 몫이 기준가로 자동 매물에 올라가고, 안 팔리면 그날 만료됩니다. 마감 18시.</p>
          <div class="slots">${views.map((v) => slotRow(shop, v)).join('')}</div>
        </section>
        <section class="card" aria-labelledby="h-mkt">
          <h2 id="h-mkt">예산 마켓 · ${z.name}</h2>
          <p class="sub">사면 오늘 밤 그 시간대에 옥외를 더 펼 수 있습니다. 체결 즉시 판매 상인 · 주민 기금 · 관리기금 · 플랫폼으로 나뉩니다.</p>
          ${marketRows(shop)}
          ${newBudgetCard(shop)}
          <div class="race"><button class="btn sm" id="race">동시 주문 시험</button><span>같은 매물에 두 가게가 동시에 주문하면 한 건만 체결됩니다.</span></div>
          ${raceHtml()}
          ${receiptHtml()}
        </section>
      </div>
      ${fundsHtml(shop.zone)}
      <ul class="log">${log.map((l) => `<li><b>${l.day}번째 밤</b>${esc(l.text)}</li>`).join('') || '<li>아직 거래가 없습니다.</li>'}</ul>`;
    // 분배 막대 애니메이션
    requestAnimationFrame(() => document.querySelectorAll('.parts i').forEach((i) => { i.style.width = i.dataset.w + '%'; }));
  }

  // ── 주민 탭 ─────────────────────────────────────────
  // 공유판에서는 기기마다 다른 주민 (한 사람 한 표·하루 신고 3건이 기기별로)
  const meId = (zk) => (NET.on ? 'me-' + Net.dev + '-' : 'me-') + zk;
  const sign = (v) => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v).toFixed(1);
  const RISK = { high: '허용치 넘음 예상', mid: '허용치 근접', low: '여유' };

  function slotStatus(zk, v) {
    const z = D.zones[zk], base = z.baseSlots.includes(v.k);
    if (!base && !v.isNew) return { t: '옥외영업 없음 (23시 이후 금지)', c: '' };
    if (!base) return v.newOpen ? { t: '신규 예산으로 새로 열림', c: 'fly' } : { t: '신규 판매 중지 → 다시 금지', c: 'hot' };
    if (v.level > 0) return { t: `센서 초과 → 예산 ×${v.mult}`, c: 'hot' };
    if (v.median4 > v.lim) return { t: '4주 중앙값 초과 · 주 마감 때 ×0.8 가능', c: 'amb' };
    return { t: '예산대로 열림', c: '' };
  }

  function forecastTiles(zk) {
    const SCALE = 12;
    return E.zoneView(D, st, zk).map((v) => {
      const f = E.forecast(v.median4, ui.crowd, v.lim);
      const s = slotStatus(zk, v);
      const shops = shopsOf(zk).filter((x) => x.reg[v.k] > 0);
      const area = shops.reduce((a, x) => a + x.reg[v.k], 0);
      const w = Math.max(0, Math.min(100, f.db / SCALE * 100));
      return `<div class="fc ${f.risk}">
        <div class="fc-h"><b>${v.lab}</b><small>허용 +${v.lim}dB</small></div>
        <div class="fc-db num">${sign(f.db)}<small>dB</small></div>
        <div class="fc-bar" aria-hidden="true"><i style="width:${w}%"></i><em style="left:${v.lim / SCALE * 100}%"></em></div>
        <div class="fc-rk">${RISK[f.risk]}</div>
        <div class="fc-st"><span class="tag ${s.c}">${s.t}</span></div>
        <div class="fc-ar num">${area ? `등록된 야장 <b>${area}㎡</b> · ${shops.length}곳` : '등록된 야장 없음'}</div>
      </div>`;
    }).join('');
  }

  function defaultRep(zk) {
    const shop = shopsOf(zk).find((x) => x.demo);
    const slot = '23-01';
    return { zone: zk, shop: shop.id, slot, area: shop.reg[slot], photo: true };
  }

  function reportCard(zk) {
    if (!ui.rep || ui.rep.zone !== zk) ui.rep = defaultRep(zk);
    const r = ui.rep, shop = st.shops[r.shop], reg = shop.reg[r.slot];
    const mine = st.reports.filter((x) => x.resident === meId(zk) && x.day === st.day);
    const left = E.REPORTS_PER_DAY - mine.length;
    const shops = shopsOf(zk).slice().sort((a, b) => (b.demo - a.demo));
    const res = ui.repResult && ui.repResult.zone === zk ? ui.repResult : null;
    return `<section class="card" aria-labelledby="h-rep">
      <h2 id="h-rep">야장 신고 <span class="tag ${left ? '' : 'hot'}">오늘 남은 신고 ${left} / ${E.REPORTS_PER_DAY}</span></h2>
      <p class="sub">사진을 그 가게의 사전 등록과 맞춰 봅니다. 등록보다 넓거나 등록 없이 펼쳤으면 <b>그 가게 몫만</b> ×0.8, 골목 전체 예산은 그대로입니다.</p>
      <div class="rf">
        <label class="rf-row"><span>가게</span>
          <select id="repShop">${shops.map((x) => `<option value="${x.id}" ${x.id === r.shop ? 'selected' : ''}>${esc(x.name)}${x.kind ? ' · ' + esc(x.kind) : ''}</option>`).join('')}</select></label>
        <div class="rf-row"><span>시간대</span>
          <div class="seg" role="group" aria-label="신고할 시간대">${D.slots.map((sl) => `<button data-rslot="${sl.k}" aria-pressed="${sl.k === r.slot}">${sl.lab}</button>`).join('')}</div></div>
        <div class="rf-row"><span>보이는 면적</span>
          <div class="step" aria-label="사진에 보이는 옥외 면적">
            <button data-rstep="-2" aria-label="2㎡ 줄이기">−</button><output class="num">${r.area}㎡</output><button data-rstep="2" aria-label="2㎡ 늘리기">+</button>
          </div>
          <small class="hint">야외 테이블 1개(의자 포함) ≈ 2㎡로 셈</small></div>
        <div class="rf-row"><span>등록</span><b class="num">${reg ? `${reg}㎡ 등록` : '등록 없음'}</b>
          ${reg ? '' : '<small class="hint">이 시간대에 옥외를 펴면 미등록</small>'}</div>
        <label class="rf-row chk"><input type="checkbox" id="repPhoto" ${r.photo ? 'checked' : ''}> <span>사진 첨부 (선택 · 시연에서는 체크로 대신)</span></label>
      </div>
      <div class="rf-go"><button class="btn go" id="repSend" ${left ? '' : 'disabled'}>신고하기</button>
        <small>신고한 주민은 상인에게 보이지 않습니다.</small></div>
      ${res ? `<div class="rres ${res.confirmed ? 'hit' : 'pass'}" aria-live="polite">
        <b>${res.confirmed ? '확인됨' : '등록 범위 안'} · ${esc(res.shopName)} ${slotLab(res.slot)}</b>
        <span>${res.confirmed
          ? `${res.reg ? `등록 ${res.reg}㎡보다 넓은 ${res.observed}㎡` : `등록 없이 ${res.observed}㎡`} → 이 가게 몫만 ×0.8. 무사고 영업 밤 ${E.PENALTY_CLEAN_NIGHTS}번이면 원래대로.`
          : `등록 ${res.reg}㎡ 안의 ${res.observed}㎡ → 조치 없음. 이 가게는 예산 안에서 영업 중입니다.`}</span></div>` : ''}
      ${mine.length ? `<ul class="log">${mine.slice().reverse().map((x) => `<li><b>${slotLab(x.slot)}</b>${esc(st.shops[x.shop].name)} — ${esc(x.reason)}${x.confirmed ? ' → ×0.8' : ''}</li>`).join('')}</ul>` : ''}
    </section>`;
  }

  function fundVoteCard(zk) {
    const f = st.funds[zk], z = D.zones[zk];
    const tr = st.trades.filter((t) => t.zone === zk);
    const byKind = (k) => tr.filter((t) => t.kind === k);
    const sumRes = (a) => a.reduce((x, t) => x + t.split.resident, 0);
    const t = E.tally(st, zk), votes = st.votes[zk] || {};
    const total = Object.keys(votes).length, virt = Object.keys(votes).filter((k) => k.startsWith('v-')).length;
    const my = votes[meId(zk)];
    const top = E.VOTE_OPTIONS.slice().sort((a, b) => t[b.k] - t[a.k])[0];
    return `<section class="card" aria-labelledby="h-fund">
      <h2 id="h-fund">${z.name} 주민 기금</h2>
      <p class="sub">거래가 체결되는 순간 이 골목 기금으로 들어옵니다. 쓰는 곳은 이 골목 주민이 투표로 정합니다.</p>
      <div class="fbig num">${won(f.resident)}</div>
      <div class="fsrc num">
        <div><span>가게 간 거래 15% (할증분 절반 포함)</span><b>${won(sumRes(byKind('trade')))}</b><small>${byKind('trade').length}건</small></div>
        <div><span>신규 예산 판매 60%</span><b>${won(sumRes(byKind('new')))}</b><small>${byKind('new').length}건</small></div>
      </div>
      ${f.resident ? '' : '<p class="hint">아직 쌓인 돈이 없습니다. 상인 탭에서 거래가 체결되면 바로 여기 반영됩니다.</p>'}
      <h3 class="vq">이번 분기 기금, 어디에 쓸까요?</h3>
      <div class="vote">${E.VOTE_OPTIONS.map((o) => {
        const pct = total ? Math.round(t[o.k] / total * 100) : 0;
        return `<button data-vote="${o.k}" aria-pressed="${my === o.k}"><i style="width:${pct}%"></i>
          <span>${esc(o.lab)}${my === o.k ? ' <em>내 표</em>' : ''}</span><b class="num">${t[o.k]}표 · ${pct}%</b></button>`;
      }).join('')}</div>
      <p class="hint">투표 ${total}명 (시연용 가상 주민 ${virt}명 포함) · 지금 1위 <b>${esc(top.lab)}</b> · ${my ? '다른 항목을 누르면 표가 옮겨집니다' : '한 명이 한 표, 다시 누르면 바꿀 수 있습니다'}</p>
    </section>`;
  }

  function renderResident() {
    const zk = ui.res, z = D.zones[zk];
    $('view').innerHTML = `
      <div class="who" role="group" aria-label="주민 고르기">${Object.keys(D.zones).map((k) => {
        const dz = D.zones[k];
        return `<button data-res="${k}" aria-pressed="${k === zk}"><b>주민 · ${esc(dz.name)}</b><span>${esc(dz.zoning)} · ${dz.type}</span></button>`;
      }).join('')}</div>
      <section class="card" aria-labelledby="h-fc">
        <div class="fc-top">
          <div><h2 id="h-fc">오늘 밤 소음 예보 · ${z.name}</h2>
          <p class="sub">최근 4주 같은 시간대 증가분(금·토 − 평일 밤)의 중앙값에 인파 변화 1%당 0.09dB를 더합니다.</p></div>
          <label class="crowd"><span>오늘 밤 인파 <small>지난 같은 요일 대비</small></span>
            <input type="range" id="crowd" min="-30" max="50" step="5" value="${ui.crowd}">
            <output class="num" id="crowdOut">${ui.crowd > 0 ? '+' : ''}${ui.crowd}%</output></label>
        </div>
        <div class="fcs" id="fcs">${forecastTiles(zk)}</div>
        <p class="hint">인파 값은 시범에서 생활인구·카드 결제 자료로 받을 자리이며, 지금은 손으로 넣는 가정입니다.</p>
      </section>
      <div class="g2" style="margin-top:14px">${reportCard(zk)}${fundVoteCard(zk)}</div>`;
  }

  function sendReport() {
    const zk = ui.res, r = ui.rep, shop = st.shops[r.shop], reg = shop.reg[r.slot];
    const out = dispatch({ type: 'REPORT', resident: meId(zk), shop: r.shop, slot: r.slot, observedArea: r.area, photo: r.photo });
    if (!out.ok) return;
    const rep = out.result.report;
    ui.repResult = { zone: zk, confirmed: rep.confirmed, shopName: shop.name, slot: r.slot, reg, observed: r.area };
    toast(rep.confirmed ? `신고 확인 · ${shop.name} 몫 ×0.8 (골목 전체는 그대로)` : '등록 범위 안 · 조치 없음', rep.confirmed ? 'ok' : '');
  }

  // ── 자치구 탭 ───────────────────────────────────────
  // 구청은 총량·허용치만 정하고, 판정·거래·분배·신고 대조는 원장이 한다. 여기서는 보고 확인만.
  const pct = (v) => (v * 100).toFixed(1) + '%';
  const zoneKeys = () => Object.keys(D.zones);

  function slotVerdict(zk, v) {
    const z = D.zones[zk], base = z.baseSlots.includes(v.k);
    if (!base && !v.isNew) return { t: '23시 이후 금지', c: '' };
    if (!base) return v.newOpen ? { t: '신규 예산 열림', c: 'fly' } : { t: '신규 판매 중지', c: 'hot' };
    if (v.level) return { t: `×${v.mult} (${v.level}단계)`, c: 'hot' };
    return v.median4 > v.lim ? { t: '초과 · 주 마감 때 판정', c: 'amb' } : { t: '예산 그대로', c: 'fly' };
  }

  // 판정 이력: 11월 실측 4주 + 시범 주. 막대 = 주말 − 평일 증가분, 선 = 허용치
  function histBars(hist, lim) {
    const lo = -2, hi = 12, y = (v) => (1 - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * 100, z0 = y(0);
    return `<div class="gv-h" aria-label="주별 증가분">${hist.map((v, i) => `<i class="${v > lim ? 'over' : ''} ${i >= PRE ? 'pilot' : ''}" title="${i < PRE ? '11월 ' + (i + 1) + '주' : '시범 ' + (i - PRE + 1) + '주'} ${sign(v)}dB" style="top:${Math.min(y(v), z0)}%;height:${Math.max(2, Math.abs(z0 - y(v)))}%;left:${i / Math.max(hist.length, 8) * 100}%;width:${100 / Math.max(hist.length, 8) - 2}%"></i>`).join('')}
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
        <p class="sub">${z.dong} · ${z.zoning} · 가게 ${D.shopsPerZone}곳 · 기준가 ${z.price}원/SP</p></div>
        <div class="gv-wk num">11월 실측 4주${weeks ? ` + 시범 ${weeks}주` : ''}</div></div>
      <table class="gv-t num"><thead><tr><th>시간대</th><th>주별 증가분</th><th class="r">중앙값</th><th class="r">허용</th><th>이번 주</th><th class="r">총량</th></tr></thead><tbody>${views.map((v) => {
        const vd = slotVerdict(zk, v), hist = st.zones[zk].slots[v.k].history;
        const closed = !z.baseSlots.includes(v.k) && !v.isNew;
        const tot = v.isNew && !z.baseSlots.includes(v.k)
          ? (v.newOpen ? `+${st.zones[zk].slots[v.k].newSPWeek} SP/주` : '0')
          : closed ? '—' : `${v.totalSP} / ${v.baseSP} SP`;
        return `<tr class="${v.level ? 'over' : ''}"><td>${v.lab}</td><td>${histBars(hist, v.lim)}</td>
          <td class="r ${v.median4 > v.lim ? 'hot' : ''}"><b>${sign(v.median4)}</b></td><td class="r">+${v.lim}</td>
          <td><span class="tag ${vd.c}">${vd.t}</span></td><td class="r">${tot}</td></tr>`;
      }).join('')}</tbody></table>
      <div class="gv-zf">
        <div><span>거래</span><b class="num">${trades.length}건 · ${trades.reduce((a, t) => a + t.sp, 0)} SP</b></div>
        <div><span>주민 기금</span><b class="num fly">${won(f.resident)}</b></div>
        <div><span>관리기금</span><b class="num">${won(f.mgmt)}</b></div>
        <div><span>신고 확인 / 접수</span><b class="num">${reps.filter((r) => r.confirmed).length} / ${reps.length}건${pen.length ? ` · <em class="amb">×0.8 ${pen.length}곳</em>` : ''}</b></div>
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
      <div class="card"><span>을지로12길 · 지금 판정으로 줄어드는 밤 옥외 매출</span><strong class="num">${pct(cmp.bam)}</strong><em>23시 일괄 금지라면 <b class="hot">${pct(cmp.banAll)}</b></em></div>
      <div class="card"><span>허용치를 넘어 줄인 시간대</span><strong class="num ${over ? 'hot' : 'fly'}">${over} / ${all}</strong><em>나머지는 예산 그대로 · 조용해지면 한 단계씩 회복</em></div>
      <div class="card"><span>주민 신고 확인 / 접수</span><strong class="num">${conf} / ${reps.length}건</strong><em>${pen ? `그 가게만 ×0.8 · 지금 ${pen}곳` : '조치 중인 가게 없음'} · 사전 등록과 자동 대조</em></div>
      <div class="card"><span>주민 기금 (두 골목)</span><strong class="num fly">${won(fund)}</strong><em>구청 수입 아님 · 용처는 주민 투표</em></div>
    </div>`;
  }

  function reportLog() {
    const reps = st.reports.slice().reverse().slice(0, 8);
    const rows = reps.map((r) => {
      const s = st.shops[r.shop];
      const state = !r.confirmed ? '<span class="tag">조치 없음</span>'
        : s.penalty && s.penalty.since >= r.day ? `<span class="tag amb">×0.8 · 무사고 ${s.penalty.clean}/${E.PENALTY_CLEAN_NIGHTS}밤</span>` : '<span class="tag fly">회복</span>';
      return `<tr><td>${r.day}번째 밤</td><td>${esc(D.zones[s.zone].name)} · ${esc(s.name)}</td><td>${slotLab(r.slot)}</td>
        <td class="r">${r.observedArea}㎡${r.photo ? '' : ' (사진 없음)'}</td><td>${r.confirmed ? `<b class="hot">${esc(r.reason)}</b>` : esc(r.reason)}</td><td>${state}</td></tr>`;
    }).join('');
    return `<section class="card" aria-labelledby="h-rep">
      <h2 id="h-rep">신고 · 조치 기록</h2>
      <p class="sub">주민 사진 신고를 가게 사전 등록과 자동 대조합니다. 신고자 정보는 상인에게 보이지 않습니다. 구청은 결과만 봅니다.</p>
      ${rows ? `<table class="mkt num"><thead><tr><th>접수</th><th>가게</th><th>시간대</th><th class="r">사진 속 면적</th><th>대조</th><th>조치</th></tr></thead><tbody>${rows}</tbody></table>`
        : '<div class="empty">아직 접수된 신고가 없습니다. 주민 탭에서 사진 신고를 넣어 볼 수 있습니다.</div>'}
      <h2 style="margin-top:16px">원장 기록</h2>
      <ul class="log">${st.log.slice(-6).reverse().map((l) => `<li><b>${l.day}번째 밤</b>${esc(l.text)}</li>`).join('') || '<li>아직 기록이 없습니다.</li>'}</ul>
    </section>`;
  }

  function govRules() {
    const slots = D.slots.map((s) => `${s.lab} +${s.lim}dB`).join(' · ');
    const rows = [
      ['골목 총량 (첫날)', `지금 운영량 그대로 · 가게 ${D.shopsPerZone}곳 × ${D.shopBaseArea}㎡ × 2시간 = 슬롯당 ${D.shopsPerZone * D.shopBaseArea * 2} SP`],
      ['허용치 (주말 − 평일 증가분)', slots],
      ['판정', '최근 4주 중앙값 > 허용치 → 다음 주 그 시간만 ×0.8, 최대 두 단계(×0.64)'],
      ['신규 예산', zoneKeys().filter((zk) => D.zones[zk].newSPWeek).map((zk) => `${D.zones[zk].name} ${slotLab(D.zones[zk].newSlot)} 주 ${D.zones[zk].newSPWeek} SP`).join(' · ')],
      ['분배', '가게 간 거래 70/15/10/5 · 신규 예산 60/30/10 (주민 기금 / 관리 / 플랫폼)'],
      ['독점·신고', `가게당 보유 한도 골목 예산의 30% · 신고 하루 ${E.REPORTS_PER_DAY}회 · 무사고 ${E.PENALTY_CLEAN_NIGHTS}밤이면 회복`],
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
      const cut = views.filter((v) => v.level && z.baseSlots.includes(v.k)).map((v) => `${v.lab} ×${v.mult}`);
      const nw = views.find((v) => v.isNew && !z.baseSlots.includes(v.k));
      const trades = st.trades.filter((t) => t.zone === zk);
      const reps = st.reports.filter((r) => st.shops[r.shop].zone === zk);
      lines.push(`- ${z.name}(${z.type}): ${cut.length ? '예산 축소 ' + cut.join(', ') : '허용치 이내, 예산 그대로'}` +
        (nw ? ` / 신규 ${nw.lab} ${nw.newOpen ? '판매 중' : '판매 중지'}` : '') +
        ` / 거래 ${trades.length}건 / 주민 기금 ${won(st.funds[zk].resident)} / 신고 확인 ${reps.filter((r) => r.confirmed).length}건(접수 ${reps.length})`);
    });
    const cmp = E.compare(euljiroLevels(), D.sales);
    lines.push(`- 을지로12길 영향 밤 옥외 매출 ${pct(cmp.bam)} (23시 일괄 금지 시 ${pct(cmp.banAll)})`);
    lines.push('※ 시범 주 소음값은 시뮬레이션(가정), 11월 4주는 S-DoT 실측');
    return lines.join('\n');
  }

  function renderGov() {
    const report = weeklyReport();
    $('view').innerHTML = `
      <div class="gv-top"><div><h2>중구청 · 시범 구역 2곳</h2>
        <p class="sub">구청은 골목 총량과 허용치만 정합니다. 센서 판정, 예산 조정, 거래 분배, 신고 대조는 원장이 매주 자동으로 처리하고 여기서는 결과를 봅니다.</p></div></div>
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

  function render() {
    document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === ui.tab));
    document.body.classList.toggle('mode-demo', ui.tab === 'demo');
    renderClock();
    renderNet();
    if (ui.tab !== 'demo' && window.Demo) window.Demo.unmount();
    if (ui.tab === 'demo') window.Demo.mount($('view'));
    else if (ui.tab === 'merchant') renderMerchant();
    else if (ui.tab === 'gov') renderGov();
    else renderResident();
  }

  // ── 동작 ────────────────────────────────────────────
  function buy(listingId, version) {
    const l = st.listings.find((x) => x.id === listingId);
    const r = commit([{ type: 'BUY', buyer: ui.shop, listing: listingId, version }], false, () => { ui.receipt = null; });
    if (!r.ok) return;
    const t = r.result.trade;
    ui.receipt = { kind: t.kind, slot: t.slot, sp: t.sp, split: t.split, buyerName: st.shops[ui.shop].name, sellerName: l && l.kind === 'trade' ? st.shops[l.seller].name : '상생협의체' };
    ui.race = null;
    toast(`체결 · ${won(t.split.total)} → 주민 기금 ${won(t.split.resident)}`, 'ok');
  }

  function buyNew(sp) {
    const shop = st.shops[ui.shop], z = D.zones[shop.zone];
    // 내놓기와 사기를 한 번에: 둘 다 성공할 때만 원장에 반영 (매물 번호는 그때 원장에서 정해진다)
    const b = commit([{ type: 'LIST_NEW', zone: shop.zone, slot: z.newSlot, sp },
      (s, prev) => ({ type: 'BUY', buyer: ui.shop, listing: prev.result.listing.id, version: prev.result.listing.version })],
      false, () => { ui.receipt = null; });
    if (!b.ok) return;
    ui.receipt = { kind: 'new', slot: z.newSlot, sp, split: b.result.trade.split, buyerName: shop.name, sellerName: '상생협의체' };
    ui.race = null;
    toast(`신규 예산 체결 · 주민 기금 +${won(b.result.trade.split.resident)}`, 'ok');
  }

  // 같은 매물, 같은 version으로 두 주문을 연달아 넣는다 (화면 두 개가 같은 순간에 누른 상황)
  function race() {
    const me = st.shops[ui.shop];
    const l = st.listings.find((x) => x.status === 'open' && x.zone === me.zone && x.kind === 'trade' && x.seller !== me.id);
    if (!l) { toast('먼저 다른 상인이 매물을 올려야 합니다 (상인 A에서 등록 면적 줄이기).', 'ng'); return; }
    const rival = shopsOf(me.zone).find((s) => !s.demo && s.id !== l.seller);
    const orders = [{ who: me.name, buyer: me.id }, { who: rival.name, buyer: rival.id }];
    const ver = l.version;
    ui.race = orders.map((o) => {
      const r = dispatch({ type: 'BUY', buyer: o.buyer, listing: l.id, version: ver }, true);
      return { who: o.who, ok: r.ok, msg: r.msg };
    });
    const won1 = ui.race.find((x) => x.ok);
    ui.receipt = null;
    toast(won1 ? `동시 주문 2건 → ${won1.who}만 체결` : '두 주문 모두 막힘', won1 ? 'ok' : 'ng');
  }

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
    let msg = '밤 마감 · 산 예산은 반납, 안 팔린 매물은 만료';
    if (sat) {
      const ch = r.result.changes || [];
      msg = `주 마감 · 센서 판정 → ` + (ch.length ? ch.map((c) => `${D.zones[c.zone].name} ${slotLab(c.slot)} ×${c.mult}${c.newStopped ? ' (신규 판매 중지)' : ''}`).join(', ') : '바뀐 예산 없음');
    }
    ui.draft = {}; ui.receipt = null; ui.race = null;
    render();
    toast(msg, 'ok');
  }

  document.addEventListener('click', (e) => {
    if (ui.join && e.target.closest('#joinOv')) { ui.join = false; renderJoin(); return; }
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.tab) { ui.tab = b.dataset.tab; history.replaceState(null, '', '#' + ui.tab); render(); return; }
    if (b.dataset.shop) { ui.shop = b.dataset.shop; ui.draft = {}; ui.receipt = null; ui.race = null; render(); return; }
    if (b.dataset.step) {
      const shop = st.shops[ui.shop], k = b.dataset.k, key = shop.id + k;
      const cur = ui.draft[key] !== undefined ? ui.draft[key] : shop.reg[k];
      ui.draft[key] = Math.max(0, cur + Number(b.dataset.step));
      render(); return;
    }
    if (b.dataset.reg) {
      const k = b.dataset.reg, shop = st.shops[ui.shop], key = shop.id + k;
      const r = dispatch({ type: 'REGISTER', shop: shop.id, slot: k, area: ui.draft[key] });
      if (r.ok) {
        delete ui.draft[key];
        toast(r.result.listing ? `등록 · 남는 ${r.result.listing.sp} SP를 ${r.result.listing.unit}원에 자동 매물로` : '등록 완료', 'ok');
      }
      render(); return;
    }
    if (b.dataset.buy) { buy(b.dataset.buy, Number(b.dataset.ver)); render(); return; }
    if (b.dataset.buynew) { buyNew(Number(b.dataset.buynew)); render(); return; }
    if (b.id === 'race') { race(); render(); return; }
    if (b.dataset.res) { ui.res = b.dataset.res; ui.rep = null; ui.repResult = null; render(); return; }
    if (b.dataset.rslot) { ui.rep.slot = b.dataset.rslot; ui.rep.area = st.shops[ui.rep.shop].reg[ui.rep.slot]; render(); return; }
    if (b.dataset.rstep) { ui.rep.area = Math.max(0, ui.rep.area + Number(b.dataset.rstep)); render(); return; }
    if (b.id === 'repSend') { sendReport(); render(); return; }
    if (b.dataset.vote) {
      const r = dispatch({ type: 'VOTE', zone: ui.res, resident: meId(ui.res), option: b.dataset.vote });
      if (r.ok) toast('투표 반영', 'ok');
      render(); return;
    }
    if (b.id === 'gvCopy') { copyReport(); return; }
    if (b.id === 'endNight') { ui.repResult = null; endNight(); return; }
    if (b.id === 'net') { ui.join = !ui.join; renderJoin(); return; }
    if (b.id === 'reset') {
      if (!confirm(NET.on ? '공유판을 처음 상태로 되돌릴까요? 연결된 모든 기기의 거래·기금·신고가 지워집니다. (지운 원장은 파일로 보관)' : '시연을 처음 상태로 되돌릴까요? 거래·기금·신고가 모두 지워집니다.')) return;
      if (NET.on) { hostReset(); return; }
      st = seeded(E.createState(D)); save(); ui.draft = {}; ui.receipt = null; ui.race = null; ui.rep = null; ui.repResult = null; render(); toast('처음 상태로 되돌렸습니다', 'ok');
    }
  });

  // QR·주소창으로 #탭 이 바뀌면 그 탭으로
  window.addEventListener('hashchange', () => {
    const t = (location.hash || '').replace('#', '');
    if (['demo', 'gov', 'merchant', 'resident'].includes(t) && t !== ui.tab) { ui.tab = t; render(); }
  });

  // 슬라이더는 끄는 동안 다시 그리면 손에서 놓치므로 예보 칸만 바꾼다
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'crowd') return;
    ui.crowd = Number(e.target.value);
    $('crowdOut').textContent = (ui.crowd > 0 ? '+' : '') + ui.crowd + '%';
    $('fcs').innerHTML = forecastTiles(ui.res);
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'repShop') { ui.rep.shop = e.target.value; ui.rep.area = st.shops[ui.rep.shop].reg[ui.rep.slot]; render(); }
    else if (e.target.id === 'repPhoto') { ui.rep.photo = e.target.checked; }
  });

  boot();
})();
