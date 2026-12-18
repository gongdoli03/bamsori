/* 공통 아이콘 · 확인 창 · 홈 화면 설치 */
(() => {
  'use strict';
  const paths = {
    bell:'M5 10a7 7 0 0 1 14 0v4l2 4H3l2-4ZM10 21q2 2 4 0',
    next:'m9 5 7 7-7 7', down:'m5 9 7 7 7-7', arrow:'M4 12h16m-7-7 7 7-7 7',
    external:'M5 19 19 5M6 5h13v13', close:'m6 6 12 12M6 18 18 6', play:'M6 4v16l14-8Z',
    sun:'M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2M6 12a6 6 0 1 0 12 0 6 6 0 1 0-12 0',
    moon:'M21 14A9.5 9.5 0 0 1 10 3a9.5 9.5 0 1 0 11 11ZM17 2v6m-3-3h6',
    pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM9.5 10a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
    chart:'M3 3v18h18M8 16v-6m5 6V4m5 12V8',
    shop:'M4 11v10h16V11M2 10l3-7h14l3 7q-2 4-5 0-2 4-5 0-2 4-5 0-3 4-5 0M10 21v-6h4v6',
    house:'m2 11 10-9 10 9m-17-2v12h5v-7h4v7h5V9',
    gov:'M2 9 12 3l10 6ZM5 12v6m5-6v6m4-6v6m5-6v6M2 21h20',
    clock:'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M12 6v6l4 2',
    sound:'M2 11v2m5-6v10m5-14v18m5-14v10m5-6v2',
    wallet:'M20 9V6H5a2 2 0 0 1 0-4h12v4M3 4v14a2 2 0 0 0 2 2h15v-5m1-5h-5a2.5 2.5 0 0 0 0 5h5z',
    phone:'M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2Zm4 17h2',
    install:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
    check:'m4 12 5 5L20 6', info:'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M12 11v5m0-9v.1',
    flag:'M5 21V3m0 1c6-5 9 4 15 0v10c-6 4-9-5-15 0',
    reset:'M3 4v6h6M3 10a9 9 0 1 1 2 8',
    screen:'M2 4h20v13H2zM12 17v4m-4 0h8'
  };
  const icon=(key,size=20)=>`<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[key]}"/></svg>`;
  // 모달은 자동 갱신되는 앱 본문 바깥에 둔다.
  function sheet(title,html,label,confirm){
    document.querySelector('.sheet')?.close();
    const d=document.createElement('dialog');
    d.className='sheet'; d.setAttribute('aria-label',title);
    d.innerHTML=`<header><h2>${title}</h2><button aria-label="닫기" data-close>${icon('close')}</button></header><div class="sheet-body">${html}</div>
      ${label?`<div class="sheet-actions"><button data-close>취소</button><button data-confirm>${label}</button></div>`:''}`;
    document.body.append(d);
    d.addEventListener('close',()=>d.remove(),{once:true});
    d.onclick=e=>{
      if(e.target===d||e.target.closest('[data-close]'))d.close();
      if(e.target.closest('[data-confirm]')&&d.open){d.close();confirm();}
    };
    d.showModal();
    return d;
  }
  const root = new URL('.', document.currentScript.src);
  const live = document.body.hasAttribute('data-live') || new URLSearchParams(location.search).get('live') === '1';
  // 신당5동 시범 운영 시간 안내. 주별 소음 판정과는 별개다.
  function hoursNotice(zone) {
    if (zone !== 'sindang') return '';
    return `<aside class="hours-note" id="slot-limit" aria-label="신당5동 시범 운영 시간">
      <strong>${icon('moon',17)} 새벽 1시~5시 · 야외 영업 제한</strong>
      <p>신당5동은 주거지역이에요. 주민의 수면을 보호하기 위해 시범 기간에는 야외 영업을 <b>새벽 1시까지만</b> 허용해요.</p>
    </aside>`;
  }
  window.Bam = {
    hoursNotice,
    icon, sheet, live,
    ledgerKey: live ? 'bamsori-live-v1' : 'bamsori-mvp-v1',
    home: live ? 'demo/index.html' + (document.body.classList.contains('resident') ? '#resident' : '#merchant') : 'index.html'
  };
  document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon,18)+el.innerHTML);
  let promptInstall;
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();promptInstall=e});
  document.addEventListener('click',async e=>{
    if(!e.target.closest('[data-install]'))return;
    if(promptInstall){const ask=promptInstall;promptInstall=null;await ask.prompt();return}
    const secure=window.isSecureContext&&location.protocol!=='file:';
    sheet('홈 화면에 추가',`<div class="install-help"><img src="mark.svg" width="56" alt=""><h3>밤소리 예산</h3>
      ${!secure?'<p>이 주소에서는 앱 설치를 지원하지 않아요. 설치하려면 HTTPS 주소에서 열어 주세요.</p>':''}
      <p><b>iPhone · Safari</b><br>공유 메뉴에서 ‘홈 화면에 추가’를 선택하세요.</p>
      <p><b>Android · Chrome</b><br>브라우저 메뉴에서 ‘홈 화면에 추가’ 또는 ‘앱 설치’를 선택하세요.</p>
      <p>설치한 앱에서 사장님과 주민 화면을 선택할 수 있어요. 여러 기기의 실시간 공유에는 공유판 연결이 필요해요.</p></div>`);
  });
  // 공유판은 서버 원장이 필요하므로 단독 체험에서만 오프라인 파일을 받는다.
  window.Bam.prepareOffline=()=>{
    if('serviceWorker' in navigator&&window.isSecureContext&&/^https?:$/.test(location.protocol)&&window.top===window&&!new URLSearchParams(location.search).has('pdf')){
      navigator.serviceWorker.register(new URL('sw.js',root),{updateViaCache:'none'}).catch(e=>console.warn('오프라인 저장 불가',e.message));
    }
  };
})();
