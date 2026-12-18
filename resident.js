/* 밤소리 주민 앱 — 오늘 밤 소음 예보 / 야장 신고 / 동네 기금 투표
 * 규칙은 engine.js, 원장은 store.js. 여기서는 보여 주기만 한다. */
(function () {
  'use strict';
  const E = window.Engine, D = window.DATA, S = window.Store, X = window.Easy;
  const { $, esc, won } = X;
  const ZKEY = 'bamsori-home-zone' + (Bam.live ? '-live' : '');
  const TABS = ['tonight', 'report', 'fund'];
  const fixed = new URLSearchParams(location.search).get('zone');   // 노트북 주민 탭에 띄울 때 ?zone=euljiro (저장 안 함)
  const saved = fixed || (() => { try { return localStorage.getItem(ZKEY); } catch (e) { return null; } })();
  const ui = {
    zone: D.zones[saved] ? saved : null,
    tab: TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'tonight',
    rep: null,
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
    if (!base && !v.isNew) return '야외 영업 제한';
    if (!base) return v.newOpen ? ['올해 새로 열린 시간 · 기준 초과 시 다시 닫힘', out].filter(Boolean).join('<br>') : '이번 주 야외 영업 중단 (소음 기준 초과)';
    if (v.level > 0) return [`야외 자리 <b>${X.cut(v.mult)} 축소</b> 중 (지난주 소음 기준 초과)`, out].filter(Boolean).join('<br>');
    return [out, v.median4 > v.lim ? '소음 기준 초과' : ''].filter(Boolean).join(' · ');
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
      return { k: v.k, c, big: t, word: true, sub: open ? (on ? X.m2(on) : '영업 없음') : (v.isNew ? '일시 중단' : '영업 제한') };
    });
    return `${X.nightStrip(segs, '오늘 밤 소음 예보')}
      <h2 class="e-h">시간대별 영업 현황</h2>
      <section class="e-card">${rows}</section>
      ${Bam.hoursNotice(zk)}
      <button class="e-btn sec" data-go="report">야외 영업 신고</button>`;
  }

  // ── 신고 ──────────────────────────────────────────
  function defaultRep(zk) {
    const shop = shopsOf(zk).find((s) => s.demo) || shopsOf(zk)[0];
    return { zone: zk, shop: shop.id, slot: '23-01', reason: null, photo: false };
  }
  function viewReport(zk) {
    if (!ui.rep || ui.rep.zone !== zk) ui.rep = defaultRep(zk);
    const r = ui.rep;
    const mine = st().reports.filter((x) => x.resident === S.meId(zk) && x.day === st().day);
    const left = Math.max(0, E.REPORTS_PER_DAY - mine.length);
    const shops = shopsOf(zk).slice().sort((a, b) => b.demo - a.demo);
    const history = mine.slice().reverse().map(x => {
      const status = x.confirmed === null ? '확인 대기' : x.confirmed ? '위반 확인' : '조치 없음';
      return `<div class="e-row report-item"><div><b>${esc(st().shops[x.shop].name)} · ${esc(x.reason)}</b>
        <div class="e-hint">${X.time(x.slot)}</div></div><strong>${status}</strong></div>`;
    }).join('');
    return `<div class="report-title"><h2 class="e-h">야외 영업 신고</h2><span>오늘 ${left}회 남음</span></div>
      ${history ? `<section class="e-card" aria-live="polite"><h3>오늘 신고 내역</h3>${history}</section>` : ''}
      ${left ? `<section class="e-card report-form">
        <label class="e-q" for="rShop">가게</label>
        <select class="e-sel" id="rShop">${shops.map((s) => `<option value="${s.id}" ${s.id === r.shop ? 'selected' : ''}>${esc(s.name)}${s.kind ? ' · ' + esc(s.kind) : ''}</option>`).join('')}</select>
        <div class="e-q">시간대</div>
        <div class="e-chips" role="group" aria-label="시간대">${D.slots.map((sl) => `<button class="e-chip" data-rslot="${sl.k}" aria-pressed="${sl.k === r.slot}">${X.time(sl.k)}</button>`).join('')}</div>
        <div class="e-q">신고 사유</div>
        <div class="e-chips" role="group" aria-label="신고 사유">${E.REPORT_REASONS.map((reason) => `<button class="e-chip" data-reason="${reason}" aria-pressed="${r.reason === reason}">${reason}</button>`).join('')}</div>
        <label class="e-check"><input type="checkbox" id="rPhoto" ${r.photo ? 'checked' : ''}> 현장 사진 첨부 <small>선택 · 모의 첨부</small></label>
        <button class="e-btn" id="rSend" ${r.reason ? '' : 'disabled'}>신고하기</button>
      </section>` : '<div class="e-note">오늘 신고 가능 횟수를 모두 사용했어요.</div>'}
      <p class="e-foot report-disclaimer">체험용 · 실제 민원 접수와 사진 전송은 없어요.</p>`;
  }
  function sendReport() {
    const r = ui.rep;
    if (!r.reason) return;
    const out = S.commit([{ type: 'REPORT', resident: S.meId(r.zone), shop: r.shop, slot: r.slot, reason: r.reason, photo: r.photo }]);
    if (!out.ok) return;
    r.photo = false;
    r.reason = null;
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
      <h2 class="e-h">기금 사용처 투표</h2>
      <p class="e-lead">1인 1표 · 변경 가능</p>
      <div class="e-vote">${E.VOTE_OPTIONS.map((o) => {
        const pct = total ? Math.round(t[o.k] / total * 100) : 0;
        return `<button data-vote="${o.k}" aria-pressed="${my === o.k}"><i style="width:${pct}%"></i>
          <span>${esc(o.lab)}${my === o.k ? '<em>내 선택</em>' : ''}</span><b class="num">${t[o.k]}표</b></button>`;
      }).join('')}</div>
      <p class="e-hint">${total}명 참여 · 가상 주민 ${virt}명 포함</p>`;
  }

  // ── 화면 ──────────────────────────────────────────
  function viewPick() {
    return `<div class="e-pick"><div class="e-top-r">${X.brand('주민')}<button data-install>${Bam.icon('install',16)}앱 설치</button></div>
      <h1>우리 동네 선택</h1>
      ${Object.keys(D.zones).map((zk) => `<button class="e-opt" data-zone="${zk}" aria-pressed="${ui.zone === zk}"><b>${esc(D.zones[zk].name)}</b><span>${ZDESC[zk] || ''}</span></button>`).join('')}
      <p class="e-foot"><a target="_top" href="${Bam.home}">← 밤소리 예산 처음 화면</a></p></div>`;
  }
  function render() {
    const nav = $('nav');
    if (!ui.zone) { $('app').innerHTML = viewPick(); nav.hidden = true; return; }
    const zk = ui.zone;
    const body = ui.tab === 'report' ? viewReport(zk) : ui.tab === 'fund' ? viewFund(zk) : viewTonight(zk);
    $('app').innerHTML = X.header('주민',D.zones[zk].name,X.night(st())) + body;
    nav.hidden = false;
    nav.querySelectorAll('button').forEach((b) => b.setAttribute('aria-current', b.dataset.go === ui.tab ? 'page' : 'false'));
  }

  function switchTab(tab) {
    const toast = $('toast');
    if (toast) toast.hidden = true;
    ui.tab = tab;
    render();
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange',()=>{
    if (TABS.includes(location.hash.slice(1))) switchTab(location.hash.slice(1));
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-history'))return X.inbox(null,ui.zone);
    if (b.dataset.zone) { ui.zone = b.dataset.zone; try { if (!fixed) localStorage.setItem(ZKEY, ui.zone); } catch (x) { /* 계속 */ } ui.rep = null; render(); return; }
    if (b.dataset.pick) { ui.zone = null; render(); return; }
    if (b.dataset.go) { history.replaceState(null, '', '#' + b.dataset.go); switchTab(b.dataset.go); return; }
    if (b.dataset.rslot) { ui.rep.slot = b.dataset.rslot; render(); return; }
    if (b.dataset.reason) { ui.rep.reason = b.dataset.reason; render(); return; }
    if (b.id === 'rSend') { sendReport(); render(); return; }
    if (b.dataset.vote) {
      const had = (st().votes[ui.zone] || {})[S.meId(ui.zone)];
      const r = S.commit([{ type: 'VOTE', zone: ui.zone, resident: S.meId(ui.zone), option: b.dataset.vote }]);
      if (r.ok) X.toast(had ? '투표를 변경했어요' : '투표했어요', 'ok');
      render();
    }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'rShop') { ui.rep.shop = e.target.value; }
    else if (e.target.id === 'rPhoto') ui.rep.photo = e.target.checked;
  });

  // 다른 휴대폰에서 생긴 일 알리기: 우리 동네 기금이 쌓임 · 주 판정
  let seen = null;
  const snap = () => ({ zone: ui.zone, trades: st().trades.length, day: st().day, week: st().week, lv: ui.zone ? X.levels(E, D, st(), ui.zone) : null });
  function notice() {
    const prev = seen; seen = snap();
    if (prev && prev.day !== seen.day) { ui.rep = null; }
    if (!prev || !seen.zone || prev.zone !== seen.zone) return;
    if (seen.trades < prev.trades || seen.week < prev.week) return;          // 시연 초기화
    if (seen.week > prev.week) { const w = X.weekNotice(E, prev.lv, seen.lv); X.notify(w.title, w.body, w.bad ? 'ng' : 'ok'); return; }
    const add = st().trades.slice(prev.trades).filter((t) => t.zone === seen.zone).reduce((a, t) => a + t.split.resident, 0);
    if (add) X.notify(`동네 기금 +${won(add)}`, `${D.zones[seen.zone].name}에서 야외 자리 거래가 있었어요`, 'ok');
  }

  S.subscribe(() => { document.querySelector('dialog[data-inbox]')?.close(); notice(); X.whenIdle(render); });
  S.init({ say: X.say }).then(() => { seen = snap(); render(); });
})();
