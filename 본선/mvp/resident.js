/* 밤소리 주민 앱 — 오늘 밤 소음 예보 / 야장 신고 / 동네 기금 투표
 * 규칙은 engine.js, 원장은 store.js. 여기서는 보여 주기만 한다. */
(function () {
  'use strict';
  const E = window.Engine, D = window.DATA, S = window.Store, X = window.Easy;
  const { $, esc, won } = X;
  const ZKEY = 'bamsori-home-zone';
  const TABS = ['tonight', 'report', 'fund'];
  const fixed = new URLSearchParams(location.search).get('zone');   // 노트북 주민 탭에 띄울 때 ?zone=euljiro (저장 안 함)
  const saved = fixed || (() => { try { return localStorage.getItem(ZKEY); } catch (e) { return null; } })();
  const ui = {
    zone: D.zones[saved] ? saved : null,
    tab: TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'tonight',
    rep: null, res: null,
  };
  const st = () => S.state;
  const shopsOf = (zk) => Object.values(st().shops).filter((s) => s.zone === zk);
  const ZDESC = { euljiro: '을지로동 · 호프·포차 골목', sindang: '신당5동 · 주택가 고깃집 골목' };

  // ── 오늘 밤 ───────────────────────────────────────
  // 미세먼지 앱처럼 조용 / 보통 / 시끄러움 세 단계
  function light(v) {
    const f = E.forecast(v.median4, 0, v.lim);
    return f.risk === 'high' ? ['r', '시끄러움'] : f.risk === 'mid' ? ['y', '보통'] : ['g', '조용'];
  }
  function slotExtra(zk, v) {
    const z = D.zones[zk], base = z.baseSlots.includes(v.k);
    const on = shopsOf(zk).filter((s) => s.reg[v.k] > 0);
    const area = on.reduce((a, s) => a + s.reg[v.k], 0);
    const out = area ? `야외 <b>${X.m2(area)}</b> · 가게 ${on.length}곳` : '';
    if (!base && !v.isNew) return '야외 영업 없음';
    if (!base) return v.newOpen ? ['올해 새로 열린 시간 · 기준 초과 시 다시 닫힘', out].filter(Boolean).join('<br>') : '이번 주 야외 영업 중단 (소음 기준 초과)';
    const why = v.level > 0 ? `야외 자리 <b>${X.cut(v.mult)} 축소</b> 중 (지난주 소음 기준 초과)`
      : v.median4 > v.lim ? `이번 주도 기준을 넘으면 다음 주 ${X.cut(E.MULT[1])} 축소` : '';
    return [why, out].filter(Boolean).join('<br>');
  }
  function viewTonight(zk) {
    const rows = E.zoneView(D, st(), zk).map((v) => {
      const [c, t] = light(v);
      const x = slotExtra(zk, v);
      return `<div class="e-slot"><span class="e-light ${c}" aria-hidden="true"></span>
        <div><div class="e-slot-t">${X.time(v.k)}</div><div class="e-slot-s ${c}">${t}</div></div>
        ${x ? `<div class="e-slot-x">${x}</div>` : ''}</div>`;
    }).join('');
    const segs = E.zoneView(D, st(), zk).map((v) => {
      const z = D.zones[zk], base = z.baseSlots.includes(v.k);
      const on = shopsOf(zk).filter((s) => s.reg[v.k] > 0).reduce((a, s) => a + s.reg[v.k], 0);
      const [c, t] = light(v);
      const open = base || (v.isNew && v.newOpen);
      return { k: v.k, c, big: t, word: true, sub: open ? (on ? X.m2(on) : '영업 없음') : '영업 없음' };
    });
    return `${X.nightStrip(segs, '오늘 밤 소음 예보')}
      <h2 class="e-h">오늘 밤 소음 예보</h2>
      <p class="e-lead">최근 4주 소음 센서 기록 기준</p>
      <section class="e-card">${rows}</section>
      <div class="e-note">소음 기준을 넘은 시간대는 민원 없이도 <b>다음 주 가게 야외 자리가 자동으로 줄어요.</b> 조용해지면 다시 늘어나요.</div>
      <button class="e-btn sec" data-go="report">시끄러운 가게 신고하기</button>
      <p class="e-foot">소음 데이터: 서울시 S-DoT (2026년 11월 실측 · 시범 기간은 예측값)</p>`;
  }

  // ── 신고 ──────────────────────────────────────────
  function defaultRep(zk) {
    const shop = shopsOf(zk).find((s) => s.demo) || shopsOf(zk)[0];
    const slot = '23-01';
    return { zone: zk, shop: shop.id, slot, area: shop.reg[slot], photo: true };
  }
  function viewReport(zk) {
    if (!ui.rep || ui.rep.zone !== zk) ui.rep = defaultRep(zk);
    const r = ui.rep, shop = st().shops[r.shop], reg = shop.reg[r.slot];
    const mine = st().reports.filter((x) => x.resident === S.meId(zk) && x.day === st().day);
    const left = E.REPORTS_PER_DAY - mine.length;
    const shops = shopsOf(zk).slice().sort((a, b) => b.demo - a.demo);
    const res = ui.res && ui.res.zone === zk ? ui.res : null;
    return `<h2 class="e-h">야장 신고</h2>
      <p class="e-lead">가게가 등록한 야외 자리와 자동으로 비교해요.</p>
      ${res ? resultCard(res) : ''}
      <section class="e-card">
        <div class="e-q"><em>1</em>가게</div>
        <select class="e-sel" id="rShop" aria-label="가게">${shops.map((s) => `<option value="${s.id}" ${s.id === r.shop ? 'selected' : ''}>${esc(s.name)}${s.kind ? ' · ' + esc(s.kind) : ''}</option>`).join('')}</select>
        <div class="e-q"><em>2</em>시간</div>
        <div class="e-chips" role="group" aria-label="시간">${D.slots.map((sl) => `<button class="e-chip" data-rslot="${sl.k}" aria-pressed="${sl.k === r.slot}">${X.time(sl.k)}</button>`).join('')}</div>
        <div class="e-q"><em>3</em>밖에 나온 야외 면적</div>
        <div class="e-step"><button data-rt="-2" aria-label="2㎡ 줄이기" ${r.area <= 0 ? 'disabled' : ''}>−</button>
          <output class="num">${X.m2(r.area)}</output><button data-rt="2" aria-label="2㎡ 늘리기">+</button></div>
        <p class="e-hint">${reg ? `등록 면적 <b>${X.m2(reg)}</b>` : '<b>이 시간 야외 영업 미등록</b>'}</p>
        <div class="e-q"><em>4</em>사진 <small class="e-hint">선택</small></div>
        <label class="e-check"><input type="checkbox" id="rPhoto" ${r.photo ? 'checked' : ''}> 사진 첨부 <small class="e-hint">체험 버전은 업로드되지 않아요</small></label>
        <button class="e-btn" id="rSend" ${left ? '' : 'disabled'}>신고하기 <small>· 오늘 ${left}회 남음</small></button>
      </section>
      <div class="e-note">신고자 정보는 가게에 공개되지 않아요. 확인되면 <b>해당 가게만</b> 야외 자리가 ${X.cut(E.PENALTY)} 줄고, 영업일 ${E.PENALTY_CLEAN_NIGHTS}일 동안 문제가 없으면 원래대로 돌아와요.</div>
      ${mine.length ? `<h2 class="e-h">오늘 신고 내역</h2><section class="e-card">${mine.slice().reverse().map((x) =>
        `<div class="e-row"><span>${esc(st().shops[x.shop].name)} · ${X.time(x.slot)}</span><b>${x.confirmed ? '확인됨' : '정상 영업'}</b></div>`).join('')}</section>` : ''}`;
  }
  function resultCard(res) {
    const cmp = `<p>등록 ${res.reg ? X.m2(res.reg) : '없음'} · 신고 ${X.m2(res.area)}</p>`;
    return res.confirmed
      ? `<div class="e-res hit" aria-live="polite"><b>신고가 확인됐어요</b>${cmp}
          <p>${esc(res.name)}의 야외 자리가 다음 영업일부터 <b>${X.cut(E.PENALTY)}</b> 줄어요.</p></div>`
      : `<div class="e-res ok" aria-live="polite"><b>등록 범위 안이에요</b>${cmp}
          <p>${esc(res.name)} · 정상 영업 중이라 조치 없이 종료됐어요.</p></div>`;
  }
  function sendReport() {
    const r = ui.rep, shop = st().shops[r.shop], reg = shop.reg[r.slot];
    const out = S.commit([{ type: 'REPORT', resident: S.meId(r.zone), shop: r.shop, slot: r.slot, observedArea: r.area, photo: r.photo }],
      { onLost: () => { ui.res = null; render(); } });
    if (!out.ok) return;
    ui.res = { zone: r.zone, confirmed: out.result.report.confirmed, name: shop.name, reg, area: r.area };
    X.toast('신고가 접수됐어요', 'ok');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ── 동네 기금 ─────────────────────────────────────
  function viewFund(zk) {
    const z = D.zones[zk], f = st().funds[zk];
    const tr = st().trades.filter((t) => t.zone === zk);
    const t = E.tally(st(), zk), votes = st().votes[zk] || {};
    const total = Object.keys(votes).length, virt = Object.keys(votes).filter((k) => k.startsWith('v-')).length;
    const my = votes[S.meId(zk)];
    const recent = tr.slice(-4).reverse();
    return `<h2 class="e-h">${esc(z.name)} 동네 기금</h2>
      <section class="e-card hl">
        <p class="e-hint" style="margin:0">적립금</p>
        <div class="e-big num">${won(f.resident)}</div>
        ${recent.length ? recent.map((x) => `<div class="e-row"><span>${x.kind === 'new' ? '신규 자리 판매' : '가게 간 자리 거래'} · ${X.time(x.slot)}</span><b class="plus num">+${won(x.split.resident)}</b></div>`).join('')
          : '<p class="e-hint">아직 적립된 금액이 없어요.</p>'}
      </section>
      <div class="e-note">가게들이 야외 자리를 사고팔 때 일부가 적립돼요. 구청 예산이 아닌 <b>골목 주민 몫</b>이에요.<br>적립 비율: 가게 간 거래 15% · 신규 자리 판매 60%</div>
      <h2 class="e-h">기금 사용처 투표</h2>
      <p class="e-lead">1인 1표 · 언제든 변경할 수 있어요</p>
      <div class="e-vote">${E.VOTE_OPTIONS.map((o) => {
        const pct = total ? Math.round(t[o.k] / total * 100) : 0;
        return `<button data-vote="${o.k}" aria-pressed="${my === o.k}"><i style="width:${pct}%"></i>
          <span>${esc(o.lab)}${my === o.k ? '<em>내 선택</em>' : ''}</span><b class="num">${t[o.k]}표</b></button>`;
      }).join('')}</div>
      <p class="e-hint">${total}명 참여 (체험용 가상 주민 ${virt}명 포함)</p>`;
  }

  // ── 화면 ──────────────────────────────────────────
  function viewPick() {
    return `<div class="e-pick"><div class="e-brand"><i></i><b>밤소리</b> 주민</div>
      <h1>어느 골목에<br>사세요?</h1>
      <p>우리 골목 소음 예보와 동네 기금을 알려드려요.</p>
      ${Object.keys(D.zones).map((zk) => `<button class="e-opt" data-zone="${zk}" aria-pressed="${ui.zone === zk}"><b>${esc(D.zones[zk].name)}</b><span>${ZDESC[zk] || ''}</span></button>`).join('')}
      <p class="e-foot">체험 버전 · 실제 서비스는 거주지 인증 후 이용할 수 있어요<br><a href="index.html">← 밤소리 예산 처음 화면</a></p></div>`;
  }
  function render() {
    const nav = $('nav');
    if (!ui.zone) { $('app').innerHTML = viewPick(); nav.hidden = true; return; }
    const zk = ui.zone;
    const body = ui.tab === 'report' ? viewReport(zk) : ui.tab === 'fund' ? viewFund(zk) : viewTonight(zk);
    $('app').innerHTML = `<header class="e-top">
        <div class="e-top-r"><div class="e-brand"><i></i><b>밤소리</b> 주민</div>${X.netBadge()}</div>
        <div class="e-where"><h1>${esc(D.zones[zk].name)}</h1><span>${X.night(st())}</span>
          <button class="e-change" data-pick="1">변경</button></div>
      </header>${body}`;
    nav.hidden = false;
    nav.querySelectorAll('button').forEach((b) => b.setAttribute('aria-current', b.dataset.go === ui.tab ? 'page' : 'false'));
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.zone) { ui.zone = b.dataset.zone; try { if (!fixed) localStorage.setItem(ZKEY, ui.zone); } catch (x) { /* 계속 */ } ui.rep = null; ui.res = null; render(); return; }
    if (b.dataset.pick) { ui.zone = null; render(); return; }
    if (b.dataset.go) { ui.tab = b.dataset.go; history.replaceState(null, '', '#' + ui.tab); render(); window.scrollTo(0, 0); return; }
    if (b.dataset.rslot) { const s = st().shops[ui.rep.shop]; ui.rep.slot = b.dataset.rslot; ui.rep.area = s.reg[ui.rep.slot]; render(); return; }
    if (b.dataset.rt) { ui.rep.area = Math.max(0, Math.min(120, ui.rep.area + Number(b.dataset.rt))); render(); return; }
    if (b.id === 'rSend') { sendReport(); render(); return; }
    if (b.dataset.vote) {
      const had = (st().votes[ui.zone] || {})[S.meId(ui.zone)];
      const r = S.commit([{ type: 'VOTE', zone: ui.zone, resident: S.meId(ui.zone), option: b.dataset.vote }]);
      if (r.ok) X.toast(had ? '투표를 변경했어요' : '투표했어요', 'ok');
      render();
    }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'rShop') { ui.rep.shop = e.target.value; ui.rep.area = st().shops[ui.rep.shop].reg[ui.rep.slot]; render(); }
    else if (e.target.id === 'rPhoto') ui.rep.photo = e.target.checked;
  });

  // 다른 휴대폰에서 생긴 일 알리기: 우리 동네 기금이 쌓임 · 주 판정
  let seen = null;
  const snap = () => ({ zone: ui.zone, trades: st().trades.length, week: st().week, lv: ui.zone ? X.levels(E, D, st(), ui.zone) : null });
  function notice() {
    const prev = seen; seen = snap();
    if (!prev || !seen.zone || prev.zone !== seen.zone) return;
    if (seen.trades < prev.trades || seen.week < prev.week) return;          // 시연 초기화
    if (seen.week > prev.week) { const w = X.weekNotice(E, prev.lv, seen.lv); X.notify(w.title, w.body, w.bad ? 'ng' : 'ok'); return; }
    const add = st().trades.slice(prev.trades).filter((t) => t.zone === seen.zone).reduce((a, t) => a + t.split.resident, 0);
    if (add) X.notify(`동네 기금 +${won(add)}`, `${D.zones[seen.zone].name}에서 야외 자리 거래가 있었어요`, 'ok');
  }

  S.subscribe(() => { notice(); X.whenIdle(render); });
  S.init({ say: X.say }).then(() => { seen = snap(); render(); });
})();
