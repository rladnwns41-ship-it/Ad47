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

    var TYPES = ['banner', 'card', 'overlay', 'bar', 'strip'];
    function typeOf(ad) { return TYPES.indexOf(ad.type) < 0 ? 'banner' : ad.type; }
    var BODY = 112, BAR = 72; // card 글자 영역 높이, bar 전체 높이

    // 위치(x,y: 0~100)와 형식/비율로 화면 밖에 나가지 않는 크기/좌표 계산
    function layout(ad, vw, vh) {
      var t = typeOf(ad), r = ratioOf(ad.ratio), m = 12, extra = t === 'card' ? BODY : 0;
      if (t === 'strip') { // 화면 위/아래에 꽉 차는 띠 배너. 이미지는 가운데 정렬
        var sh = Math.min(Math.min(clamp(ad.w, 80, 1200), vw) / r, vh * 0.25);
        return { w: vw, h: sh, iw: sh * r, left: 0, top: clamp(ad.y, 0, 100) < 50 ? 0 : vh - sh, edge: clamp(ad.y, 0, 100) < 50 ? 'top' : 'bottom' };
      }
      var w = clamp(ad.w, 80, 1200);
      if (t === 'card' || t === 'overlay') w = Math.max(w, 220);
      if (t === 'bar') w = Math.max(w, 300);
      w = Math.min(w, vw - m * 2);
      if (t !== 'bar') w = Math.max(1, Math.min(w, Math.max(80, (vh - m * 2 - extra) * r)));
      var h = t === 'bar' ? BAR : w / r + extra;
      return { w: w, h: h, left: m + (vw - m * 2 - w) * clamp(ad.x, 0, 100) / 100, top: m + Math.max(0, vh - m * 2 - h) * clamp(ad.y, 0, 100) / 100 };
    }
    function place(box, ad, vw, vh) {
      var p = layout(ad, vw, vh), media = box.querySelector('.media');
      box.style.width = p.w + 'px'; box.style.height = p.h + 'px';
      box.style.left = p.left + 'px'; box.style.top = p.top + 'px';
      if (p.iw && media) { media.style.width = Math.min(p.iw, p.w) + 'px'; box.style.setProperty('--iw', Math.min(p.iw, p.w) + 'px'); }
      if (p.edge) box.classList.toggle('top', p.edge === 'top');
    }

    var CSS = '*{box-sizing:border-box;margin:0;padding:0;font-family:Pretendard,system-ui,-apple-system,"Apple SD Gothic Neo","Noto Sans KR",sans-serif;-webkit-font-smoothing:antialiased}' +
      '.box{--bg:#fff;--fg:#0f172a;--sub:#64748b;--line:rgba(15,23,42,.09);--btn:#0f172a;--btnfg:#fff;position:absolute;pointer-events:auto;border-radius:14px;overflow:hidden;background:var(--bg);color:var(--fg);box-shadow:0 0 0 1px var(--line),0 1px 2px rgba(15,23,42,.06),0 12px 28px -10px rgba(15,23,42,.28);animation:in .32s cubic-bezier(.2,.8,.2,1)}' +
      '.box.dark{--bg:#15171c;--fg:#f1f5f9;--sub:#94a3b8;--line:rgba(255,255,255,.1);--btn:#f8fafc;--btnfg:#0f172a}' +
      '@keyframes in{from{opacity:0;transform:translateY(8px) scale(.98)}}@keyframes up{from{transform:translateY(100%)}}@keyframes down{from{transform:translateY(-100%)}}' +
      '@media(prefers-reduced-motion:reduce){.box{animation:none!important}}' +
      'a{text-decoration:none;color:inherit}img{display:block;width:100%;height:100%;object-fit:cover}.media{display:block;overflow:hidden;background:var(--line)}' +
      '.banner .media,.overlay .media{width:100%;height:100%}' +
      // 광고 표시 라벨
      '.tag{font-size:10px;font-weight:600;letter-spacing:.02em;line-height:16px;padding:0 5px;border-radius:4px;color:#fff;background:rgba(0,0,0,.42);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}' +
      '.box>.tag{position:absolute;left:8px;top:8px;pointer-events:none}' +
      // 닫기는 항상 보이고, 신고는 마우스를 올렸을 때만 (터치 기기는 항상)
      '.ctl{position:absolute;right:6px;top:6px;display:flex;gap:4px}' +
      '.ic{display:flex;align-items:center;justify-content:center;width:24px;height:24px;flex:none;border:0;border-radius:50%;cursor:pointer;color:#fff;background:rgba(0,0,0,.42);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);transition:background .15s,opacity .15s}' +
      '.ic:hover{background:rgba(0,0,0,.72)}.ic.report:hover{background:#e11d48}svg{width:12px;height:12px;flex:none}' +
      '.ic.report{opacity:0;pointer-events:none}.box:hover .ic.report,.box:focus-within .ic.report{opacity:1;pointer-events:auto}@media(hover:none){.ic.report{opacity:1;pointer-events:auto}}' +
      'button:focus-visible,a:focus-visible{outline:2px solid #3b82f6;outline-offset:2px}' +
      '.text{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}' +
      '.title,.desc{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.title{font-size:14px;font-weight:700;line-height:20px;letter-spacing:-.01em}.desc{font-size:12.5px;line-height:18px;color:var(--sub)}' +
      '.cta{display:inline-flex;align-items:center;justify-content:center;gap:4px;height:34px;padding:0 12px;border-radius:9px;background:var(--btn);color:var(--btnfg);font-size:13px;font-weight:600;white-space:nowrap;flex:none;transition:opacity .15s}.cta:hover{opacity:.88}' +
      // 카드
      '.card .media{height:calc(100% - 112px)}.body{height:112px;padding:12px 14px 14px;display:flex;flex-direction:column;gap:10px}.body .cta{width:100%;margin-top:auto}' +
      // 오버레이
      '.shade{position:absolute;left:0;right:0;bottom:0;padding:40px 14px 14px;display:flex;align-items:flex-end;gap:12px;color:#fff;background:linear-gradient(transparent,rgba(0,0,0,.75))}' +
      '.shade .desc{color:rgba(255,255,255,.78)}.shade .cta{background:#fff;color:#0f172a}' +
      // 가로 바
      '.box.bar{display:flex;align-items:center;gap:12px;padding:8px 8px 8px 8px}.bar .media{width:56px;height:56px;flex:none;border-radius:10px}' +
      '.bar .title .tag{display:inline-block;vertical-align:2px;margin-right:6px;padding:0 4px;line-height:15px;font-size:9.5px;color:var(--sub);background:var(--line);backdrop-filter:none}' +
      '.bar .cta{height:32px;padding:0 10px;font-size:12px}.bar .ctl{position:static;flex-direction:column-reverse;align-self:stretch;justify-content:space-between}.bar .ic{width:22px;height:22px;background:transparent;color:var(--sub);backdrop-filter:none}.bar .ic:hover{color:var(--fg);background:var(--line)}.bar .ic.report:hover{color:#fff;background:#e11d48}' +
      // 띠 배너 (화면 위/아래 고정)
      '.box.strip{border-radius:0;display:flex;justify-content:center;box-shadow:0 -1px 0 var(--line),0 -8px 24px -12px rgba(15,23,42,.25);animation:up .35s cubic-bezier(.2,.8,.2,1)}' +
      '.box.strip.top{box-shadow:0 1px 0 var(--line),0 8px 24px -12px rgba(15,23,42,.25);animation-name:down}' +
      '.strip .media{height:100%;flex:none;max-width:100%;background:none}.strip>.tag{left:max(8px,calc(50% - var(--iw,0px) / 2 + 8px))}.strip .ctl{top:50%;transform:translateY(-50%)}' +
      // 신고 창
      '.back{position:fixed;inset:0;pointer-events:auto;background:rgba(15,23,42,.45);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:16px;animation:fade .2s}@keyframes fade{from{opacity:0}}' +
      '.dlg{background:#fff;color:#0f172a;border-radius:18px;padding:22px;width:100%;max-width:360px;display:flex;flex-direction:column;gap:12px;box-shadow:0 24px 60px -12px rgba(0,0,0,.35);animation:in .25s cubic-bezier(.2,.8,.2,1)}' +
      '.badge{display:flex;align-items:center;justify-content:center;width:40px;height:40px;border-radius:12px;background:#fff1f2;color:#e11d48}.badge svg{width:20px;height:20px}' +
      '.dlg h2{font-size:17px;font-weight:700}.dlg p{font-size:13px;color:#64748b;line-height:1.55}' +
      'textarea{width:100%;height:96px;resize:none;border:1px solid #e2e8f0;border-radius:12px;padding:12px;font-size:14px;color:#0f172a;background:#f8fafc}textarea:focus{outline:2px solid #0f172a;outline-offset:-1px;border-color:transparent;background:#fff}' +
      '.row{display:flex;gap:8px}.row button{flex:1;cursor:pointer;border:0;font-size:14px;font-weight:600;height:42px;border-radius:11px}' +
      '.row .no{background:#f1f5f9;color:#334155}.row .yes{background:#e11d48;color:#fff}.row .yes:disabled{opacity:.35;cursor:default}' +
      // 같은 자리 광고 교체: 부드럽게 겹쳐 바뀜
      '@keyframes fadein{from{opacity:0}}@keyframes fadeout{to{opacity:0}}' +
      '.box.swap{animation:fadein .6s ease!important}.box.leave{animation:fadeout .6s ease forwards!important;pointer-events:none}' +
      '@media(prefers-reduced-motion:reduce){.box.swap,.box.leave{animation:none!important}}';

    var ICONS = {
      flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
      close: 'M6 6l12 12M18 6L6 18',
      arrow: 'M7 17L17 7M9 7h8v8'
    };
    function icon(name) {
      var NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
      var attrs = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.4', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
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
    function texts(ad, withTag) {
      var d = el('div', 'text'), title = el('span', 'title', ad.title || '광고 제목');
      if (withTag) title.insertBefore(el('span', 'tag', '광고'), title.firstChild);
      d.appendChild(title);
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
      var media = anchor(ad, 'media'), img = el('img'), ctl = el('div', 'ctl');
      box.setAttribute('role', 'complementary'); box.setAttribute('aria-label', '광고');
      img.alt = ad.title || '광고'; img.referrerPolicy = 'no-referrer'; img.decoding = 'async';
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
        box.appendChild(texts(ad, true)); box.appendChild(cta(ad));
      }
      if (t !== 'bar') box.appendChild(el('span', 'tag', '광고'));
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

    function openReport(root, ad, box, done) {
      var back = el('div', 'back'), dlg = el('div', 'dlg'), badge = el('div', 'badge'), ta = el('textarea'), row = el('div', 'row');
      var no = el('button', 'no', '취소'), yes = el('button', 'yes', '신고하기');
      dlg.setAttribute('role', 'dialog'); ta.maxLength = 500; ta.placeholder = '신고 사유를 입력하세요 (2자 이상)';
      no.type = yes.type = 'button'; yes.disabled = true;
      ta.oninput = function () { yes.disabled = ta.value.trim().length < 2; };
      ['keydown', 'keyup', 'keypress'].forEach(function (t) { back.addEventListener(t, function (e) { e.stopPropagation(); }); });
      no.onclick = function () { back.remove(); };
      yes.onclick = function () {
        save(HIDE, load(HIDE).concat(ad.$id).slice(-500)); // 신고한 사람에게만 즉시 블라인드
        box.remove(); if (done) done();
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

    var ROTATE_MS = 8000; // 같은 형식 광고가 다음 광고로 넘어가는 간격(ms)
    function shuffle(a) {
      a = a.slice();
      for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; }
      return a;
    }
    // 같은 형식 + 같은 위치(x, y)인 광고끼리 한 묶음. 방문할 때마다 광고 1개를 무작위로 뽑아
    // 그 광고의 묶음만 화면에 올리고, 묶음 안에서는 번갈아 보여줌 (화면에는 항상 광고 하나)
    function groupKey(a) { return typeOf(a) + '|' + Math.round(clamp(a.x, 0, 100)) + '|' + Math.round(clamp(a.y, 0, 100)); }
    function pickSlots(ads) {
      if (!ads.length) return [];
      var key = groupKey(ads[Math.floor(Math.random() * ads.length)]);
      return [{ list: shuffle(ads.filter(function (a) { return groupKey(a) === key; })), i: 0, ad: null, box: null, closed: false, hold: false, timer: 0 }];
    }

    function mount(ads) {
      if (!ads.length || !document.documentElement.attachShadow) return;
      var host = document.createElement('adsys-layer');
      host.style.cssText = 'all:initial!important;position:fixed!important;left:0!important;top:0!important;width:0!important;height:0!important;z-index:2147483647!important';
      var root = host.attachShadow({ mode: 'open' }); // Shadow DOM: 사이트 CSS와 서로 간섭 없음
      var style = el('style', '', CSS); root.appendChild(style);
      var slots = pickSlots(ads);
      function vw() { return document.documentElement.clientWidth || innerWidth; }
      function stop(s) { s.closed = true; clearInterval(s.timer); }
      function show(s) { // 이 슬롯의 현재 광고를 화면에 올리고 이전 광고는 치움
        var ad = s.list[s.i], old = s.box;
        var box = makeBox(ad, function () { openReport(root, ad, box, function () { drop(s, ad); }); }, function () { stop(s); box.remove(); });
        box.querySelector('img').onerror = function () { if (s.box === box) { box.remove(); drop(s, ad); } }; // 이미지가 안 뜨면 다음 광고로
        box.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') s.hold = true; });
        box.addEventListener('pointerleave', function () { s.hold = false; });
        s.hold = false;
        var swap = !!(old && old.isConnected);
        if (swap) box.classList.add('swap'); // 새 광고는 서서히 나타나고
        s.ad = ad; s.box = box; root.appendChild(box); place(box, ad, vw(), innerHeight);
        if (swap) { old.classList.add('leave'); setTimeout(function () { old.remove(); }, 650); } // 이전 광고는 서서히 사라짐
        else if (old) old.remove();
      }
      function drop(s, ad) { // 신고/오류로 빠진 광고를 목록에서 지우고 같은 형식의 다음 광고를 보여줌
        s.list = s.list.filter(function (a) { return a !== ad; });
        if (s.closed) return;
        if (!s.list.length) { stop(s); return; }
        s.i = s.i % s.list.length; show(s);
      }
      slots.forEach(function (s) {
        show(s);
        if (s.list.length > 1) s.timer = setInterval(function () {
          if (s.closed || s.hold || document.hidden || root.querySelector('.back')) return; // 마우스를 올렸거나 신고 창이 열려 있으면 멈춤
          s.i = (s.i + 1) % s.list.length; show(s);
        }, ROTATE_MS);
      });
      function fit() { slots.forEach(function (s) { if (s.box) place(s.box, s.ad, vw(), innerHeight); }); }
      // 최상위 레이어(top layer) 선언: z-index 와 상관없이 사이트의 모든 요소 위에 표시
      try { host.setAttribute('popover', 'manual'); } catch (e) {}
      function raise() {
        try { if (host.showPopover && host.isConnected && !host.matches(':popover-open')) host.showPopover(); } catch (e) {}
      }
      // 사이트 프레임워크가 화면을 다시 그리면서 레이어를 지워도 다시 붙임
      function attach() {
        if (!root.querySelector('.box')) return; // 방문자가 광고를 모두 닫았으면 다시 붙이지 않음
        if (!host.isConnected) { (document.body || document.documentElement).appendChild(host); fit(); }
        raise();
      }
      (document.body || document.documentElement).appendChild(host); fit(); raise();
      addEventListener('resize', fit);
      var mo = null, seen = [];
      function watch() { // body/html 이 통째로 바뀌어도 새 요소를 감시
        try {
          if (!mo) mo = new MutationObserver(attach);
          [document.documentElement, document.body].forEach(function (n) {
            if (n && seen.indexOf(n) < 0) { seen.push(n); mo.observe(n, { childList: true }); }
          });
        } catch (e) {}
      }
      watch();
      setInterval(function () { watch(); attach(); }, 1000);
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
