/* 밤소리 예산 MVP — 공유판 연결 (노트북의 공유판.py와만 말한다).
 * 규칙 계산은 하지 않고 주고받기만. 서버가 없으면(file://, 다른 서버) hello가 null → 기기 혼자 쓰는 모드. */
(function () {
  'use strict';
  const DEV_KEY = 'bamsori-dev';
  let dev = '';
  try { dev = localStorage.getItem(DEV_KEY) || ''; } catch (e) { /* 사생활 모드 */ }
  if (!/^[a-z0-9]{6,20}$/.test(dev)) {
    dev = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    try { localStorage.setItem(DEV_KEY, dev); } catch (e) { /* 저장 못 해도 이번 방문은 같은 id */ }
  }

  async function call(path, opt, ms) {
    const c = new AbortController();
    const t = setTimeout(() => c.abort(), ms);
    try {
      const r = await fetch(path, Object.assign({ cache: 'no-store', signal: c.signal }, opt));
      let body = {};
      try { body = await r.json(); } catch (e) { /* 본문 없음 */ }
      return { status: r.status, body };
    } finally { clearTimeout(t); }
  }
  const post = (path, data, ms) => call(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }, ms);
  const q = (o) => Object.keys(o).map((k) => k + '=' + encodeURIComponent(o[k])).join('&');

  window.Net = {
    dev,
    /** 공유판 서버가 있으면 {epoch, n, host, url, devices}, 없으면 null */
    async hello() {
      if (!/^https?:$/.test(location.protocol)) return null;
      if (!/\.github\.io$/i.test(location.hostname)) {
        // 여러 대가 한꺼번에 접속해 첫 요청이 지연되면 한 번 더 연결한다.
        for (let n = 0; n < 2; n++) {
          try {
            const r = await call('/api/hello?' + q({ dev }), {}, 2000);
            if (r.status === 200 && r.body && typeof r.body.epoch === 'string') return r.body;
            break;
          } catch (e) { if (!navigator.onLine) break; }
        }
      }
      window.Bam?.prepareOffline();
      return null;
    },
    /** since 다음 줄부터. wait면 새 줄이 생길 때까지 서버가 붙잡는다(최대 20초). */
    log(epoch, since, wait) {
      return call('/api/log?' + q(Object.assign({ epoch, since, dev }, wait ? { wait: 1 } : {})), {}, wait ? 30000 : 6000);
    },
    act(epoch, base, acts) { return post('/api/act', { epoch, base, acts, dev }, 6000); },
    reset() { return post('/api/reset', { dev }, 6000); },
  };
})();
