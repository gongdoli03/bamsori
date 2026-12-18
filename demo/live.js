// 현장 시연에서만 같은 원장을 쓰는 두 앱을 나란히 표시한다.
(function () {
  'use strict';
  const PHONES = {
    merchant: { title: '사장님 앱', page: 'merchant.html', what: '오늘 펼 야외 면적을 정하고, 남는 자리를 팔거나 이웃 자리를 사요.',
      phones: [['merchant.html?shop=A', '상인 A'], ['merchant.html?shop=B', '상인 B']] },
    resident: { title: '주민 앱', page: 'resident.html', what: '오늘 밤 소음 예보를 보고, 야장을 신고하고, 동네 기금 쓰임새에 투표해요.',
      phones: [['resident.html?zone=euljiro', '주민 · 을지로'], ['merchant.html?shop=A', '상인 A · 신고받는 가게']] },
  };
  function renderPhones(kind) {
    const v = document.getElementById('view'), P = PHONES[kind];
    const steps=kind==='merchant'?['상인 A의 밤 11시 자리를 4㎡ 줄여 저장해요.','상인 B가 자리 구매에서 4㎡를 선택해요.','배분 내역을 확인하고 2,000원 구매를 눌러요.']:['주민 앱의 신고에서 밤 11시를 선택해요.','상인 A와 신고 사유를 골라 접수해요.','자치구에서 위반을 확인한 뒤 가게 알림을 봐요.'];
    if (v.dataset.phones === kind) return;            // 이미 떠 있으면 다시 그리지 않는다 (앱 안 화면 유지)
    v.dataset.phones = kind;
    v.innerHTML = `<section class="ph">
      <div class="ph-side">
        <div class="ph-icon">${Bam.icon(kind==='merchant'?'shop':'house',26)}</div><h1>${P.title}</h1>
        <p>${P.what}</p>
        <ol class="ph-tip">${steps.map(step=>`<li>${step}</li>`).join('')}</ol>
        <a class="ph-open" href="../${P.page}?live=1" target="_blank" rel="noopener">앱 열기 ${Bam.icon('external',16)}</a>
        <p class="ph-note">체험판 · 실제 결제나 민원 접수는 없어요.</p>
      </div>
      <div class="ph-row">${P.phones.map(([src, lab]) => `<figure class="ph-dev">
        <figcaption>${Bam.icon(src.startsWith('merchant')?'shop':'house',16)} ${lab}</figcaption>
        <div class="ph-frame"><iframe src="../${src}&amp;live=1" title="${lab} 화면"></iframe></div>
      </figure>`).join('')}</div>
    </section>`;
  }
  window.Live = { renderPhones };
})();
