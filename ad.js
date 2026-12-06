/* 광고 시스템 - 사이트에는 <script src=".../ad.js" defer></script> 한 줄만 추가 */
(function () {
  'use strict';
  try {
    var CFG = {
      // Firebase 웹 API 키는 공개돼도 되는 값입니다. 데이터 보호는 firestore.rules 가 담당합니다.
      apiKey: 'AIzaSyCVk98_0AsAIiESnUCT-5hB2f9JIJn-SDY',
      projectId: 'ad47-d9377'
    };
    var DOCS = 'projects/' + CFG.projectId + '/databases/(default)/documents';
    var BASE = 'https://firestore.googleapis.com/v1/' + DOCS;
    var HIDE = 'adsys_hidden', QUEUE = 'adsys_queue2', memory = {};

    function load(k) {
      try { var v = JSON.parse(localStorage.getItem(k)); if (Array.isArray(v)) return v; } catch (e) {}
      return memory[k] || [];
    }
    function save(k, v) {
      memory[k] = v;
      try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
    }

    // ---- Firestore REST 도우미 ----
    function toValue(v) {
      if (v === null || v === undefined) return { nullValue: null };
      if (typeof v === 'boolean') return { booleanValue: v };
      if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
      if (v instanceof Date) return { timestampValue: v.toISOString() };
      return { stringValue: String(v) };
    }
    function toFields(o) {
      var f = {};
      Object.keys(o).forEach(function (k) { f[k] = toValue(o[k]); });
      return f;
    }
    function fromValue(v) {
      if ('stringValue' in v) return v.stringValue;
      if ('booleanValue' in v) return v.booleanValue;
      if ('integerValue' in v) return Number(v.integerValue);
      if ('doubleValue' in v) return Number(v.doubleValue);
      if ('timestampValue' in v) return v.timestampValue;
      return null;
    }
    function fromDoc(doc) {
      var o = {}, f = doc.fields || {};
      Object.keys(f).forEach(function (k) { o[k] = fromValue(f[k]); });
      o.$id = doc.name.split('/').pop();
      return o;
    }
    function eq(field, value) {
      return { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: toValue(value) } };
    }
    function newId() {
      var c = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', a = new Uint8Array(20), s = '', i;
      try { crypto.getRandomValues(a); } catch (e) { for (i = 0; i < 20; i++) a[i] = Math.random() * 256; }
      for (i = 0; i < 20; i++) s += c[a[i] % 62];
      return s;
    }

    function safeUrl(u) {
      try { var p = new URL(u); return p.protocol === 'https:' ? p.href : ''; } catch (e) { return ''; }
    }
    function ratioOf(s) {
      var m = /^\s*(\d+(?:\.\d+)?)\s*[:\/]\s*(\d+(?:\.\d+)?)\s*$/.exec(s || '');
      var r = m ? m[1] / m[2] : 0;
      return r >= 0.1 && r <= 12 ? r : 16 / 9;
    }
    function clamp(n, a, b) { n = Number(n); return isFinite(n) ? Math.min(b, Math.max(a, n)) : a; }

    var TYPES = ['banner', 'card', 'overlay', 'bar'];
    function typeOf(ad) { return TYPES.indexOf(ad.type) < 0 ? 'banner' : ad.type; }
    var BODY = 124, BAR = 80; // card 글자 영역 높이, bar 전체 높이

    // 위치(x,y: 0~100)와 형식/비율로 화면 밖에 나가지 않는 크기/좌표 계산
    function layout(ad, vw, vh) {
      var t = typeOf(ad), r = ratioOf(ad.ratio), m = 8, extra = t === 'card' ? BODY : 0;
      var w = clamp(ad.w, 80, 1200);
      if (t === 'card' || t === 'overlay') w = Math.max(w, 220);
      if (t === 'bar') w = Math.max(w, 300);
      w = Math.min(w, vw - m * 2);
      if (t !== 'bar') w = Math.max(1, Math.min(w, Math.max(80, (vh - m * 2 - extra) * r)));
      var h = t === 'bar' ? BAR : w / r + extra;
      return { w: w, h: h, left: m + (vw - m * 2 - w) * clamp(ad.x, 0, 100) / 100, top: m + Math.max(0, vh - m * 2 - h) * clamp(ad.y, 0, 100) / 100 };
    }
    function place(box, ad, vw, vh) {
      var p = layout(ad, vw, vh);
      box.style.width = p.w + 'px'; box.style.height = p.h + 'px';
      box.style.left = p.left + 'px'; box.style.top = p.top + 'px';
    }

    var CSS = '*{box-sizing:border-box;margin:0;padding:0;font-family:Pretendard,system-ui,-apple-system,"Noto Sans KR",sans-serif}' +
      '.box{--bg:#fff;--fg:#111827;--sub:#6b7280;--line:rgba(15,23,42,.08);--btn:#111827;--btnfg:#fff;position:absolute;pointer-events:auto;border-radius:16px;overflow:hidden;background:var(--bg);color:var(--fg);box-shadow:0 0 0 1px var(--line),0 18px 40px -12px rgba(15,23,42,.35),0 4px 12px rgba(15,23,42,.08);animation:in .35s ease-out}' +
      '.box.dark{--bg:#17191f;--fg:#f3f4f6;--sub:#9ca3af;--line:rgba(255,255,255,.12);--btn:#f9fafb;--btnfg:#111827}' +
      '@keyframes in{from{opacity:0;transform:translateY(10px)}}@media(prefers-reduced-motion:reduce){.box{animation:none}}' +
      'a{text-decoration:none;color:inherit}img{display:block;width:100%;height:100%;object-fit:cover}.media{display:block;overflow:hidden}' +
      '.banner .media,.overlay .media{width:100%;height:100%}' +
      '.tag{display:inline-block;font-size:10px;font-weight:700;letter-spacing:.04em;line-height:1;padding:4px 6px;border-radius:6px;color:#fff;background:rgba(15,23,42,.55);backdrop-filter:blur(8px)}' +
      '.banner>.tag,.card>.tag,.overlay>.tag{position:absolute;left:10px;top:12px;pointer-events:none}' +
      '.bar-ctl{position:absolute;right:8px;top:8px;display:flex;gap:6px}' +
      '.ic{display:flex;align-items:center;justify-content:center;width:28px;height:28px;flex:none;border:0;border-radius:50%;cursor:pointer;color:#fff;background:rgba(15,23,42,.55);backdrop-filter:blur(8px);transition:background .15s}' +
      '.ic:hover{background:rgba(15,23,42,.85)}.ic.report:hover{background:#e11d48}svg{width:14px;height:14px;flex:none}' +
      'button:focus-visible,a:focus-visible{outline:2px solid #3b82f6;outline-offset:2px}' +
      '.title,.desc{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.title{font-size:15px;font-weight:700;line-height:20px}.desc{font-size:12px;line-height:18px;color:var(--sub)}' +
      '.cta{display:flex;align-items:center;justify-content:center;gap:6px;height:38px;padding:0 14px;border-radius:10px;background:var(--btn);color:var(--btnfg);font-size:13px;font-weight:700;white-space:nowrap}' +
      '.body{height:124px;padding:14px;display:flex;flex-direction:column}.card .media{height:calc(100% - 124px)}.body .cta{margin-top:auto}' +
      '.shade{position:absolute;left:0;right:0;bottom:0;padding:44px 14px 14px;display:flex;align-items:flex-end;gap:12px;color:#fff;background:linear-gradient(transparent,rgba(0,0,0,.82))}' +
      '.text{flex:1;min-width:0}.shade .desc{color:rgba(255,255,255,.8)}.shade .cta{background:#fff;color:#111827}' +
      '.box.bar{display:flex;align-items:center;gap:10px;padding:10px}.bar .media{width:60px;height:60px;flex:none;border-radius:10px}' +
      '.bar .tag{padding:2px 5px;font-size:9px;background:var(--sub);color:var(--bg)}.bar .cta{height:34px;padding:0 11px;font-size:12px}' +
      '.bar .bar-ctl{position:static;flex-direction:column;gap:4px}.bar .ic{background:transparent;color:var(--sub)}.bar .ic:hover{color:#fff;background:#475569}.bar .ic.report:hover{background:#e11d48}' +
      '.back{position:fixed;inset:0;pointer-events:auto;background:rgba(15,23,42,.55);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:16px}' +
      '.dlg{background:#fff;color:#111827;border-radius:20px;padding:22px;width:100%;max-width:380px;display:flex;flex-direction:column;gap:12px;box-shadow:0 30px 60px rgba(0,0,0,.3)}' +
      '.badge{display:flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:14px;background:#ffe4e6;color:#e11d48}.badge svg{width:22px;height:22px}' +
      '.dlg h2{font-size:18px}.dlg p{font-size:13px;color:#6b7280;line-height:1.55}' +
      'textarea{width:100%;height:100px;resize:none;border:1px solid #e5e7eb;border-radius:12px;padding:12px;font-size:14px;color:#111827;background:#f9fafb}textarea:focus{outline:2px solid #111827;border-color:transparent}' +
      '.row{display:flex;gap:8px}.row button{flex:1;cursor:pointer;border:0;font-size:14px;font-weight:700;height:44px;border-radius:12px}' +
      '.row .no{background:#f3f4f6;color:#374151}.row .yes{background:#e11d48;color:#fff}.row .yes:disabled{opacity:.35;cursor:default}';

    var ICONS = {
      flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
      close: 'M6 6l12 12M18 6L6 18',
      arrow: 'M7 17L17 7M9 7h8v8'
    };
    function icon(name) {
      var NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
      var attrs = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
      for (var k in attrs) s.setAttribute(k, attrs[k]);
      p.setAttribute('d', ICONS[name]); s.appendChild(p);
      return s;
    }
    function el(tag, cls, text) {
      var n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text) n.textContent = text; // 사용자 입력은 textContent만 사용 (XSS 방지)
      return n;
    }
    function anchor(ad, cls) {
      var a = el('a', cls), link = safeUrl(ad.link);
      if (link) { a.href = link; a.target = '_blank'; a.rel = 'noopener noreferrer sponsored'; }
      return a;
    }
    function iconButton(cls, name, label, fn) {
      var b = el('button', 'ic ' + cls);
      b.type = 'button'; b.title = label; b.setAttribute('aria-label', label);
      b.appendChild(icon(name)); b.onclick = fn || null;
      return b;
    }
    function texts(ad) {
      var d = el('div', 'text');
      d.appendChild(el('span', 'title', ad.title || '광고 제목'));
      if (ad.desc) d.appendChild(el('span', 'desc', ad.desc));
      return d;
    }
    function cta(ad) {
      var a = anchor(ad, 'cta');
      a.appendChild(el('span', '', ad.cta || '보러가기')); a.appendChild(icon('arrow'));
      return a;
    }
    function makeBox(ad, onReport, onClose) {
      var t = typeOf(ad), box = el('div', 'box ' + t + (ad.theme === 'dark' ? ' dark' : ''));
      var media = anchor(ad, 'media'), img = el('img'), ctl = el('div', 'bar-ctl');
      img.alt = ad.title || '광고'; img.referrerPolicy = 'no-referrer';
      img.onerror = function () { box.remove(); };
      img.src = safeUrl(ad.image);
      media.appendChild(img); box.appendChild(media);
      ctl.appendChild(iconButton('report', 'flag', '광고 신고', onReport));
      ctl.appendChild(iconButton('close', 'close', '광고 닫기', onClose));
      if (t === 'card') {
        var body = el('div', 'body'); body.appendChild(texts(ad)); body.appendChild(cta(ad)); box.appendChild(body);
      } else if (t === 'overlay') {
        var shade = el('div', 'shade'); shade.appendChild(texts(ad)); shade.appendChild(cta(ad)); box.appendChild(shade);
      } else if (t === 'bar') {
        var tx = texts(ad); tx.insertBefore(el('span', 'tag', 'AD'), tx.firstChild); box.appendChild(tx); box.appendChild(cta(ad));
      }
      if (t !== 'bar') box.appendChild(el('span', 'tag', 'AD'));
      box.appendChild(ctl);
      return box;
    }

    // ---- 신고 전송 (서버 시간은 Firestore가 기록, 같은 ID로 재전송해도 중복 생성 안 됨) ----
    function post(report) {
      return fetch(BASE + ':commit?key=' + CFG.apiKey, {
        method: 'POST', credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ writes: [{
          update: { name: DOCS + '/reports/' + report.id, fields: toFields(report.data) },
          updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: { exists: false }
        }] })
      }).then(function (r) { if (!r.ok) { var e = new Error(r.status); e.status = r.status; throw e; } });
    }
    function send(report) {
      return post(report).catch(function (e) {
        // 네트워크 오류/서버 오류만 나중에 재시도. 규칙 거부(4xx)는 버림
        if (!e.status || e.status >= 500 || e.status === 429) save(QUEUE, load(QUEUE).concat([report]).slice(-20));
      });
    }
    function flush() {
      var list = load(QUEUE).filter(function (x) { return x && x.id && x.data; });
      if (!list.length) return;
      save(QUEUE, []);
      list.forEach(send);
    }

    function openReport(root, ad, box) {
      var back = el('div', 'back'), dlg = el('div', 'dlg'), badge = el('div', 'badge'), ta = el('textarea'), row = el('div', 'row');
      var no = el('button', 'no', '취소'), yes = el('button', 'yes', '신고하기');
      dlg.setAttribute('role', 'dialog'); ta.maxLength = 500; ta.placeholder = '신고 사유를 입력하세요 (2자 이상)';
      no.type = yes.type = 'button'; yes.disabled = true;
      ta.oninput = function () { yes.disabled = ta.value.trim().length < 2; };
      ['keydown', 'keyup', 'keypress'].forEach(function (t) { back.addEventListener(t, function (e) { e.stopPropagation(); }); });
      no.onclick = function () { back.remove(); };
      yes.onclick = function () {
        save(HIDE, load(HIDE).concat(ad.$id).slice(-500)); // 신고한 사람에게만 즉시 블라인드
        box.remove();
        send({ id: newId(), data: {
          adId: ad.$id, adTitle: String(ad.title || '').slice(0, 100), reason: ta.value.trim().slice(0, 500),
          page: (location.origin + location.pathname).slice(0, 500), status: 'pending'
        } });
        dlg.textContent = '';
        dlg.appendChild(el('h2', '', '신고가 접수됐어요'));
        dlg.appendChild(el('p', '', '이 광고는 이제 이 브라우저에서 보이지 않습니다.'));
        var ok = el('button', 'no', '확인'), r = el('div', 'row');
        ok.type = 'button'; ok.onclick = function () { back.remove(); };
        r.appendChild(ok); dlg.appendChild(r);
      };
      badge.appendChild(icon('flag')); dlg.appendChild(badge);
      dlg.appendChild(el('h2', '', '광고 신고'));
      dlg.appendChild(el('p', '', '신고하면 이 광고는 바로 가려지고 관리자가 검토합니다.'));
      row.appendChild(no); row.appendChild(yes); dlg.appendChild(ta); dlg.appendChild(row);
      back.appendChild(dlg); root.appendChild(back); ta.focus();
    }

    function mount(ads) {
      if (!ads.length || !document.documentElement.attachShadow) return;
      var host = document.createElement('adsys-layer');
      host.style.cssText = 'all:initial!important;position:fixed!important;left:0!important;top:0!important;width:0!important;height:0!important;z-index:2147483647!important';
      var root = host.attachShadow({ mode: 'open' }); // Shadow DOM: 사이트 CSS와 서로 간섭 없음
      var style = el('style', '', CSS); root.appendChild(style);
      var items = ads.map(function (ad) {
        var box = makeBox(ad, function () { openReport(root, ad, box); }, function () { box.remove(); });
        root.appendChild(box);
        return { ad: ad, box: box };
      });
      function fit() {
        var d = document.documentElement;
        items.forEach(function (i) { place(i.box, i.ad, d.clientWidth || innerWidth, innerHeight); });
      }
      document.documentElement.appendChild(host); fit();
      addEventListener('resize', fit);
    }

    // example.com = www.example.com, https:// 나 경로가 섞여 입력돼도 도메인만 비교
    function hostKey(h) {
      return String(h || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[\/:?#].*$/, '').replace(/^www\./, '');
    }
    // /blog 는 /blog, /blog/... 만 (/blogger 는 제외)
    function matches(ad) {
      var p = String(ad.path || '').trim().replace(/\/+$/, ''), path = location.pathname;
      return (!ad.site || hostKey(ad.site) === hostKey(location.hostname)) &&
        (!p || path === p || path.indexOf(p + '/') === 0);
    }
    function start() {
      if (window.__adsysStarted) return;
      window.__adsysStarted = true;
      flush();
      fetch(BASE + ':runQuery?key=' + CFG.apiKey, {
        method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'ads' }], where: eq('active', true), limit: 100 } })
      })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (d) {
          var hidden = load(HIDE);
          var rows = d.filter(function (x) { return x.document; }).map(function (x) { return fromDoc(x.document); });
          mount(rows.filter(function (a) { return hidden.indexOf(a.$id) < 0 && matches(a) && safeUrl(a.image); }));
        })
        .catch(function () {}); // 광고 실패는 조용히 무시: 사이트에 영향 없음
    }

    window.AdSys = {
      cfg: CFG, css: CSS, makeBox: makeBox, place: place, layout: layout, safeUrl: safeUrl,
      fs: { base: BASE, docs: DOCS, toFields: toFields, fromDoc: fromDoc, eq: eq }
    };
    var me = document.currentScript;
    if (!(me && me.hasAttribute('data-manual'))) {
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
      else start();
    }
  } catch (e) { /* 어떤 경우에도 원래 사이트로 오류를 던지지 않음 */ }
})();
