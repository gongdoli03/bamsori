/* 주민 앱·상인 앱 공통: 쉬운 말로 바꾸기, 알림, 머리 표시.
 * 앱 화면에는 SP·dB·중앙값·×0.8 같은 말을 쓰지 않는다. 시간은 "밤 9시~11시", 자리는 야외 면적 "24㎡" (1 SP = 1㎡ × 1시간, 기획안과 같은 단위). */
(function () {
  'use strict';
  try { if (window.top !== window) document.documentElement.classList.add('in-frame'); } catch (e) { /* 계속 */ }   // 노트북 상인·주민 탭 안
  const icons = {
    tonight: 'M20.6 14A9 9 0 0 1 10 3.4 9 9 0 1 0 20.6 14ZM17 3v6m-3-3h6',
    buy: 'M5 8h14l1 13H4L5 8Zm4 2V6a3 3 0 0 1 6 0v4',
    money: 'M20 9V6H5a2 2 0 0 1 0-4h12v4M3 4v14a2 2 0 0 0 2 2h15v-5m1-5h-5a2.5 2.5 0 0 0 0 5h5z',
    report: 'M5 21V3m0 1c6-5 9 4 15 0v10c-6 4-9-5-15 0',
    fund: 'M3 17h3l5 3 10-6q-1-3-8 1m-10-3h5l5 2v2H9M12 11V7Q5 7 5 2q7 0 7 5 0-6 8-6-1 7-8 6'
  };
  document.querySelectorAll('.e-nav button').forEach(b => {
    b.querySelector('i').innerHTML = `<svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[b.dataset.go]}"/></svg>`;
  });
  const TABLE = 2;   // 야외 테이블 1개(의자 포함) ≈ 2㎡ (노트북 화면의 신고 안내와 같은 가정)
  const TIME = {
    '21-23': '밤 9시~11시', '23-01': '밤 11시~새벽 1시', '01-03': '새벽 1시~3시', '03-05': '새벽 3시~5시',
  };
  const ERR = {
    OVER_BUDGET: '사용 가능한 자리를 초과했어요',
    HOLD_LIMIT: '시간대별 최대 보유량(골목 전체의 30%)을 초과했어요',
    ALREADY_FILLED: '이미 판매된 자리예요',
    STALE: '이미 판매된 자리예요',
    SELF_TRADE: '내 가게 자리는 구매할 수 없어요',
    OTHER_ZONE: '다른 골목 자리예요',
    NEW_BLOCKED: '이번 주 신규 자리 판매가 중단됐어요',
    NOT_NEW_SLOT: '판매 중인 신규 자리가 없어요',
    NOT_ENOUGH: '남은 자리가 부족해요',
    REPORT_LIMIT: '오늘 신고 가능 횟수(3회)를 모두 사용했어요',
    CHANGED: '정보가 변경됐어요. 다시 시도해 주세요',
    BAD_INPUT: '다시 시도해 주세요',
  };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const won = (v) => Math.round(v).toLocaleString('ko-KR') + '원';

  let timer = null;
  function toast(msg, kind) {
    let t = $('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite'); document.body.appendChild(t); }
    t.textContent = msg; t.className = 'e-toast ' + (kind || ''); t.hidden = false;
    clearTimeout(timer); timer = setTimeout(() => { t.hidden = true; }, 3600);
  }

  // 다른 휴대폰에서 생긴 일: 위에서 내려오는 알림 (5초, 누르면 닫힘)
  let ntimer = null;
  function notify(title, body, kind) {
    let n = $('notice');
    if (!n) {
      n = document.createElement('button'); n.id = 'notice'; n.type = 'button'; n.setAttribute('aria-live', 'assertive');
      n.addEventListener('click', () => { n.hidden = true; });
      document.body.appendChild(n);
    }
    n.className = 'e-notice ' + (kind || 'ok');
    n.innerHTML = `<i aria-hidden="true"></i><span><small>밤소리 · 방금</small><b>${esc(title)}</b>${body ? `<em>${esc(body)}</em>` : ''}</span>`;
    n.hidden = false; n.style.animation = 'none'; void n.offsetWidth; n.style.animation = '';
    try { const ua = navigator.userActivation; if (navigator.vibrate && (!ua || ua.hasBeenActive)) navigator.vibrate(kind === 'ng' ? [60, 60, 60] : 60); } catch (e) { /* 계속 */ }
    clearTimeout(ntimer); ntimer = setTimeout(() => { n.hidden = true; }, 5500);
  }
  /** 주 판정 알림 문장: 시간대별 단계(0·1·2) 전후 비교 → { title, body, bad } */
  function weekNotice(E, before, after) {
    const ch = Object.keys(after).filter((k) => before[k] !== undefined && before[k] !== after[k]);
    if (!ch.length) return { title: '이번 주 소음 판정이 나왔어요', body: '바뀐 시간대 없이 지난주와 같아요', bad: false };
    return {
      title: '이번 주 소음 판정이 나왔어요',
      body: ch.map((k) => `${TIME[k] || k} ${after[k] ? `${Easy.cut(E.MULT[after[k]])} 축소` : '원래대로'}`).join(' · '),
      bad: ch.some((k) => after[k] > before[k]),
    };
  }

  const {icon,sheet} = window.Bam;
  function brand(role){
    return `<a href="${Bam.home}" target="_top" class="e-brand"><img src="mark.svg" width="28" alt="">밤소리 예산</a><span class="e-role">${role}</span>`;
  }
  function header(role,title,desc){
    return `<header class="e-top">
      <div class="e-top-r">${brand(role)}<span class="spacer"></span>${Easy.netBadge()}
      <button class="e-bell" data-history aria-label="알림함">${icon('bell',22)}</button></div>
      <div class="e-where"><button class="e-change" data-pick="1" aria-label="${esc(title)} 변경">${esc(title)}${icon('down',17)}</button><span>${esc(desc)}</span></div></header>`;
  }
  // 원장에서 현재 가게 또는 내 주민 ID와 관련된 내역만 다시 만든다.
  function inbox(shop,zone){
    const S=window.Store, s=S.state, events=[];
    for(const t of s.trades){
      const sale=t.seller===shop;
      if(shop ? (!sale&&t.buyer!==shop) : t.zone!==zone)continue;
      const amount=shop ? (sale?t.split.seller:t.split.total) : t.split.resident;
      const title=shop ? (sale?'자리 판매':'자리 구매') : '동네 기금 적립';
      const hours=window.DATA.slots.find(sl=>sl.k===t.slot).hours;
      events.push({id:t.id,day:t.day,slot:t.slot,icon:'wallet',title,detail:Easy.m2(t.sp/hours)+' · '+(shop&&!sale?'−':'+')+won(amount)});
    }
    for(const r of s.reports){
      if(shop ? r.shop!==shop || !r.confirmed : r.resident!==S.meId(zone))continue;
      events.push({id:r.id,day:r.day,slot:r.slot,icon:'flag',title:r.confirmed===null?'확인 대기':r.confirmed?'위반 확인':'조치 없음',detail:esc(s.shops[r.shop].name)+' · '+esc(r.reason)});
    }
    events.sort((a,b)=>Number(b.id.slice(1))-Number(a.id.slice(1)));
    const box=sheet('알림함',`<div class="inbox">${events.map(e=>`<article><i>${icon(e.icon)}</i><div><small>${e.day}일차 · ${TIME[e.slot]}</small><b>${e.title}</b><span>${e.detail}</span></div></article>`).join('')||'<p>아직 거래나 신고 기록이 없어요.</p>'}</div>`);
    box.dataset.inbox='';
  }
  window.Easy = {
    brand, header, inbox,
    notify, weekNotice,
    /** 골목 시간대별 축소 단계 */
    levels: (E, D, st, zk) => Object.fromEntries(E.zoneView(D, st, zk).map((v) => [v.k, v.level])),
    TABLE, $, esc, won, toast,
    time: (k) => TIME[k] || k,
    /** 면적 숫자 · "24㎡" */
    n: (area) => (area % 1 ? area.toFixed(1) : String(area)),
    m2: (area) => (area % 1 ? area.toFixed(1) : String(area)) + '㎡',
    /** ×0.8 → "20%" */
    cut: (mult) => Math.round((1 - mult) * 100) + '%',
    night(st) { return (st.day - 1) % 2 === 0 ? '금요일 밤' : '토요일 밤'; },
    errText(o) { return ERR[o.error] || o.msg || '요청을 처리하지 못했어요'; },
    /** Store.init의 say: 막힌 동작·밀린 동작·초기화를 쉬운 말로 */
    say(o, lostRace) {
      if (o.ok) { toast(o.msg, 'ok'); return; }
      toast(Easy.errText(o), 'ng');
    },
    /** 머리 오른쪽 연결 표시 */
    netBadge() {
      const N = window.Store.net;
      if (!N.on) return '';
      const w = N.pending.length;
      return N.online
        ? `<span class="e-net on"><i></i>${w ? '전송 중' : '실시간'}</span>`
        : `<span class="e-net off"><i></i>연결 끊김</span>`;
    },
    /** 밤 띠: segs = [{k, c:'g|y|r|n|off', big, sub, word, jump}] — 밤 9시~새벽 5시 한 줄 */
    nightStrip(segs, label) {
      const seg = (x) => {
        const inner = `<time>${x.k.replace("-", "–")}시</time><b>${x.big}</b><span>${x.sub}</span>`;
        const cls = `e-seg ${x.c}${x.word ? ' word' : ''}`;
        const aria = `${TIME[x.k] || x.k} ${String(x.big).replace(/<[^>]+>/g, '')} ${x.sub}`;
        return x.jump ? `<button class="${cls}" data-jump="${x.target || x.k}" aria-label="${aria}${x.action ? ' · ' + x.action : ''}">${inner}</button>`
          : `<div class="${cls}" role="listitem" aria-label="${aria}">${inner}</div>`;
      };
      return `<section class="e-night"><h2>${label}</h2><p>${label.includes("소음") ? "최근 4주 센서 기록 기준" : "시간대별 야외 면적"}</p><div class="e-night-bar" aria-label="${label}">${segs.map(seg).join('')}</div></section>`;
    },
    /** 입력 중(선택 상자)이면 손 뗀 뒤 다시 그리기 */
    whenIdle(fn) {
      const a = document.activeElement;
      if (a && a.tagName === 'SELECT') { a.addEventListener('blur', () => fn(), { once: true }); return; }
      fn();
    },
  };
})();
