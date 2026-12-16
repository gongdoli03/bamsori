/* 밤소리 사장님 앱 — 오늘 야외 자리 / 자리 구매 / 정산
 * 화면 말: SP → "테이블 n개", ×0.8 → "20% 축소", 신규 예산 → "신규 자리". 규칙은 engine.js 그대로. */
(function () {
  'use strict';
  const E = window.Engine, D = window.DATA, S = window.Store, X = window.Easy;
  const { $, esc, won } = X;
  const SKEY = 'bamsori-my-shop';
  const TABS = ['tonight', 'buy', 'money'];
  const NEW_CHUNK = 24;   // 새로 연 자리는 테이블 6개(12㎡ × 2시간)씩 판다
  const saved = (() => { try { return localStorage.getItem(SKEY); } catch (e) { return null; } })();
  const ui = {
    shop: D.demoShops[saved] ? saved : null,
    tab: TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'tonight',
    draft: {}, receipt: null,
  };
  const st = () => S.state;
  const me = () => st().shops[ui.shop];
  const hours = (k) => D.slots.find((s) => s.k === k).hours;
  const view = (zk, k) => E.zoneView(D, st(), zk).find((v) => v.k === k);
  /** 면적 → "테이블 n개" (2㎡ 안 되면 ㎡로) */
  const seats = (area) => (area >= X.TABLE ? X.seats(area, true) : `${area}㎡`);

  // ── 오늘 자리 ─────────────────────────────────────
  function slotCard(shop, v) {
    const k = v.k, z = D.zones[shop.zone], h = hours(k), base = z.baseSlots.includes(k);
    const hold = shop.hold[k];
    if (!base && !v.isNew) return `<section class="e-card"><h3>${X.time(k)}</h3><p class="e-slot-s off" style="margin:0">야외 영업 불가 시간</p></section>`;
    if (!base && hold === 0) {
      return `<section class="e-card ${v.newOpen ? 'hl' : ''}"><h3>${X.time(k)} <span class="e-tag new">신규</span></h3>
        ${v.newOpen ? `<p class="e-hint">올해 새로 열린 시간이에요. 신규 자리를 구매하면 영업할 수 있어요.</p>
          <button class="e-btn sec" data-go="buy">신규 자리 구매하기</button>`
          : '<p class="e-slot-s r" style="margin:0">이번 주 판매 중단 · 소음 기준 초과</p>'}</section>`;
    }
    const use = E.usable(st(), shop, k), maxArea = Math.floor(use / h);
    const reg = shop.reg[k], draft = ui.draft[k] !== undefined ? ui.draft[k] : reg;
    const status = v.level > 0 ? ['r', `${X.cut(v.mult)} 축소 중 · 지난주 소음 기준 초과`]
      : v.median4 > v.lim ? ['y', `주의 · 이번 주도 기준을 넘으면 다음 주 ${X.cut(E.MULT[1])} 축소`]
        : ['g', '정상 운영'];
    const manual = st().listings.filter((l) => l.status === 'open' && !l.auto && l.seller === shop.id && l.slot === k).reduce((a, l) => a + l.sp, 0);
    const restSP = Math.max(0, use - draft * h - manual);
    const earn = restSP ? E.splitTrade(restSP, z.price, v.level).seller : 0;
    const listed = st().listings.filter((l) => l.status === 'open' && l.seller === shop.id && l.slot === k);
    const today = st().trades.filter((t) => t.day === st().day && t.slot === k && (t.seller === shop.id || t.buyer === shop.id));
    const sold = today.filter((t) => t.seller === shop.id), bought = today.filter((t) => t.buyer === shop.id);
    return `<section class="e-card">
      <h3>${X.time(k)}</h3>
      <p class="e-slot-s ${status[0]}" style="margin:0 0 10px">${status[1]}</p>
      <div class="e-step"><button data-st="${k}" data-d="-2" aria-label="테이블 1개 빼기" ${draft <= 0 ? 'disabled' : ''}>−</button>
        <output class="num">${seats(draft)}<small>최대 ${X.tables(maxArea)}개</small></output>
        <button data-st="${k}" data-d="2" aria-label="테이블 1개 더하기" ${draft + 2 > maxArea ? 'disabled' : ''}>+</button></div>
      ${restSP && draft !== reg ? `<p class="e-hint">남는 <b>${seats(restSP / h)}</b>는 자동으로 판매돼요 · 판매 시 <b>+${won(earn)}</b></p>` : ''}
      ${draft !== reg ? `<button class="e-btn" data-reg="${k}">저장하기 <small>· ${X.tables(reg)}개 → ${X.tables(draft)}개</small></button>` : ''}
      ${listed.length ? `<p class="e-hint">판매 중 · <b>${seats(listed.reduce((a, l) => a + l.sp, 0) / h)}</b></p>` : ''}
      ${sold.length ? `<p class="e-hint">오늘 판매 · <b>${seats(sold.reduce((a, t) => a + t.sp, 0) / h)}</b> · <b>+${won(sold.reduce((a, t) => a + t.split.seller, 0))}</b></p>` : ''}
      ${bought.length ? `<p class="e-hint">오늘 구매 · <b>${seats(bought.reduce((a, t) => a + t.sp, 0) / h)}</b> 포함</p>` : ''}
    </section>`;
  }
  function viewTonight(shop) {
    const pen = shop.penalty;
    return `${pen ? `<section class="e-card bad"><h3>주민 신고 확인</h3>
        <p class="e-hint" style="margin:0">등록보다 넓게 영업한 것이 확인돼 야외 자리가 ${X.cut(E.PENALTY)} 줄었어요.
        <b>${E.PENALTY_CLEAN_NIGHTS - pen.clean}일</b> 동안 문제가 없으면 원래대로 돌아와요.</p></section>` : ''}
      <h2 class="e-h">오늘 야외 자리</h2>
      <p class="e-lead">오후 6시까지 변경할 수 있어요. 변경하지 않으면 지난주와 같아요.</p>
      ${E.zoneView(D, st(), shop.zone).map((v) => slotCard(shop, v)).join('')}
      <div class="e-note"><b>소음 기준 안내</b><br>센서 측정값이 기준을 넘은 시간대만 다음 주 골목 전체 야외 자리가 ${X.cut(E.MULT[1])} 줄어요. 조용해지면 다시 늘어나요.</div>`;
  }
  function register(k) {
    const shop = me(), area = ui.draft[k];
    const out = S.commit([{ type: 'REGISTER', shop: shop.id, slot: k, area }]);
    if (!out.ok) return;
    delete ui.draft[k];
    const l = out.result.listing;
    X.toast(l ? `저장됐어요 · 테이블 ${X.tables(l.sp / hours(k))}개 판매 시작` : '저장됐어요', 'ok');
  }

  // ── 자리 사기 ─────────────────────────────────────
  // 산 만큼 오늘 펼 자리에도 바로 더한다 (사고 나서 또 정하지 않아도 되게)
  function addToReg(k, sp) {
    return (s) => {
      const m = s.shops[ui.shop], h = hours(k);
      const max = Math.floor(E.usable(s, m, k) / h);
      return { type: 'REGISTER', shop: m.id, slot: k, area: Math.min(max, Math.floor((m.reg[k] * h + sp) / h)) };
    };
  }
  function offerCard(l) {
    const z = D.zones[l.zone], v = view(l.zone, l.slot), h = hours(l.slot);
    const sp = l.sp, split = l.kind === 'new' ? E.splitNew(sp, z.price) : E.splitTrade(sp, z.price, v.level);
    return `<section class="e-card"><div class="e-offer">
      <div><div class="who">${esc(st().shops[l.seller].name)}</div>
        <div class="what">${seats(sp / h)}</div><div class="when">${X.time(l.slot)}</div></div>
      <button class="e-btn" data-buy="${l.id}" data-ver="${l.version}">구매 · ${won(split.total)}</button></div></section>`;
  }
  function newCard(shop) {
    const z = D.zones[shop.zone], v = view(shop.zone, z.newSlot), h = hours(z.newSlot);
    if (!v.newOpen) return `<section class="e-card"><h3>${X.time(z.newSlot)} <span class="e-tag new">신규</span></h3>
      <p class="e-slot-s r" style="margin:0">이번 주 판매 중단 · 소음 기준 초과</p></section>`;
    if (v.newLeft < NEW_CHUNK) return `<section class="e-card"><h3>${X.time(z.newSlot)} <span class="e-tag new">신규</span></h3><p class="e-hint" style="margin:0">이번 주 신규 자리가 모두 판매됐어요</p></section>`;
    const split = E.splitNew(NEW_CHUNK, z.price);
    return `<section class="e-card hl"><div class="e-offer">
      <div><div class="who"><span class="e-tag new">신규</span> 상생협의체</div>
        <div class="what">${seats(NEW_CHUNK / h)}</div><div class="when">${X.time(z.newSlot)} · 남은 자리 ${X.tables(v.newLeft / h)}개</div></div>
      <button class="e-btn" data-buynew="1">구매 · ${won(split.total)}</button></div>
      <p class="e-hint">결제 금액의 60%는 동네 주민 기금으로 적립돼요</p></section>`;
  }
  function receiptCard(r) {
    const parts = [['판매 가게', r.split.seller, 'var(--cool)'], ['주민 기금', r.split.resident, 'var(--fly)'], ['관리비', r.split.mgmt, 'var(--amb)'], ['운영비', r.split.platform, '#8a93b5']]
      .filter((p) => p[1] > 0);
    return `<div class="e-res buy" aria-live="polite"><b>구매 완료</b>
      <p>${X.time(r.slot)} · <b>${seats(r.area)}</b> 추가 · 오늘 자리에 반영됐어요</p>
      <p>결제 금액 <b>${won(r.split.total)}</b></p>
      <div class="e-split" aria-hidden="true">${parts.map((p) => `<i style="width:${p[1] / r.split.total * 100}%;background:${p[2]}"></i>`).join('')}</div>
      <div class="e-legend">${parts.map((p) => `<span style="--c:${p[2]}">${p[0]} ${won(p[1])}</span>`).join('')}</div></div>`;
  }
  function viewBuy(shop) {
    const offers = st().listings.filter((l) => l.status === 'open' && l.kind === 'trade' && l.zone === shop.zone && l.seller !== shop.id);
    return `<h2 class="e-h">자리 구매</h2>
      <p class="e-lead">이웃 가게가 판매하는 야외 자리를 구매할 수 있어요. 구매한 자리는 당일만 사용돼요.</p>
      ${ui.receipt ? receiptCard(ui.receipt) : ''}
      <h3 class="e-q">이웃 가게 판매 자리</h3>
      ${offers.length ? offers.map(offerCard).join('') : '<div class="e-note">지금 판매 중인 자리가 없어요.</div>'}
      <h3 class="e-q">신규 자리</h3>
      ${newCard(shop)}
      <div class="e-note">결제 금액 일부는 골목 주민 기금으로 적립돼요. (가게 간 거래 15% · 신규 자리 60%)</div>`;
  }
  function buy(id, ver) {
    const shop = me(), l = st().listings.find((x) => x.id === id);
    if (!l) return;
    const z = D.zones[l.zone], h = hours(l.slot), split = E.splitTrade(l.sp, z.price, view(l.zone, l.slot).level);
    const out = S.commit([{ type: 'BUY', buyer: shop.id, listing: id, version: ver }, addToReg(l.slot, l.sp)],
      { onLost: () => { ui.receipt = null; render(); } });
    if (!out.ok) return;
    ui.receipt = { slot: l.slot, area: l.sp / h, split };
    X.toast('구매 완료', 'ok');
  }
  function buyNew() {
    const shop = me(), z = D.zones[shop.zone], k = z.newSlot;
    const split = E.splitNew(NEW_CHUNK, z.price);
    const out = S.commit([{ type: 'LIST_NEW', zone: shop.zone, slot: k, sp: NEW_CHUNK },
      (s, prev) => ({ type: 'BUY', buyer: shop.id, listing: prev.result.listing.id, version: prev.result.listing.version }),
      addToReg(k, NEW_CHUNK)], { onLost: () => { ui.receipt = null; render(); } });
    if (!out.ok) return;
    ui.receipt = { slot: k, area: NEW_CHUNK / hours(k), split };
    X.toast('구매 완료', 'ok');
  }

  // ── 정산 ──────────────────────────────────────────
  function viewMoney(shop) {
    const mine = st().trades.filter((t) => t.seller === shop.id || t.buyer === shop.id).slice().reverse();
    const got = mine.filter((t) => t.seller === shop.id).reduce((a, t) => a + t.split.seller, 0);
    const paid = mine.filter((t) => t.buyer === shop.id).reduce((a, t) => a + t.split.total, 0);
    return `<h2 class="e-h">정산</h2>
      <section class="e-card hl">
        <p class="e-hint" style="margin:0">정산 합계</p>
        <div class="e-big num">${shop.cash > 0 ? '+' : shop.cash < 0 ? '−' : ''}${won(Math.abs(shop.cash))}</div>
        <div class="e-row"><span>판매 수익</span><b class="plus num">+${won(got)}</b></div>
        <div class="e-row"><span>구매 금액</span><b class="minus num">−${won(paid)}</b></div>
      </section>
      <h2 class="e-h">거래 내역</h2>
      <section class="e-card">${mine.length ? mine.map((t) => {
        const sell = t.seller === shop.id, h = hours(t.slot);
        return `<div class="e-row"><span>${t.day}일차 · ${X.time(t.slot)}<br>${seats(t.sp / h)} ${sell ? '판매' : '구매'}</span>
          <b class="${sell ? 'plus' : 'minus'} num">${sell ? '+' + won(t.split.seller) : '−' + won(t.split.total)}</b></div>`;
      }).join('') : '<p class="e-hint" style="margin:0">거래 내역이 없어요.</p>'}</section>
      <div class="e-note">판매 금액의 70%가 정산돼요. 나머지는 주민 기금·관리비·운영비로 나뉘어요.<br>체험 버전은 실제 결제가 이뤄지지 않아요.</div>`;
  }

  // ── 화면 ──────────────────────────────────────────
  function viewPick() {
    return `<div class="e-pick"><div class="e-brand"><i></i><b>밤소리</b> 사장님</div>
      <h1>가게를<br>선택해 주세요</h1>
      <p>체험용 가게예요. 실제 서비스는 사업자 인증 후 이용할 수 있어요.</p>
      ${Object.keys(D.demoShops).map((id) => { const s = D.demoShops[id]; return `<button class="e-opt" data-shop="${id}" aria-pressed="${ui.shop === id}"><b>${esc(s.name)} · ${esc(s.kind)}</b><span>${esc(D.zones[s.zone].name)}</span></button>`; }).join('')}
    </div>`;
  }
  function render() {
    const nav = $('nav');
    if (!ui.shop) { $('app').innerHTML = viewPick(); nav.hidden = true; return; }
    const shop = me();
    const body = ui.tab === 'buy' ? viewBuy(shop) : ui.tab === 'money' ? viewMoney(shop) : viewTonight(shop);
    $('app').innerHTML = `<header class="e-top">
        <div class="e-top-r"><div class="e-brand"><i></i><b>밤소리</b> 사장님</div>${X.netBadge()}</div>
        <div class="e-where"><h1>${esc(shop.name)} · ${esc(shop.kind)}</h1><span>${esc(D.zones[shop.zone].name)} · ${X.night(st())}</span>
          <button class="e-change" data-pick="1">변경</button></div>
      </header>${body}`;
    nav.hidden = false;
    nav.querySelectorAll('button').forEach((b) => b.setAttribute('aria-current', b.dataset.go === ui.tab ? 'page' : 'false'));
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.shop) { ui.shop = b.dataset.shop; try { localStorage.setItem(SKEY, ui.shop); } catch (x) { /* 계속 */ } ui.draft = {}; ui.receipt = null; render(); return; }
    if (b.dataset.pick) { ui.shop = null; render(); return; }
    if (b.dataset.go) { ui.tab = b.dataset.go; history.replaceState(null, '', '#' + ui.tab); render(); window.scrollTo(0, 0); return; }
    if (b.dataset.st) {
      const k = b.dataset.st, shop = me(), h = hours(k);
      const max = Math.floor(E.usable(st(), shop, k) / h);
      const cur = ui.draft[k] !== undefined ? ui.draft[k] : shop.reg[k];
      ui.draft[k] = Math.max(0, Math.min(max, cur + Number(b.dataset.d)));
      if (ui.draft[k] === shop.reg[k]) delete ui.draft[k];
      render(); return;
    }
    if (b.dataset.reg) { register(b.dataset.reg); render(); return; }
    if (b.dataset.buy) { buy(b.dataset.buy, Number(b.dataset.ver)); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    if (b.dataset.buynew) { buyNew(); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  });

  // 밤이 바뀌면 고치던 값은 버린다
  let lastDay = null;
  S.subscribe(() => { if (lastDay !== st().day) { ui.draft = {}; ui.receipt = null; lastDay = st().day; } X.whenIdle(render); });
  S.init({ say: X.say }).then(() => { lastDay = st().day; render(); });
})();
