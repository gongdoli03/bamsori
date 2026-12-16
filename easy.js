/* 주민 앱·상인 앱 공통: 쉬운 말로 바꾸기, 알림, 머리 표시.
 * 앱 화면에는 SP·dB·중앙값·×0.8 같은 말을 쓰지 않는다. 시간은 "밤 9시~11시", 자리는 "테이블 n개". */
(function () {
  'use strict';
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

  window.Easy = {
    TABLE, $, esc, won, toast,
    time: (k) => TIME[k] || k,
    tables: (area) => Math.floor(area / TABLE),
    /** "테이블 12개" (+ 작은 ㎡) */
    seats(area, withM2) {
      const n = Math.floor(area / TABLE);
      return `테이블 ${n}개` + (withM2 ? ` <small>${area % 1 ? area.toFixed(1) : area}㎡</small>` : '');
    },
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
    /** 입력 중(선택 상자)이면 손 뗀 뒤 다시 그리기 */
    whenIdle(fn) {
      const a = document.activeElement;
      if (a && a.tagName === 'SELECT') { a.addEventListener('blur', () => fn(), { once: true }); return; }
      fn();
    },
  };
})();
