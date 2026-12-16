/* 밤소리 예산 — 원장 보관소 (주민 앱·상인 앱이 함께 씀)
 * 공유판 서버(공유판.py)가 있으면 같은 원장을 모든 기기와 나눠 쓰고, 없으면(file://) 이 기기에만 저장한다.
 * 노트북 전체 화면(app.js)과 같은 방식·같은 저장 키라서, 혼자 쓰는 모드에서도 탭끼리 같은 상태를 본다. */
(function () {
  'use strict';
  const E = window.Engine, D = window.DATA;
  const KEY = 'bamsori-mvp-v1';

  // 시연용 가상 주민 투표 (app.js와 같은 값이어야 기기마다 같은 원장이 된다)
  const SEED_VOTES = { euljiro: { window: 5, sleep: 4, clean: 2 }, sindang: { clean: 3, window: 2, sleep: 3 } };
  function seeded(s) {
    Object.keys(SEED_VOTES).forEach((zk) => {
      if (s.votes[zk] && Object.keys(s.votes[zk]).length) return;
      let i = 0;
      Object.keys(SEED_VOTES[zk]).forEach((opt) => {
        for (let j = 0; j < SEED_VOTES[zk][opt]; j++) {
          const r = E.reduce(D, s, { type: 'VOTE', zone: zk, resident: `v-${zk}-${++i}`, option: opt });
          if (r.ok) s = r.state;
        }
      });
    });
    return s;
  }
  const fresh = () => seeded(E.createState(D));
  function load() {
    try { const s = JSON.parse(localStorage.getItem(KEY)); return s && s.v === 1 ? s : null; } catch (e) { return null; }
  }

  const NET = { on: false, host: false, url: '', epoch: '', n: 0, base: null, pending: [], busy: false, online: true, devices: 0 };
  let st = seeded(load() || E.createState(D));
  const subs = [];
  let say = () => {};
  const emit = () => subs.forEach((f) => { try { f(); } catch (e) { console.error(e); } });
  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

  function save() { if (NET.on) return; try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* 계속 */ } }

  // 묶음을 차례로 reduce. 함수 항목은 (직전 상태, 직전 결과)로 동작을 만든다. 하나라도 막히면 아무것도 안 바뀜.
  function step(s, items) {
    const acts = [];
    let r = null;
    for (const it of items) {
      const a = typeof it === 'function' ? it(s, r) : it;
      if (!a) return { ok: false, error: 'CHANGED', msg: '그 사이 상황이 바뀌었어요' };
      try { r = E.reduce(D, s, a); } catch (e) { return { ok: false, error: 'BAD_INPUT', msg: '처리할 수 없는 동작' }; }
      if (!r.ok) return r;
      s = r.state; acts.push(a);
    }
    return { ok: true, state: s, acts, result: r && r.result };
  }
  function lost(it, o) {
    say(o, true);
    if (it.onLost) it.onLost(o);
  }
  function refold() {
    let s = NET.base;
    NET.pending = NET.pending.filter((it) => {
      const o = step(s, it.items);
      if (!o.ok) { lost(it, o); return false; }
      s = o.state; return true;
    });
    st = s;
    emit();
  }
  function rebuild(epoch) { NET.epoch = epoch; NET.n = 0; NET.base = fresh(); }

  async function pull(wait) {
    const r = await Net.log(NET.epoch, NET.n, wait);
    if (r.status !== 200 || !r.body || !Array.isArray(r.body.acts)) throw new Error('log ' + r.status);
    const b = r.body;
    NET.devices = b.devices || 0;
    let changed = false;
    if (b.epoch !== NET.epoch || b.n < NET.n) {
      const wasReset = !!NET.epoch && b.epoch !== NET.epoch;
      rebuild(b.epoch); changed = true;
      if (wasReset) { NET.pending = []; say({ ok: true, msg: '데이터가 초기화됐어요' }); }
    }
    const skip = NET.n - b.from;
    if (skip < 0) { rebuild(b.epoch); return pull(false); }
    b.acts.slice(skip).forEach((acts) => {
      const o = step(NET.base, acts);
      if (o.ok) NET.base = o.state;
      changed = true;
    });
    NET.n = Math.max(NET.n, b.n);
    return changed;
  }
  function setOnline(v) { if (NET.online !== v) { NET.online = v; emit(); } }

  async function flush() {
    if (NET.busy) return;
    NET.busy = true;
    try {
      while (NET.pending.length) {
        const it = NET.pending[0];
        const o = step(NET.base, it.items);
        if (!o.ok) { NET.pending.shift(); lost(it, o); continue; }
        let r;
        try { r = await Net.act(NET.epoch, NET.n, o.acts); } catch (e) { setOnline(false); await sleep(1500); continue; }
        setOnline(true);
        if (r.status === 200) { NET.base = o.state; NET.n = r.body.n; NET.pending.shift(); continue; }
        if (r.status === 409) { try { await pull(false); } catch (e) { await sleep(800); } continue; }
        NET.pending.shift(); lost(it, { ok: false, error: 'SERVER', msg: (r.body && r.body.error) || '공유판이 받지 않았어요' });
      }
    } finally {
      NET.busy = false;
      refold();
    }
  }
  async function listen() {
    for (;;) {
      try { const changed = await pull(true); setOnline(true); if (changed && !NET.busy) refold(); }
      catch (e) { setOnline(false); await sleep(2000); }
    }
  }

  // 혼자 쓰는 모드: 같은 브라우저의 다른 탭(노트북 전체 화면 등)이 바꾸면 따라간다
  window.addEventListener('storage', (e) => {
    if (NET.on || e.key !== KEY) return;
    const s = load();
    st = seeded(s || E.createState(D));
    emit();
  });

  window.Store = {
    get state() { return st; },
    net: NET,
    /** 화면에 바로 반영하고, 공유판이면 서버에 적힐 때까지 대기 줄에. 밀리면 onLost(결과). */
    commit(items, opt) {
      opt = opt || {};
      const out = step(st, items);
      if (!out.ok) { if (!opt.quiet) say(out, false); return out; }
      st = out.state;
      if (NET.on) { NET.pending.push({ items, onLost: opt.onLost }); flush(); } else save();
      return out;
    },
    /** 기기 주민 번호 (공유판에서는 기기마다 다름 → 한 사람 한 표) */
    meId(zk) { return (NET.on ? 'me-' + Net.dev + '-' : 'me-') + zk; },
    subscribe(f) { subs.push(f); },
    /** say(결과, 밀림여부): 앱이 쉬운 말로 알림을 띄운다 */
    async init(opt) {
      if (opt && opt.say) say = opt.say;
      if (!window.Net || !/^https?:$/.test(location.protocol)) return;
      const h = await Net.hello();
      if (!h) return;
      NET.on = true; NET.host = !!h.host; NET.url = h.url || ''; NET.devices = h.devices || 0;
      rebuild(h.epoch);
      try { await pull(false); } catch (e) { NET.online = false; }
      st = NET.base;
      listen();
    },
  };
})();
