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
    var HIDE = 'adsys_hidden', QUEUE = 'adsys_queue2', CLOSED = 'adsys_closed', memory = {};

    function load(k, obj) {
      try { var v = JSON.parse(localStorage.getItem(k)); if (obj ? v && typeof v === 'object' && !Array.isArray(v) : Array.isArray(v)) return v; } catch (e) {}
      return memory[k] || (obj ? {} : []);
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
    function clamp(n, a, b) { n = Number(n); return isFinite(n) ? Math.min(b, Math.max(a, n)) : a; }
    function isHex(c) { return /^#[0-9a-fA-F]{6}$/.test(c || ''); }

    // ---- 형식 ----
    var TYPES = ['banner', 'card', 'overlay', 'bar', 'strip', 'popup', 'full', 'text', 'video', 'canvas'];
    function typeOf(ad) { return TYPES.indexOf(ad.type) < 0 ? 'banner' : ad.type; }
    function needsMedia(t) { return t !== 'text' && t !== 'canvas'; }
    var BODY = 112, BAR = 72; // card/popup 글자 영역 높이, bar/text 전체 높이

    // ---- 비율: 'auto' 면 이미지/영상 원본 비율 사용 ----
    var NR = {}; // 주소별 원본 비율 캐시
    function ratioOf(ad) {
      if (typeOf(ad) === 'canvas') { var dz = parseDesign(ad); return dz ? dz.w / dz.h : 16 / 9; }
      var s = String(ad.ratio || '').trim();
      if (!s || s === 'auto') return NR[ad.image] || 16 / 9;
      var m = /^(\d+(?:\.\d+)?)\s*[:\/x×]\s*(\d+(?:\.\d+)?)$/.exec(s);
      var r = m ? m[1] / m[2] : 0;
      return r >= 0.1 && r <= 12 ? r : 16 / 9;
    }

    // 위치(x,y: 0~100)와 형식/비율로 화면 밖에 나가지 않는 크기/좌표 계산
    function layout(ad, vw, vh) {
      var t = typeOf(ad), r = ratioOf(ad), m = 12;
      if (t === 'full') return { w: vw, h: vh, left: 0, top: 0 };
      if (t === 'strip') { // 화면 위/아래에 꽉 차는 띠 배너. 이미지는 가운데 정렬
        var sh = Math.min(Math.min(clamp(ad.w, 80, 1200), vw) / r, vh * 0.25), top = clamp(ad.y, 0, 100) < 50;
        return { w: vw, h: sh, iw: sh * r, left: 0, top: top ? 0 : vh - sh, edge: top ? 'top' : 'bottom' };
      }
      var extra = t === 'card' || t === 'popup' ? BODY : 0, line = t === 'bar' || t === 'text';
      var w = clamp(ad.w, 80, 1200);
      if (t === 'card' || t === 'overlay' || t === 'popup') w = Math.max(w, 220);
      if (line) w = Math.max(w, t === 'text' ? 240 : 300);
      if (t === 'popup') m = 16;
      w = Math.min(w, vw - m * 2);
      if (!line) w = Math.max(1, Math.min(w, Math.max(80, (vh - m * 2 - extra) * r)));
      var h = line ? BAR : w / r + extra;
      if (t === 'popup') return { w: w, h: h, left: (vw - w) / 2, top: Math.max(m, (vh - h) / 2) };
      return { w: w, h: h, left: m + (vw - m * 2 - w) * clamp(ad.x, 0, 100) / 100, top: m + Math.max(0, vh - m * 2 - h) * clamp(ad.y, 0, 100) / 100 };
    }
    function place(box, ad, vw, vh) {
      var p = layout(ad, vw, vh), media = box.querySelector('.media');
      box._fit = [ad, vw, vh];
      box.style.width = p.w + 'px'; box.style.height = p.h + 'px';
      box.style.left = p.left + 'px'; box.style.top = p.top + 'px';
      if (p.iw && media) { media.style.width = Math.min(p.iw, p.w) + 'px'; box.style.setProperty('--iw', Math.min(p.iw, p.w) + 'px'); }
      if (p.edge) box.classList.toggle('top', p.edge === 'top');
      if (box._art) box._art.style.transform = 'scale(' + p.w / box._dw + ')'; // 캔버스: 디자인 크기 → 표시 크기
    }

    // ---- 캔버스 광고: design = JSON { w, h, bg, els: [{ t, x, y, w, h, ... }] } ----
    // t: text | image | rect | ellipse | button. 위치/크기는 디자인 기준 px, 표시할 때 비율대로 확대/축소
    var DTYPES = ['text', 'image', 'rect', 'ellipse', 'button'];
    function parseDesign(ad) {
      var raw = String(ad.design || '');
      if (ad._dsrc === raw) return ad._d;
      var d = null;
      try { d = JSON.parse(raw); } catch (e) {}
      if (!d || typeof d !== 'object' || !Array.isArray(d.els)) d = null;
      else {
        d.w = Math.round(clamp(d.w, 50, 2000)); d.h = Math.round(clamp(d.h, 20, 2000));
        d.els = d.els.filter(function (e) { return e && DTYPES.indexOf(e.t) >= 0; }).slice(0, 80);
      }
      try {
        Object.defineProperty(ad, '_d', { value: d, configurable: true, writable: true });
        Object.defineProperty(ad, '_dsrc', { value: raw, configurable: true, writable: true });
      } catch (e) {}
      return d;
    }
    var DFONT = {
      sans: 'Pretendard,system-ui,-apple-system,"Apple SD Gothic Neo","Noto Sans KR",sans-serif',
      serif: '"Noto Serif KR","Nanum Myeongjo","Apple SD Gothic Neo",Georgia,serif',
      mono: 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace'
    };
    function col(v, def) { return isHex(v) ? v : def; }
    function num(v, a, b, def) { v = Number(v); return v === v && isFinite(v) ? Math.min(b, Math.max(a, v)) : def; }
    // 요소 하나를 그림. 모든 스타일은 인라인이라 관리자 편집기에서도 똑같이 보임 (사용자 입력 글자는 textContent)
    function designEl(e, opt) {
      var n = el('div'), s = n.style, t = e.t;
      s.position = 'absolute'; s.boxSizing = 'border-box';
      s.left = num(e.x, -4000, 4000, 0) + 'px'; s.top = num(e.y, -4000, 4000, 0) + 'px';
      s.width = num(e.w, 1, 4000, 100) + 'px'; s.height = num(e.h, 1, 4000, 40) + 'px';
      if (num(e.r, -360, 360, 0)) s.transform = 'rotate(' + num(e.r, -360, 360, 0) + 'deg)';
      if (e.o != null && e.o !== '') s.opacity = num(e.o, 0, 1, 1);
      var rad = num(e.rad, 0, 2000, t === 'button' ? 8 : 0) + 'px';
      if (t === 'rect' || t === 'ellipse') {
        s.background = col(e.fill, '#d4d4d8');
        s.borderRadius = t === 'ellipse' ? '50%' : rad;
        if (num(e.bw, 0, 60, 0)) s.border = num(e.bw, 0, 60, 0) + 'px solid ' + col(e.bc, '#1a1a1a');
      } else if (t === 'image') {
        s.overflow = 'hidden'; s.borderRadius = rad;
        var src = safeUrl(e.src);
        if (src) {
          var img = el('img');
          img.alt = ''; img.referrerPolicy = 'no-referrer'; img.decoding = 'async'; img.draggable = false;
          img.style.cssText = 'display:block;width:100%;height:100%;object-fit:' + (e.fit === 'contain' ? 'contain' : 'cover');
          img.onerror = function () { if (opt.editor) { img.remove(); s.background = 'repeating-linear-gradient(135deg,#e4e4e7 0 8px,#d4d4d8 8px 16px)'; } else n.remove(); };
          img.src = src; n.appendChild(img);
        } else if (opt.editor) s.background = 'repeating-linear-gradient(135deg,#e4e4e7 0 8px,#d4d4d8 8px 16px)';
      } else { // text, button
        var al = ['left', 'center', 'right'].indexOf(e.al) < 0 ? (t === 'button' ? 'center' : 'left') : e.al;
        s.display = 'flex'; s.alignItems = 'center'; s.textAlign = al;
        s.justifyContent = al === 'left' ? 'flex-start' : al === 'right' ? 'flex-end' : 'center';
        s.color = col(e.c, t === 'button' ? '#ffffff' : '#1a1a1a');
        s.fontSize = num(e.fs, 6, 400, t === 'button' ? 18 : 28) + 'px';
        s.fontWeight = String([400, 500, 600, 700, 800, 900].indexOf(Number(e.fw)) < 0 ? (t === 'button' ? 700 : 400) : e.fw);
        s.lineHeight = String(num(e.lh, 0.8, 3, 1.25));
        if (num(e.ls, -20, 80, 0)) s.letterSpacing = num(e.ls, -20, 80, 0) + 'px';
        if (e.it) s.fontStyle = 'italic';
        if (DFONT[e.ff]) s.fontFamily = DFONT[e.ff]; // 'site' 는 지정하지 않아 사이트 글꼴을 따라감
        s.whiteSpace = 'pre-wrap'; s.wordBreak = 'keep-all'; s.overflowWrap = 'anywhere'; s.overflow = 'hidden';
        if (t === 'button') { s.background = col(e.fill, '#1a1a1a'); s.borderRadius = rad; s.padding = '0 .6em'; }
        var tx = el('span', '', String(e.text == null ? '' : e.text).slice(0, 500));
        tx.style.cssText = 'display:block;max-width:100%;outline:0';
        n.appendChild(tx);
      }
      return n;
    }
    function renderDesign(d, opt) {
      opt = opt || {};
      var art = el('div', 'art'), s = art.style;
      s.cssText = 'position:absolute;left:0;top:0;overflow:hidden;transform-origin:0 0;width:' + d.w + 'px;height:' + d.h + 'px;background:' + col(d.bg, '#ffffff');
      d.els.forEach(function (e) { var n = designEl(e, opt); if (e.id) n.setAttribute('data-id', String(e.id)); art.appendChild(n); });
      return art;
    }

    var FONT = 'Pretendard,system-ui,-apple-system,"Apple SD Gothic Neo","Noto Sans KR",sans-serif';
    var CSS = '*{box-sizing:border-box;margin:0;padding:0;font-family:var(--font,' + FONT + ');-webkit-font-smoothing:antialiased}' +
      '.box{--bg:#fff;--fg:#1a1a1a;--sub:#6b6b6b;--line:#e4e4e4;--btn:#1a1a1a;--btnfg:#fff;position:absolute;pointer-events:auto;overflow:hidden;border-radius:var(--r,8px);background:var(--bg);color:var(--fg);border:1px solid var(--line)}' +
      '.box.dark{--bg:#1c1c1e;--fg:#f2f2f2;--sub:#a1a1a6;--line:#333;--btn:#f2f2f2;--btnfg:#1a1a1a}' +
      '.box.nob{border:0}.sh-soft{box-shadow:0 1px 2px rgba(0,0,0,.06),0 4px 14px rgba(0,0,0,.08)}.sh-strong{box-shadow:0 12px 36px rgba(0,0,0,.22)}.sh-none{box-shadow:none}' +
      '@keyframes fade{from{opacity:0}}@keyframes slide{from{opacity:0;transform:translateY(10px)}}@keyframes up{from{transform:translateY(100%)}}@keyframes down{from{transform:translateY(-100%)}}' +
      '.an-fade{animation:fade .3s ease}.an-slide{animation:slide .35s ease}.strip.an-slide{animation:up .35s ease}.strip.top.an-slide{animation-name:down}' +
      '@media(prefers-reduced-motion:reduce){.box{animation:none!important}}' +
      'a{text-decoration:none;color:inherit}img,video{display:block;width:100%;height:100%;object-fit:cover}.media{display:block;overflow:hidden;background:var(--line)}' +
      '.banner .media,.overlay .media,.video .media{width:100%;height:100%}' +
      '.box.canvas{border:0}.canvas .media{position:relative;width:100%;height:100%;background:none}' +
      // 미리보기 전용 자리 표시
      '.ph{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;width:100%;height:100%;color:#8a8a8a;font-size:12px;background:repeating-linear-gradient(135deg,#f3f3f3 0 10px,#ececec 10px 20px)}.ph svg{width:22px;height:22px}' +
      // 광고 표시 라벨
      '.tag{font-size:10px;font-weight:600;line-height:15px;padding:0 4px;border-radius:3px;color:#3a3a3a;background:rgba(255,255,255,.9);white-space:nowrap}' +
      '.dark .tag,.full .tag{color:#eee;background:rgba(0,0,0,.55)}' +
      '.box>.tag{position:absolute;left:6px;top:6px;pointer-events:none}' +
      // 닫기는 항상 보이고, 신고는 마우스를 올렸을 때만 (터치 기기는 항상)
      '.ctl{position:absolute;right:6px;top:6px;display:flex;gap:4px}' +
      '.ic{display:flex;align-items:center;justify-content:center;width:22px;height:22px;flex:none;border:0;border-radius:4px;cursor:pointer;color:#333;background:rgba(255,255,255,.9);font-size:11px;font-weight:600;transition:background .15s,color .15s,opacity .15s}' +
      '.ic:hover{background:#fff}.ic.report:hover{color:#d92d20}.ic:disabled{cursor:default}svg{width:12px;height:12px;flex:none}' +
      '.ic.report{opacity:0;pointer-events:none}.box:hover .ic.report,.box:focus-within .ic.report{opacity:1;pointer-events:auto}@media(hover:none){.ic.report{opacity:1;pointer-events:auto}}' +
      'button:focus-visible,a:focus-visible{outline:2px solid #2563eb;outline-offset:2px}' +
      '.tx{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}' +
      '.title,.desc{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.title{font-size:14px;font-weight:600;line-height:20px}.desc{font-size:12.5px;line-height:18px;color:var(--sub)}' +
      '.cta{display:inline-flex;align-items:center;justify-content:center;height:32px;padding:0 12px;border-radius:calc(var(--r,8px) * .6);background:var(--btn);color:var(--btnfg);font-size:13px;font-weight:600;white-space:nowrap;flex:none}.cta:hover{opacity:.9}' +
      // 카드 / 팝업
      '.card .media,.popup .media{height:calc(100% - 112px)}.body{height:112px;padding:12px 14px 14px;display:flex;flex-direction:column;gap:8px}.body .cta{width:100%;margin-top:auto}' +
      '.box.popup{box-shadow:0 0 0 100vmax rgba(0,0,0,.5),0 12px 36px rgba(0,0,0,.3)}' +
      // 오버레이
      '.shade{position:absolute;left:0;right:0;bottom:0;padding:32px 12px 12px;display:flex;align-items:flex-end;gap:10px;color:#fff;background:linear-gradient(transparent,rgba(0,0,0,.6))}' +
      '.shade .desc{color:rgba(255,255,255,.8)}.shade .cta{background:var(--obtn,#fff);color:var(--obtnfg,#1a1a1a)}' +
      // 가로 바 / 텍스트
      '.box.bar,.box.text{display:flex;align-items:center;gap:12px;padding:8px}.box.text{padding-left:14px}.bar .media{width:54px;height:54px;flex:none;border-radius:calc(var(--r,8px) * .7)}' +
      '.tx .tag{display:inline-block;vertical-align:1px;margin-right:6px;padding:0 4px;line-height:14px;font-size:9.5px;color:var(--sub);background:transparent;border:1px solid var(--line)}' +
      '.bar .ctl,.text .ctl{position:static;flex-direction:column-reverse;align-self:stretch;justify-content:space-between}.bar .ic,.text .ic{width:20px;height:20px;background:transparent;color:var(--sub)}.bar .ic:hover,.text .ic:hover{color:var(--fg);background:var(--line)}' +
      // 띠 배너 (화면 위/아래 고정)
      '.box.strip{border-radius:0;border-width:1px 0 0;display:flex;justify-content:center}.box.strip.top{border-width:0 0 1px}' +
      '.strip .media{height:100%;flex:none;max-width:100%;background:none}.strip>.tag{left:max(6px,calc(50% - var(--iw,0px) / 2 + 6px))}.strip .ctl{top:50%;transform:translateY(-50%)}' +
      // 전면 광고
      '.box.full{border:0;border-radius:0;box-shadow:none;background:rgba(12,12,12,.9);display:flex;flex-direction:column;align-items:center;gap:14px;padding:44px 16px 20px}' +
      '.full .media{flex:1;min-height:0;width:100%;background:none}.full img,.full video{object-fit:contain}.full .ph{background:repeating-linear-gradient(135deg,#2a2a2a 0 10px,#242424 10px 20px)}' +
      '.full>.tag{left:12px;top:12px}.full .ctl{right:12px;top:12px}.full .ic{width:28px;height:28px}' +
      '.fbar{display:flex;align-items:center;gap:14px;max-width:100%;color:#fff}.fbar .title{font-size:15px}.fbar .cta{background:var(--obtn,#fff);color:var(--obtnfg,#1a1a1a);height:38px;padding:0 18px}' +
      // 신고 창
      '.back{position:fixed;inset:0;pointer-events:auto;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px;animation:fade .15s}' +
      '.dlg{background:#fff;color:#1a1a1a;border-radius:10px;padding:20px;width:100%;max-width:340px;display:flex;flex-direction:column;gap:10px;box-shadow:0 16px 48px rgba(0,0,0,.25)}' +
      '.dlg h2{font-size:16px;font-weight:700}.dlg p{font-size:13px;color:#666;line-height:1.5}' +
      'textarea{width:100%;height:90px;resize:none;border:1px solid #ddd;border-radius:6px;padding:10px;font-size:14px;color:#1a1a1a;background:#fff}textarea:focus{outline:0;border-color:#1a1a1a}' +
      '.row{display:flex;gap:8px}.row button{flex:1;cursor:pointer;border:0;font-size:14px;font-weight:600;height:40px;border-radius:6px}' +
      '.row .no{background:#f0f0f0;color:#333}.row .yes{background:#d92d20;color:#fff}.row .yes:disabled{opacity:.35;cursor:default}' +
      // 같은 자리 광고 교체: 부드럽게 겹쳐 바뀜
      '@keyframes fadeout{to{opacity:0}}' +
      '.box.swap{animation:fade .6s ease!important}.box.leave{animation:fadeout .6s ease forwards!important;pointer-events:none}' +
      '@media(prefers-reduced-motion:reduce){.box.swap,.box.leave{animation:none!important}}';

    var ICONS = {
      flag: 'M6.5 21V4h11l-2 4 2 4h-11',
      close: 'M6 6l12 12M18 6L6 18',
      image: 'M4 5h16v14H4zM4 15l4-4 4 4 3-3 5 5M15 9h.01'
    };
    function icon(name) {
      var NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
      var attrs = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': name === 'image' ? '1.6' : '2.4', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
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
    function labelText(ad) { var s = String(ad.label || '').trim(); return s ? s.slice(0, 12) : '광고'; }
    function texts(ad, withTag) {
      var d = el('div', 'tx'), title = el('span', 'title', ad.title || '광고 제목');
      if (withTag) title.insertBefore(el('span', 'tag', labelText(ad)), title.firstChild);
      d.appendChild(title);
      if (ad.desc) d.appendChild(el('span', 'desc', ad.desc));
      return d;
    }
    function cta(ad) { return anchor(ad, 'cta').appendChild(document.createTextNode(ad.cta || '자세히 보기')).parentNode; }
    function contrast(hex) {
      var n = parseInt(hex.slice(1), 16), r = n >> 16, g = n >> 8 & 255, b = n & 255;
      return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#1a1a1a' : '#ffffff';
    }
    var siteFont = '';
    function applyStyle(box, ad) {
      var s = box.style;
      if (ad.radius != null && ad.radius !== '') s.setProperty('--r', clamp(ad.radius, 0, 32) + 'px');
      if (isHex(ad.bg)) s.setProperty('--bg', ad.bg);
      if (isHex(ad.fg)) { s.setProperty('--fg', ad.fg); s.setProperty('--sub', ad.fg + 'b3'); }
      if (isHex(ad.btn)) {
        s.setProperty('--btn', ad.btn); s.setProperty('--btnfg', contrast(ad.btn));
        s.setProperty('--obtn', ad.btn); s.setProperty('--obtnfg', contrast(ad.btn));
      }
      if (ad.font !== 'system') {
        if (!siteFont) try { siteFont = getComputedStyle(document.body).fontFamily || ''; } catch (e) {}
        if (siteFont) s.setProperty('--font', siteFont);
      }
      box.classList.add('sh-' + (['none', 'soft', 'strong'].indexOf(ad.shadow) < 0 ? 'soft' : ad.shadow));
      box.classList.add('an-' + (['none', 'fade', 'slide'].indexOf(ad.anim) < 0 ? 'fade' : ad.anim));
      if (ad.border === false) box.classList.add('nob');
    }
    function placeholder(media, text) {
      media.textContent = '';
      var ph = el('div', 'ph'); ph.appendChild(icon('image')); ph.appendChild(el('span', '', text));
      media.appendChild(ph);
    }
    // opt.preview: 관리자 미리보기 (이미지가 없거나 깨지면 자리 표시, 닫기 대기 없음)
    function makeBox(ad, onReport, onClose, opt) {
      opt = opt || {};
      var t = typeOf(ad), box = el('div', 'box ' + t + (ad.theme === 'dark' ? ' dark' : '')), ctl = el('div', 'ctl'), media;
      box.setAttribute('role', 'complementary'); box.setAttribute('aria-label', labelText(ad));
      applyStyle(box, ad);
      if (needsMedia(t)) {
        media = anchor(ad, 'media');
        var src = safeUrl(ad.image), m;
        if (t === 'video') {
          m = el('video'); m.muted = true; m.autoplay = true; m.loop = true; m.playsInline = true; m.preload = 'metadata';
          m.setAttribute('muted', ''); m.setAttribute('playsinline', '');
        } else {
          m = el('img'); m.alt = ad.title || labelText(ad); m.referrerPolicy = 'no-referrer'; m.decoding = 'async';
        }
        var fail = function () {
          if (opt.preview) placeholder(media, '이미지를 불러올 수 없어요');
          else box.remove();
        };
        var ok = function () {
          var nw = m.naturalWidth || m.videoWidth, nh = m.naturalHeight || m.videoHeight;
          if (nw && nh) {
            var had = NR[ad.image]; NR[ad.image] = nw / nh;
            if (had !== NR[ad.image] && box._fit && String(ad.ratio || 'auto').trim() === 'auto') place(box, box._fit[0], box._fit[1], box._fit[2]);
          }
          if (box._onmedia) box._onmedia(nw, nh);
        };
        m.addEventListener('error', function () { if (box._onfail) box._onfail(); else fail(); });
        m.addEventListener(t === 'video' ? 'loadedmetadata' : 'load', ok);
        box._fail = fail;
        if (src) { m.src = src; media.appendChild(m); }
        else if (opt.preview) placeholder(media, t === 'video' ? '동영상 주소를 입력하세요' : '이미지 주소를 입력하세요');
        box.appendChild(media);
      }
      if (t === 'canvas') { // 캔버스: 디자인 전체가 하나의 링크
        var dz = parseDesign(ad);
        media = anchor(ad, 'media');
        if (dz) { box._art = renderDesign(dz); box._dw = dz.w; media.appendChild(box._art); }
        else if (opt.preview) placeholder(media, '캔버스에서 디자인하세요');
        box.appendChild(media);
      }
      if (onReport !== false) ctl.appendChild(iconButton('report', 'flag', '광고 신고', onReport));
      var close = iconButton('close', 'close', '광고 닫기', onClose);
      ctl.appendChild(close);
      var wait = Math.round(clamp(ad.closeDelay, 0, 30));
      if (wait && !opt.preview) { // 닫기 버튼은 N초 뒤에 활성화
        close.disabled = true; close.textContent = wait;
        var tick = setInterval(function () {
          if (!box.isConnected) { clearInterval(tick); return; }
          if (--wait > 0) { close.textContent = wait; return; }
          clearInterval(tick); close.textContent = ''; close.appendChild(icon('close')); close.disabled = false;
        }, 1000);
      }
      if (t === 'card' || t === 'popup') {
        var body = el('div', 'body'); body.appendChild(texts(ad)); body.appendChild(cta(ad)); box.appendChild(body);
      } else if (t === 'overlay') {
        var shade = el('div', 'shade'); shade.appendChild(texts(ad)); shade.appendChild(cta(ad)); box.appendChild(shade);
      } else if (t === 'bar' || t === 'text') {
        box.appendChild(texts(ad, true)); box.appendChild(cta(ad));
      } else if (t === 'full') {
        var fb = el('div', 'fbar'); fb.appendChild(el('span', 'title', ad.title || '')); fb.appendChild(cta(ad)); box.appendChild(fb);
      }
      if (t !== 'bar' && t !== 'text') box.appendChild(el('span', 'tag', labelText(ad)));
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
      var back = el('div', 'back'), dlg = el('div', 'dlg'), ta = el('textarea'), row = el('div', 'row');
      var no = el('button', 'no', '취소'), yes = el('button', 'yes', '신고');
      dlg.setAttribute('role', 'dialog'); ta.maxLength = 500; ta.placeholder = '신고 사유 (2자 이상)';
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
        dlg.appendChild(el('h2', '', '신고가 접수됐습니다'));
        dlg.appendChild(el('p', '', '이 광고는 이 브라우저에서 더 이상 보이지 않습니다.'));
        var ok = el('button', 'no', '확인'), r = el('div', 'row');
        ok.type = 'button'; ok.onclick = function () { back.remove(); };
        r.appendChild(ok); dlg.appendChild(r);
      };
      dlg.appendChild(el('h2', '', '광고 신고'));
      dlg.appendChild(el('p', '', '신고하면 이 광고는 바로 가려지고 관리자가 검토합니다.'));
      row.appendChild(no); row.appendChild(yes); dlg.appendChild(ta); dlg.appendChild(row);
      back.appendChild(dlg); root.appendChild(back); ta.focus();
    }

    var ROTATE_MS = 8000; // 같은 자리 광고가 다음 광고로 넘어가는 간격(ms)
    function shuffle(a) {
      a = a.slice();
      for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; }
      return a;
    }
    // 같은 형식 + 같은 위치(x, y)인 광고끼리 한 묶음. 방문할 때마다 광고 1개를 무작위로 뽑아
    // 그 광고의 묶음만 화면에 올리고, 묶음 안에서는 번갈아 보여줌 (화면에는 항상 광고 하나)
    // 팝업/전면 광고는 번갈아 보여주지 않고 한 번만
    function groupKey(a) { return typeOf(a) + '|' + Math.round(clamp(a.x, 0, 100)) + '|' + Math.round(clamp(a.y, 0, 100)); }
    function pickSlots(ads) {
      if (!ads.length) return [];
      var first = ads[Math.floor(Math.random() * ads.length)], key = groupKey(first), t = typeOf(first);
      var list = t === 'popup' || t === 'full' ? [first] : shuffle(ads.filter(function (a) { return groupKey(a) === key; }));
      return [{ list: list, i: 0, ad: null, box: null, closed: false, hold: false, timer: 0 }];
    }

    function mount(ads) {
      if (!ads.length || !document.documentElement.attachShadow) return;
      var host = document.createElement('adsys-layer');
      host.style.cssText = 'all:initial!important;position:fixed!important;left:0!important;top:0!important;width:0!important;height:0!important;z-index:2147483647!important';
      var root = host.attachShadow({ mode: 'open' }); // Shadow DOM: 사이트 CSS와 서로 간섭 없음
      var style = el('style', '', CSS); root.appendChild(style);
      var slots = pickSlots(ads), begun = false;
      function vw() { return document.documentElement.clientWidth || innerWidth; }
      function vh() { return innerHeight; }
      function stop(s) {
        s.closed = true; clearInterval(s.timer);
        // 닫으면 광고별 '닫은 뒤 숨김 시간' 동안 다시 안 보임
        var c = load(CLOSED, true), now = Date.now();
        s.list.forEach(function (a) { var h = clamp(a.hideHours, 0, 720); if (h) c[a.$id] = now + h * 3600000; });
        Object.keys(c).forEach(function (k) { if (c[k] < now) delete c[k]; });
        save(CLOSED, c);
      }
      function show(s) { // 이 슬롯의 현재 광고를 화면에 올리고 이전 광고는 치움
        var ad = s.list[s.i], old = s.box;
        var box = makeBox(ad, function () { openReport(root, ad, box, function () { drop(s, ad); }); }, function () { stop(s); box.remove(); });
        box._onfail = function () { if (s.box === box) { box.remove(); drop(s, ad); } }; // 이미지가 안 뜨면 다음 광고로
        box.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') s.hold = true; });
        box.addEventListener('pointerleave', function () { s.hold = false; });
        s.hold = false;
        var swap = !!(old && old.isConnected);
        if (swap) box.classList.add('swap'); // 새 광고는 서서히 나타나고
        s.ad = ad; s.box = box; root.appendChild(box); place(box, ad, vw(), vh());
        if (swap) { old.classList.add('leave'); setTimeout(function () { old.remove(); }, 650); } // 이전 광고는 서서히 사라짐
        else if (old) old.remove();
      }
      function drop(s, ad) { // 신고/오류로 빠진 광고를 목록에서 지우고 같은 자리의 다음 광고를 보여줌
        s.list = s.list.filter(function (a) { return a !== ad; });
        if (s.closed) return;
        if (!s.list.length) { s.closed = true; clearInterval(s.timer); return; }
        s.i = s.i % s.list.length; show(s);
      }
      function fit() { slots.forEach(function (s) { if (s.box) place(s.box, s.ad, vw(), vh()); }); }
      // 최상위 레이어(top layer) 선언: z-index 와 상관없이 사이트의 모든 요소 위에 표시
      try { host.setAttribute('popover', 'manual'); } catch (e) {}
      function raise() {
        try { if (host.showPopover && host.isConnected && !host.matches(':popover-open')) host.showPopover(); } catch (e) {}
      }
      // 사이트 프레임워크가 화면을 다시 그리면서 레이어를 지워도 다시 붙임
      function attach() {
        if (!begun || !root.querySelector('.box')) return; // 방문자가 광고를 모두 닫았으면 다시 붙이지 않음
        if (!host.isConnected) { (document.body || document.documentElement).appendChild(host); fit(); }
        raise();
      }
      var mo = null, seen = [];
      function watch() { // body/html 이 통째로 바뀌어도 새 요소를 감시
        try {
          if (!mo) mo = new MutationObserver(attach);
          [document.documentElement, document.body].forEach(function (n) {
            if (n && seen.indexOf(n) < 0) { seen.push(n); mo.observe(n, { childList: true }); }
          });
        } catch (e) {}
      }
      function begin() {
        begun = true;
        (document.body || document.documentElement).appendChild(host); raise();
        slots.forEach(function (s) {
          show(s);
          if (s.list.length > 1) s.timer = setInterval(function () {
            if (s.closed || s.hold || document.hidden || root.querySelector('.back')) return; // 마우스를 올렸거나 신고 창이 열려 있으면 멈춤
            s.i = (s.i + 1) % s.list.length; show(s);
          }, ROTATE_MS);
        });
        fit();
        addEventListener('resize', fit);
        watch();
        setInterval(function () { watch(); attach(); }, 1000);
      }
      var wait = slots.length ? clamp(slots[0].list[0].delay, 0, 60) : 0; // 표시 지연(초)
      if (wait) setTimeout(begin, wait * 1000); else begin();
    }

    // ---- 노출 사이트 ----
    // example.com = www.example.com, https:// 나 경로가 섞여 입력돼도 도메인만 비교
    function hostKey(h) {
      return String(h || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[\/:?#].*$/, '').replace(/^www\./, '');
    }
    function entries(s) { return String(s || '').split(/[\n,]+/).map(function (x) { return x.trim(); }).filter(Boolean); }
    // 한 줄 형식: example.com · example.com/blog · *.example.com · /blog (모든 도메인의 /blog)
    function entryMatch(e, hostname, pathname) {
      e = e.replace(/^https?:\/\//i, '');
      var i = e.indexOf('/'), h = (i < 0 ? e : e.slice(0, i)).toLowerCase().replace(/:\d+$/, ''), p = i < 0 ? '' : e.slice(i).replace(/[?#].*$/, '').replace(/\/+$/, '');
      var cur = hostKey(hostname), hostOk;
      if (!h || h === '*') hostOk = true;
      else if (h.indexOf('*.') === 0) { var base = hostKey(h.slice(2)); hostOk = cur === base || cur.slice(-base.length - 1) === '.' + base; }
      else hostOk = hostKey(h) === cur;
      return hostOk && (!p || pathname === p || pathname.indexOf(p + '/') === 0);
    }
    function siteList(ad) { // 예전 형식(site + path)도 그대로 동작
      var inc = entries(ad.sites);
      if (!inc.length && ad.sites == null && (ad.site || ad.path)) inc = [hostKey(ad.site) + String(ad.path || '').trim()];
      return inc;
    }
    function matches(ad, hostname, pathname) {
      hostname = hostname || location.hostname; pathname = pathname || location.pathname;
      var inc = siteList(ad), exc = entries(ad.exclude);
      return (!inc.length || inc.some(function (e) { return entryMatch(e, hostname, pathname); })) &&
        !exc.some(function (e) { return entryMatch(e, hostname, pathname); });
    }
    // 사이트별 위치: pos = JSON { "사이트 항목": { x, y, w } }. 현재 페이지에 맞는 항목 중 가장 구체적인(긴) 것을 씀
    function parsePos(ad) {
      try { var m = JSON.parse(ad.pos || '{}'); return m && typeof m === 'object' && !Array.isArray(m) ? m : {}; } catch (e) { return {}; }
    }
    function posFor(ad, hostname, pathname) {
      hostname = hostname || location.hostname; pathname = pathname || location.pathname;
      var map = parsePos(ad), best = '';
      Object.keys(map).forEach(function (k) { if (map[k] && entryMatch(k, hostname, pathname) && k.length > best.length) best = k; });
      if (!best) return ad;
      var o = map[best], c = {};
      Object.keys(ad).forEach(function (k) { c[k] = ad[k]; });
      ['x', 'y', 'w'].forEach(function (k) { if (o[k] !== '' && o[k] != null && isFinite(o[k])) c[k] = Number(o[k]); });
      return c;
    }
    function today() {
      var d = new Date();
      return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    }
    function eligible(a, hidden, closed) {
      var t = typeOf(a), d = today(), mobile = (document.documentElement.clientWidth || innerWidth) < 768;
      return hidden.indexOf(a.$id) < 0 && !(closed[a.$id] > Date.now()) && matches(a) &&
        (!needsMedia(t) || safeUrl(a.image)) && (t !== 'canvas' || parseDesign(a)) &&
        (a.device !== 'pc' || !mobile) && (a.device !== 'mobile' || mobile) &&
        (!a.start || a.start <= d) && (!a.end || d <= a.end);
    }
    function start() {
      if (window.__adsysStarted) return;
      window.__adsysStarted = true;
      flush();
      // 전체 광고 스위치 (문서가 없으면 켜진 것으로 봄)
      var global = fetch(BASE + '/config/global?key=' + CFG.apiKey, { credentials: 'omit' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) { return !(d && d.fields && d.fields.enabled && d.fields.enabled.booleanValue === false); })
        .catch(function () { return true; });
      var list = fetch(BASE + ':runQuery?key=' + CFG.apiKey, {
        method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'ads' }], where: eq('active', true), limit: 200 } })
      }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
      Promise.all([global, list])
        .then(function (res) {
          if (!res[0]) return;
          var hidden = load(HIDE), closed = load(CLOSED, true);
          var rows = res[1].filter(function (x) { return x.document; }).map(function (x) { return fromDoc(x.document); });
          mount(rows.filter(function (a) { return eligible(a, hidden, closed); }).map(function (a) { return posFor(a); }));
        })
        .catch(function () {}); // 광고 실패는 조용히 무시: 사이트에 영향 없음
    }

    window.AdSys = {
      cfg: CFG, css: CSS, types: TYPES, makeBox: makeBox, place: place, layout: layout, safeUrl: safeUrl,
      hostKey: hostKey, entries: entries, siteList: siteList, matches: matches, ratioCache: NR,
      parsePos: parsePos, posFor: posFor, design: { parse: parseDesign, render: renderDesign, fonts: DFONT },
      fs: { base: BASE, docs: DOCS, toFields: toFields, fromDoc: fromDoc, eq: eq }
    };
    var me = document.currentScript;
    if (!(me && me.hasAttribute('data-manual'))) {
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
      else start();
    }
  } catch (e) { /* 어떤 경우에도 원래 사이트로 오류를 던지지 않음 */ }
})();
