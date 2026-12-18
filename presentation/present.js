// 발표는 자체 장면 상태만 사용한다. 실제 체험 기록은 읽거나 변경하지 않는다.
(async function () {
  'use strict';
  const q = new URLSearchParams(location.search);
  const root = document.getElementById('view');
  const D = window.DATA, E = window.Engine;
  const cutTxt = (m) => (m >= 1 ? '원래대로' : Math.round((1 - m) * 100) + '% 축소');
  function homeStrip() {
    const st = E.createState(D);
    const zk = 'euljiro', z = D.zones[zk];
    const T = { '21-23': '밤 9시', '23-01': '11시', '01-03': '새벽 1시', '03-05': '3시' };
    const views = E.zoneView(D, st, zk);
    const risk = (v) => { const f = E.forecast(v.median4, 0, v.lim).risk; return f === 'high' ? ['r', '시끄러움'] : f === 'mid' ? ['y', '보통'] : ['g', '조용']; };
    const ban = views.map((v) => v.k === '21-23'
      ? `<div class="hs-seg on"><b>영업</b></div>` : `<div class="hs-seg shut"><b>닫힘</b></div>`).join('');
    const ours = views.map((v) => {
      const [c, t] = risk(v), base = z.baseSlots.includes(v.k);
      const over = v.median4 > v.lim;
      return `<div class="hs-seg ${c}"><b>${base ? '영업' : '닫힘'}</b><span>${t}</span>${over ? `<em>기준 초과 시<br>다음 주 ${cutTxt(E.MULT[1])}</em>` : ''}</div>`;
    }).join('');
    return `<figure class="hs" aria-label="을지로12길 오늘 밤 비교">
      <div class="hs-row"><p class="hs-lab">23시 일괄 금지</p><div class="hs-bar">${ban}</div></div>
      <div class="hs-row ours"><p class="hs-lab">밤소리 예산</p><div class="hs-bar">${ours}</div></div>
      <div class="hs-ruler" aria-hidden="true"><span></span><div>${views.map((v) => `<span>${T[v.k]}</span>`).join('')}<i>5시</i></div></div>
      <figcaption>을지로12길 · 최근 4주 소음 센서 기준</figcaption>
    </figure>`;
  }

  if (q.has('pdf')) {
    document.body.classList.add('pdf');
    if (!q.has('s')) {
      document.body.classList.replace('mode-demo', 'mode-home');
      root.innerHTML = `<section class="hm">
        <div class="hm-hero">
          <div>
            <p class="hm-kick">${Bam.icon('sound',18)} 서울 야간경제 활성화 해커톤 · 반딧불이</p>
            <h1>조용한 골목에<br> 더 긴 <em>밤을.</em></h1>
            <p class="hm-lead">남는 자리는 이웃 가게에 팔고, 판매금 일부는 주민 기금으로.<br> 소음 기준을 넘은 시간대만 다음 주 야외 면적을 줄여요.</p>
          </div>
        </div>
        <div class="hm-bottom">${homeStrip()}</div>
      </section>`;
      return;
    }
  } else {
    const shared = await Net.hello();
    if (shared?.url) {
      window.BAMSORI_SHARED = true;
      window.BAMSORI_URL = shared.url;
    }
  }
  window.Demo.mount(root);
})();
