/* 밤소리 사장님 앱 — 시간대별 면적 / 자리 구매 / 정산
 * 화면 말: SP → 야외 면적 "24㎡", ×0.8 → "20% 축소", 신규 예산 → "신규 자리". 규칙은 engine.js 그대로. */
(function () {
  'use strict';
  const E = window.Engine, D = window.DATA, S = window.Store, X = window.Easy;
  const { $, esc, won } = X;
  const SKEY = 'bamsori-my-shop' + (Bam.live ? '-live' : '');
  const TABS = ['tonight', 'buy', 'money'];
  const NEW_CHUNK = 24;   // 새로 연 자리는 12㎡ × 2시간씩 판다
  const fixed = new URLSearchParams(location.search).get('shop');   // 노트북 상인 탭에 띄울 때 ?shop=A (저장 안 함)
  const saved = fixed || (() => { try { return localStorage.getItem(SKEY); } catch (e) { return null; } })();
  const ui = {
    shop: D.demoShops[saved] ? saved : null,
    tab: TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'tonight',
    draft: {}, receipt: null,
  };
  const st = () => S.state;
  const me = () => st().shops[ui.shop];
  const hours = (k) => D.slots.find((s) => s.k === k).hours;
  const view = (zk, k) => E.zoneView(D, st(), zk).find((v) => v.k === k);
  const seats = (area) => X.m2(area);

  // ── 오늘 자리 ─────────────────────────────────────
  /** 시간대 상태: c(색) · short(띠) · text(카드) */
  function slotState(shop, v) {
    const z = D.zones[shop.zone], base = z.baseSlots.includes(v.k);
    if (!base && !v.isNew) return { c: 'off', short: '영업 제한', text: '야외 영업 제한' };
    if (!base && shop.hold[v.k] === 0) return v.newOpen ? { c: 'n', short: '신규 판매', text: '' } : { c: 'r', short: '판매 중단', text: '' };
    if (v.level > 0) return { c: 'r', short: `${X.cut(v.mult)} 축소`, text: `${X.cut(v.mult)} 축소 중 · 지난주 소음 기준 초과` };
    if (v.median4 > v.lim) return { c: 'y', short: '주의', text: `주의 · 이번 주도 기준을 넘으면 다음 주 ${X.cut(E.MULT[1])} 축소` };
    return { c: 'g', short: '정상', text: '정상 운영' };
  }
  function strip(shop, hasNotice) {
    return X.nightStrip(E.zoneView(D, st(), shop.zone).map((v) => {
      const s = slotState(shop, v), draft = ui.draft[v.k] !== undefined ? ui.draft[v.k] : shop.reg[v.k];
      const base = D.zones[shop.zone].baseSlots.includes(v.k);
      if (s.c === 'off' && hasNotice) {
        return { k: v.k, c: 'off', big: Bam.icon('info', 19), sub: s.short, jump: true, target: 'limit', action: '사유 보기' };
      }
      const big = s.c === 'off' || (!base && !draft) ? '–' : `${X.n(draft)}<small>㎡</small>`;
      return { k: v.k, c: s.c, big, sub: s.short, jump: s.c !== 'off' };
    }), '오늘의 야외 자리');
  }
  function slotCard(shop, v, hasNotice) {
    const k = v.k, z = D.zones[shop.zone], h = hours(k), base = z.baseSlots.includes(k);
    const hold = shop.hold[k];
    const S0 = slotState(shop, v);
    // 두 심야 시간대는 같은 사유이므로 안내를 한 번만 표시한다.
    if (S0.c === 'off') return hasNotice ? '' : `<section class="e-card slot off" id="slot-${k}"><h3>${X.time(k)}</h3><p class="e-slot-s off">${S0.text}</p></section>`;
    if (!base && hold === 0) {
      return `<section class="e-card slot ${S0.c}" id="slot-${k}"><h3>${X.time(k)} <span class="e-tag new">신규</span></h3>
        ${v.newOpen ? `<p class="e-hint">신규 자리 구매 후 영업 가능</p>
          <button class="e-btn sec" data-go="buy">신규 자리 구매하기</button>`
          : '<p class="e-slot-s r" style="margin:0">이번 주 판매 중단 · 소음 기준 초과</p>'}</section>`;
    }
    const use = E.usable(st(), shop, k), maxArea = Math.floor(use / h);
    const reg = shop.reg[k], draft = ui.draft[k] !== undefined ? ui.draft[k] : reg;
    const status = [S0.c, S0.text];
    const manual = st().listings.filter((l) => l.status === 'open' && !l.auto && l.seller === shop.id && l.slot === k).reduce((a, l) => a + l.sp, 0);
    const restSP = Math.max(0, use - draft * h - manual);
    const earn = restSP ? E.splitTrade(restSP, z.price, v.level).seller : 0;
    const listed = st().listings.filter((l) => l.status === 'open' && l.seller === shop.id && l.slot === k);
    const today = st().trades.filter((t) => t.day === st().day && t.slot === k && (t.seller === shop.id || t.buyer === shop.id));
    const sold = today.filter((t) => t.seller === shop.id), bought = today.filter((t) => t.buyer === shop.id);
    return `<section class="e-card slot ${S0.c}" id="slot-${k}">
      <div class="slot-info"><h3>${X.time(k)}</h3>
      <span class="e-slot-s ${status[0]}">${S0.short}</span></div>
      <div class="e-step"><button data-st="${k}" data-d="-2" aria-label="${draft === 1 ? 1 : 2}㎡ 줄이기" ${draft <= 0 ? 'disabled' : ''}>−</button>
        <output class="num">${seats(draft)}<small>최대 ${X.m2(maxArea)}</small></output>
        <button data-st="${k}" data-d="2" aria-label="${maxArea - draft === 1 ? 1 : 2}㎡ 늘리기" ${draft >= maxArea ? 'disabled' : ''}>+</button></div>
      ${S0.c === 'r' && status[1].includes('·') ? `<p class="e-hint">${status[1]}</p>` : ''}
      ${restSP && draft !== reg ? `<p class="e-hint">남는 <b>${seats(restSP / h)}</b>는 자동으로 판매돼요 · 판매 시 <b>+${won(earn)}</b></p>` : ''}
      ${draft !== reg ? `<button class="e-btn" data-reg="${k}">저장하기 <small>· ${X.m2(reg)} → ${X.m2(draft)}</small></button>` : ''}
      ${listed.length ? `<p class="e-hint">판매 중 · <b>${seats(listed.reduce((a, l) => a + l.sp, 0) / h)}</b></p>` : ''}
      ${sold.length ? `<p class="e-hint">오늘 판매 · <b>${seats(sold.reduce((a, t) => a + t.sp, 0) / h)}</b> · <b>+${won(sold.reduce((a, t) => a + t.split.seller, 0))}</b></p>` : ''}
      ${bought.length ? `<p class="e-hint">오늘 구매 · <b>${seats(bought.reduce((a, t) => a + t.sp, 0) / h)}</b> 포함</p>` : ''}
    </section>`;
  }
  function viewTonight(shop) {
    const notice = Bam.hoursNotice(shop.zone);
    const pen = shop.penalty, active = E.penaltyActive(st(), shop);
    return `${pen ? `<section class="e-card bad"><h3>야외 영업 위반 확인</h3>
        <p class="e-hint" style="margin:0">${active
          ? `야외 면적 한도 ${X.cut(E.PENALTY)} 축소 중 · 무사고 ${pen.clean}/${E.PENALTY_CLEAN_NIGHTS}회`
          : `오늘 한도는 그대로예요. 다음 영업일부터 야외 면적 한도가 <b>${X.cut(E.PENALTY)}</b> 줄어요.`}
        <br>문제없이 ${E.PENALTY_CLEAN_NIGHTS}번 영업하면 한도가 돌아와요.</p></section>` : ''}
      ${strip(shop, !!notice)}
      <h2 class="e-h">시간대별 면적</h2>
      <p class="e-lead">오후 6시까지 변경 · 남는 면적은 자동 판매</p>
      ${E.zoneView(D, st(), shop.zone).map((v) => slotCard(shop, v, !!notice)).join('')}
      ${notice}`;
  }
  function register(k) {
    const shop = me(), area = ui.draft[k];
    const out = S.commit([{ type: 'REGISTER', shop: shop.id, slot: k, area }]);
    if (!out.ok) return;
    delete ui.draft[k];
    const l = out.result.listing;
    X.toast(l ? `저장됐어요 · ${X.m2(l.sp / hours(k))} 판매 시작` : '저장됐어요', 'ok');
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
        <div class="what">${seats(NEW_CHUNK / h)}</div><div class="when">${X.time(z.newSlot)} · 남은 자리 ${X.m2(v.newLeft / h)}</div></div>
      <button class="e-btn" data-buynew="1">구매 · ${won(split.total)}</button></div>
</section>`;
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
      <p class="e-lead">오늘 밤만 사용 가능</p>
      ${ui.receipt ? receiptCard(ui.receipt) : ''}
      <h3 class="e-q">이웃 가게 판매 자리</h3>
      ${offers.length ? offers.map(offerCard).join('') : '<div class="e-note">지금 판매 중인 자리가 없어요.</div>'}
      <h3 class="e-q">신규 자리</h3>
      ${newCard(shop)}
      ${Bam.hoursNotice(shop.zone)}`;
  }
  function confirmPurchase(id,version) {
    const shop=me(), day=st().day, z=D.zones[shop.zone];
    const l=id ? st().listings.find(o=>o.id===id) : null;
    if(id && (!l||l.status!=='open'||l.version!==version))return X.toast('이미 바뀐 자리예요. 다시 확인해 주세요.','ng');
    const k=l?l.slot:z.newSlot, amount=l?l.sp:NEW_CHUNK;
    const price=l?E.splitTrade(amount,z.price,view(shop.zone,k).level):E.splitNew(amount,z.price);
    const rows=[['판매 가게',price.seller],['주민 기금',price.resident],['관리비',price.mgmt],['운영비',price.platform]];
    const seller=l?st().shops[l.seller].name:'상생협의체';
    const html=`<div class="order"><small>${esc(seller)} · ${X.time(k)}</small>
      <strong>${seats(amount/hours(k))} <span>${won(price.total)}</span></strong></div>
      ${rows.filter(row=>row[1]>0).map(([text,v])=>`<div class="e-row"><span>${text}</span><b>${won(v)}</b></div>`).join('')}
      <p class="e-hint">오늘 밤만 사용 가능 · 체험용으로 실제 결제되지 않아요.</p>`;
    const dialog=Bam.sheet('구매 내역 확인',html,won(price.total)+' 구매',()=>{
      const now=st(), current=now.listings.find(o=>o.id===id);
      if(now.day!==day||shop.id!==ui.shop|| (id&&(!current||current.status!=='open'||current.version!==version||current.sp!==amount))){
        X.toast('거래 조건이 바뀌었어요. 다시 확인해 주세요.','ng');render();return;
      }
      if(id)buy(id,version);else buyNew();
      render();window.scrollTo(0,0);
    });
    dialog.dataset.order='';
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
      <div class="e-note">판매 금액의 70% 정산</div>`;
  }

  // ── 화면 ──────────────────────────────────────────
  function viewPick() {
    return `<div class="e-pick"><div class="e-top-r">${X.brand('사장님')}<button data-install>${Bam.icon('install',16)}앱 설치</button></div>
      <h1>내 가게 선택</h1>
      ${Object.keys(D.demoShops).map((id) => { const s = D.demoShops[id]; return `<button class="e-opt" data-shop="${id}" aria-pressed="${ui.shop === id}"><b>${esc(s.name)} · ${esc(s.kind)}</b><span>${esc(D.zones[s.zone].name)}</span></button>`; }).join('')}
      <p class="e-foot"><a target="_top" href="${Bam.home}">← 밤소리 예산 처음 화면</a></p>
    </div>`;
  }
  function render() {
    const nav = $('nav');
    if (!ui.shop) { $('app').innerHTML = viewPick(); nav.hidden = true; return; }
    const shop = me();
    const body = ui.tab === 'buy' ? viewBuy(shop) : ui.tab === 'money' ? viewMoney(shop) : viewTonight(shop);
    $('app').innerHTML = X.header('사장님',shop.name+' · '+shop.kind,D.zones[shop.zone].name+' · '+X.night(st())) + body;
    nav.hidden = false;
    nav.querySelectorAll('button').forEach((b) => b.setAttribute('aria-current', b.dataset.go === ui.tab ? 'page' : 'false'));
  }

  window.addEventListener('hashchange',()=>{
    if(TABS.includes(location.hash.slice(1))){ui.tab=location.hash.slice(1);render();window.scrollTo(0,0);}
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-history')) return X.inbox(ui.shop,me().zone);
    if (b.dataset.shop) { ui.shop = b.dataset.shop; try { if (!fixed) localStorage.setItem(SKEY, ui.shop); } catch (x) { /* 계속 */ } ui.draft = {}; ui.receipt = null; render(); return; }
    if (b.dataset.pick) { ui.shop = null; render(); window.scrollTo(0, 0); return; }
    if (b.dataset.jump) { const el = $('slot-' + b.dataset.jump); if (el) el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); return; }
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
    if (b.dataset.buy) confirmPurchase(b.dataset.buy,Number(b.dataset.ver));
    if (b.dataset.buynew) confirmPurchase();
  });

  // 다른 휴대폰에서 생긴 일 알리기: 내 자리가 팔림 · 야외 영업 위반 확인 · 주 판정
  let seen = null;
  function snap() {
    const m = ui.shop && st().shops[ui.shop];
    return { shop: ui.shop, trades: st().trades.length, week: st().week, pen: !!(m && m.penalty), lv: m ? X.levels(E, D, st(), m.zone) : null };
  }
  function notice() {
    const prev = seen; seen = snap();
    if (!prev || !seen.shop || prev.shop !== seen.shop) return;
    if (seen.trades < prev.trades || seen.week < prev.week) return;          // 시연 초기화
    if (seen.week > prev.week) { const w = X.weekNotice(E, prev.lv, seen.lv); X.notify(w.title, w.body, w.bad ? 'ng' : 'ok'); return; }
    const sold = st().trades.slice(prev.trades).filter((t) => t.seller === seen.shop);
    if (sold.length) {
      const n = sold.reduce((a, t) => a + t.sp / hours(t.slot), 0), got = sold.reduce((a, t) => a + t.split.seller, 0);
      X.notify(`내 자리가 팔렸어요 · +${won(got)}`, `${X.time(sold[0].slot)} ${X.m2(n)} · 정산에 바로 반영됐어요`, 'ok');
    }
    if (seen.pen && !prev.pen) X.notify('자치구가 위반을 확인했어요', `다음 영업 밤 야외 자리가 ${X.cut(E.PENALTY)} 줄어요`, 'ng');
  }

  // 밤이 바뀌면 고치던 값은 버린다
  let lastDay = null;
  S.subscribe(() => { document.querySelector('dialog[data-order],dialog[data-inbox]')?.close(); if (lastDay !== st().day) { ui.draft = {}; ui.receipt = null; lastDay = st().day; } notice(); X.whenIdle(render); });
  S.init({ say: X.say }).then(() => { lastDay = st().day; seen = snap(); render(); });
})();
