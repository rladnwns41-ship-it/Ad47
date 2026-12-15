/* 캔버스 광고 편집기 (관리자 전용) — 글자·이미지·도형·버튼을 끌어서 배치하고 크기·회전을 바꿈 */
(function () {
  'use strict';
  var A = window.AdSys, D = A.design;
  var PRESETS = [[300, 250, '중간 사각형'], [336, 280, '큰 사각형'], [728, 90, '리더보드'], [320, 100, '모바일 큰 배너'], [320, 50, '모바일 배너'],
    [160, 600, '세로 사이드'], [600, 600, '정사각'], [1200, 628, '가로 카드'], [1080, 1350, '세로 4:5']];
  var NAMES = { text: '텍스트', image: '이미지', rect: '사각형', ellipse: '원', button: '버튼' };
  var ICON = {
    text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m3 16 5-5 4 4 3-3 6 6"/>',
    rect: '<rect x="4" y="5" width="16" height="14" rx="1.5"/>',
    ellipse: '<circle cx="12" cy="12" r="8"/>',
    button: '<rect x="3" y="7" width="18" height="10" rx="5"/><path d="M9 12h6"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
    redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>'
  };
  function svg(p) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; }
  function isHex(c) { return /^#[0-9a-fA-F]{6}$/.test(c || ''); }
  function clamp(n, a, b) { n = Number(n); return isFinite(n) ? Math.min(b, Math.max(a, n)) : a; }
  function uid() { return Math.random().toString(36).slice(2, 10); }
  function h(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; }
  function btn(html, title, fn, cls) {
    var b = h('button', cls); b.type = 'button'; b.innerHTML = html;
    if (title) { b.title = title; b.setAttribute('aria-label', title); }
    b.onclick = fn; return b;
  }

  // 새 캔버스 기본 디자인
  function defaults(title) {
    return JSON.stringify({ w: 600, h: 400, bg: '#f4f1ea', els: [
      { id: uid(), t: 'text', x: 40, y: 56, w: 520, h: 120, text: title || '제목을 입력하세요', fs: 44, fw: 800, c: '#1a1a1a', al: 'left', lh: 1.15 },
      { id: uid(), t: 'text', x: 40, y: 184, w: 520, h: 64, text: '설명을 한두 줄 적어보세요', fs: 20, fw: 400, c: '#55524c', al: 'left', lh: 1.4 },
      { id: uid(), t: 'button', x: 40, y: 290, w: 180, h: 56, text: '자세히 보기', fs: 18, fw: 700, c: '#ffffff', fill: '#1a1a1a', rad: 10 }
    ] });
  }

  function create(root, input, onChange) {
    var doc = null, sel = null, hist = [], hix = -1, scale = 1, editing = null, clip = null, soon = 0;
    root.textContent = '';
    root.classList.add('cv');

    // ---- 도구 막대 ----
    var bar = h('div', 'cv-bar'), undoB, redoB;
    ['text', 'image', 'rect', 'ellipse', 'button'].forEach(function (t) {
      var b = btn(svg(ICON[t]) + '<span>' + NAMES[t] + '</span>', NAMES[t] + ' 추가', function () { add(t); }, 'cv-tool');
      bar.appendChild(b);
    });
    bar.appendChild(h('span', 'cv-sep'));
    undoB = btn(svg(ICON.undo), '되돌리기 (Ctrl+Z)', function () { undo(); }, 'cv-tool ic');
    redoB = btn(svg(ICON.redo), '다시 하기 (Ctrl+Shift+Z)', function () { redo(); }, 'cv-tool ic');
    bar.appendChild(undoB); bar.appendChild(redoB);

    // ---- 작업 영역 ----
    var body = h('div', 'cv-body'), stage = h('div', 'cv-stage'), wrap = h('div', 'cv-wrap'), artHost = h('div', 'cv-arthost');
    var frame = h('div', 'cv-frame'), gv = h('div', 'cv-guide v'), gh = h('div', 'cv-guide h'), props = h('div', 'cv-props');
    stage.tabIndex = 0; stage.setAttribute('aria-label', '캔버스');
    ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].forEach(function (d) { var k = h('i', 'cv-h ' + d); k.setAttribute('data-h', d); frame.appendChild(k); });
    frame.appendChild(h('i', 'cv-rot'));
    wrap.appendChild(artHost); wrap.appendChild(frame); wrap.appendChild(gv); wrap.appendChild(gh);
    stage.appendChild(wrap); body.appendChild(stage); body.appendChild(props);
    root.appendChild(bar); root.appendChild(body);

    function find(id) { return doc ? doc.els.find(function (e) { return e.id === id; }) : null; }
    function cur() { return find(sel); }
    function nodeOf(id) { return artHost.querySelector('[data-id="' + id + '"]'); }

    // ---- 저장/기록 ----
    function emit() { input.value = doc ? JSON.stringify(doc) : ''; if (onChange) onChange(); }
    function commit() {
      clearTimeout(soon); soon = 0;
      emit();
      var snap = input.value;
      if (hist[hix] === snap) return drawBar();
      hist = hist.slice(0, hix + 1); hist.push(snap);
      if (hist.length > 100) hist.shift();
      hix = hist.length - 1; drawBar();
    }
    function commitSoon() { emit(); clearTimeout(soon); soon = setTimeout(commit, 400); }
    function restore(i) {
      if (i < 0 || i >= hist.length) return;
      hix = i; doc = JSON.parse(hist[i]);
      if (!cur()) sel = null;
      emit(); draw();
    }
    function undo() { if (soon) commit(); restore(hix - 1); }
    function redo() { restore(hix + 1); }
    function drawBar() { undoB.disabled = hix <= 0; redoB.disabled = hix >= hist.length - 1; }

    // ---- 그리기 ----
    function fit() {
      if (!doc) return;
      var aw = stage.clientWidth - 48;
      if (aw <= 0) return;
      scale = Math.min(1, aw / doc.w, 460 / doc.h);
      drawArt(); drawFrame();
    }
    function drawArt() {
      artHost.textContent = '';
      if (!doc) return;
      var art = D.render(doc, { editor: true });
      art.style.transform = 'scale(' + scale + ')';
      artHost.appendChild(art);
      wrap.style.width = doc.w * scale + 'px'; wrap.style.height = doc.h * scale + 'px';
    }
    function drawFrame() {
      var e = cur();
      frame.hidden = !e;
      if (!e) return;
      var s = frame.style;
      s.left = e.x * scale + 'px'; s.top = e.y * scale + 'px';
      s.width = e.w * scale + 'px'; s.height = e.h * scale + 'px';
      s.transform = e.r ? 'rotate(' + e.r + 'deg)' : '';
      frame.classList.toggle('editing', !!editing);
    }
    function patch(e) { // 끄는 동안에는 해당 요소만 직접 고침 (이미지 깜빡임 방지)
      var n = nodeOf(e.id); if (!n) return;
      n.style.left = e.x + 'px'; n.style.top = e.y + 'px'; n.style.width = e.w + 'px'; n.style.height = e.h + 'px';
      n.style.transform = e.r ? 'rotate(' + e.r + 'deg)' : '';
      if (e.fs) n.style.fontSize = e.fs + 'px';
      drawFrame();
    }
    function draw() { drawArt(); drawFrame(); drawProps(); drawBar(); }
    function select(id) {
      if (editing) finishEdit();
      if (sel === id) return;
      sel = id; drawFrame(); drawProps();
    }

    // ---- 요소 추가/삭제/순서 ----
    function add(t) {
      if (!doc) return;
      var m = Math.min(doc.w, doc.h), e = { id: uid(), t: t };
      if (t === 'text') { e.fs = Math.round(clamp(m / 8, 12, 64)); e.w = Math.round(Math.min(doc.w * 0.8, Math.max(160, e.fs * 9))); e.h = Math.round(e.fs * 1.6); e.text = '텍스트를 입력하세요'; e.fw = 700; e.c = '#1a1a1a'; e.al = 'center'; }
      else if (t === 'button') { e.fs = Math.round(clamp(m / 14, 11, 22)); e.h = Math.round(Math.min(doc.h * 0.8, e.fs * 3)); e.w = Math.round(Math.min(doc.w * 0.8, e.fs * 9)); e.text = '자세히 보기'; e.fw = 700; e.c = '#ffffff'; e.fill = '#1a1a1a'; e.rad = 8; }
      else { e.w = e.h = Math.round(m * 0.45); if (t === 'image') { e.src = ''; e.fit = 'cover'; } else e.fill = t === 'ellipse' ? '#f0b429' : '#d4d4d8'; }
      e.x = Math.round((doc.w - e.w) / 2); e.y = Math.round((doc.h - e.h) / 2);
      doc.els.push(e); sel = e.id;
      commit(); draw();
      if (t === 'image') { var u = props.querySelector('.cv-src'); if (u) u.focus(); }
      else if (t === 'text') startEdit();
      else stage.focus({ preventScroll: true }); // 바로 Ctrl+Z, Delete, 화살표가 먹히게
    }
    function remove() {
      if (!cur()) return;
      doc.els = doc.els.filter(function (e) { return e.id !== sel; });
      sel = null; commit(); draw();
    }
    function duplicate(src) {
      var e = JSON.parse(JSON.stringify(src || cur() || null));
      if (!e) return;
      e.id = uid(); e.x += 16; e.y += 16;
      doc.els.push(e); sel = e.id; commit(); draw();
    }
    function order(where) {
      var i = doc.els.findIndex(function (e) { return e.id === sel; });
      if (i < 0) return;
      var e = doc.els.splice(i, 1)[0], n = doc.els.length;
      var j = where === 'top' ? n : where === 'bottom' ? 0 : where === 'up' ? Math.min(n, i + 1) : Math.max(0, i - 1);
      doc.els.splice(j, 0, e); commit(); draw();
    }

    // ---- 끌기 ----
    function drag(ev, move, end) {
      ev.preventDefault();
      var id = ev.pointerId;
      try { stage.setPointerCapture(id); } catch (x) {}
      function mv(e) { if (e.pointerId === id) move(e); }
      function up(e) {
        if (e.pointerId !== id) return;
        stage.removeEventListener('pointermove', mv); stage.removeEventListener('pointerup', up); stage.removeEventListener('pointercancel', up);
        gv.hidden = gh.hidden = true; end(e);
      }
      stage.addEventListener('pointermove', mv); stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
    }
    // 캔버스 가장자리/가운데, 다른 요소의 가장자리/가운데에 붙음
    function snap(e, nx, ny) {
      var th = 6 / scale, xs = [0, doc.w / 2, doc.w], ys = [0, doc.h / 2, doc.h], bx = null, by = null;
      doc.els.forEach(function (o) { if (o.id !== e.id && !o.r) { xs.push(o.x, o.x + o.w / 2, o.x + o.w); ys.push(o.y, o.y + o.h / 2, o.y + o.h); } });
      [0, e.w / 2, e.w].forEach(function (off) { xs.forEach(function (l) { var d = l - (nx + off); if (Math.abs(d) < th && (!bx || Math.abs(d) < Math.abs(bx.d))) bx = { d: d, l: l }; }); });
      [0, e.h / 2, e.h].forEach(function (off) { ys.forEach(function (l) { var d = l - (ny + off); if (Math.abs(d) < th && (!by || Math.abs(d) < Math.abs(by.d))) by = { d: d, l: l }; }); });
      gv.hidden = !bx; gh.hidden = !by;
      if (bx) { nx += bx.d; gv.style.left = bx.l * scale + 'px'; }
      if (by) { ny += by.d; gh.style.top = by.l * scale + 'px'; }
      return [Math.round(nx), Math.round(ny)];
    }
    function startMove(ev) {
      var e = cur(), sx = ev.clientX, sy = ev.clientY, ox = e.x, oy = e.y, moved = false;
      drag(ev, function (m) {
        var dx = (m.clientX - sx) / scale, dy = (m.clientY - sy) / scale;
        if (!moved && Math.abs(m.clientX - sx) + Math.abs(m.clientY - sy) < 3) return;
        moved = true;
        var p = m.altKey ? [Math.round(ox + dx), Math.round(oy + dy)] : snap(e, ox + dx, oy + dy);
        e.x = p[0]; e.y = p[1]; patch(e);
      }, function () { if (moved) { commit(); drawProps(); } });
    }
    function startResize(ev, dir) {
      var e = cur(), o = { x: e.x, y: e.y, w: e.w, h: e.h, fs: e.fs }, sx = ev.clientX, sy = ev.clientY;
      var rad = (e.r || 0) * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
      var corner = dir.length === 2;
      drag(ev, function (m) {
        var gx = (m.clientX - sx) / scale, gy = (m.clientY - sy) / scale;
        var dx = gx * cos + gy * sin, dy = -gx * sin + gy * cos; // 회전된 요소는 요소 기준 방향으로
        var x = o.x, y = o.y, w = o.w, hh = o.h;
        if (dir.indexOf('e') >= 0) w = o.w + dx;
        if (dir.indexOf('w') >= 0) w = o.w - dx;
        if (dir.indexOf('s') >= 0) hh = o.h + dy;
        if (dir.indexOf('n') >= 0) hh = o.h - dy;
        w = Math.max(8, w); hh = Math.max(8, hh);
        if (corner && (m.shiftKey || e.t !== 'rect' && e.t !== 'ellipse')) { // 모서리: 비율 유지 (도형은 Shift)
          var k = Math.max(w / o.w, hh / o.h); w = Math.max(8, o.w * k); hh = Math.max(8, o.h * k);
          if (e.t === 'text' || e.t === 'button') e.fs = Math.round(clamp(o.fs * k, 6, 400));
        }
        if (dir.indexOf('w') >= 0) x = o.x + o.w - w;
        if (dir.indexOf('n') >= 0) y = o.y + o.h - hh;
        e.x = Math.round(x); e.y = Math.round(y); e.w = Math.round(w); e.h = Math.round(hh); patch(e);
      }, function () { commit(); drawArt(); drawFrame(); drawProps(); });
    }
    function startRotate(ev) {
      var e = cur(), r = wrap.getBoundingClientRect();
      drag(ev, function (m) {
        var cx = r.left + (e.x + e.w / 2) * scale, cy = r.top + (e.y + e.h / 2) * scale;
        var a = Math.atan2(m.clientY - cy, m.clientX - cx) * 180 / Math.PI + 90;
        a = Math.round(((a + 540) % 360) - 180);
        var st = m.shiftKey ? 15 : 45, near = Math.round(a / st) * st;
        if (m.shiftKey || Math.abs(a - near) < 4) a = near;
        e.r = a === -180 ? 180 : a; patch(e);
      }, function () { commit(); drawProps(); });
    }

    // ---- 글자 바로 고치기 (더블클릭) ----
    function startEdit() {
      var e = cur();
      if (!e || (e.t !== 'text' && e.t !== 'button')) return;
      var n = nodeOf(e.id), sp = n && n.firstChild;
      if (!sp) return;
      editing = { e: e, sp: sp };
      try { sp.contentEditable = 'plaintext-only'; } catch (x) {}
      if (sp.contentEditable !== 'plaintext-only') sp.contentEditable = 'true';
      sp.style.cursor = 'text'; sp.style.minWidth = '1px';
      sp.addEventListener('input', function () { e.text = sp.innerText.replace(/\n$/, '').slice(0, 500); commitSoon(); var ta = props.querySelector('textarea'); if (ta) ta.value = e.text; });
      sp.addEventListener('paste', function (x) {
        x.preventDefault();
        var t = (x.clipboardData && x.clipboardData.getData('text/plain')) || '';
        document.execCommand('insertText', false, t);
      });
      sp.addEventListener('keydown', function (x) { x.stopPropagation(); if (x.key === 'Escape') { x.preventDefault(); finishEdit(); stage.focus(); } });
      sp.addEventListener('blur', function () { if (editing && editing.sp === sp) finishEdit(); });
      sp.focus();
      var rg = document.createRange(); rg.selectNodeContents(sp);
      var s = getSelection(); s.removeAllRanges(); s.addRange(rg);
      drawFrame();
    }
    function finishEdit() {
      if (!editing) return;
      var sp = editing.sp; editing = null;
      sp.contentEditable = 'false';
      commit(); drawArt(); drawFrame();
    }

    stage.addEventListener('pointerdown', function (ev) {
      if (!doc || ev.button > 0) return;
      if (editing && editing.sp.contains(ev.target)) return;
      if (editing) finishEdit();
      stage.focus({ preventScroll: true });
      var t = ev.target;
      if (t.closest('.cv-h') && cur()) return startResize(ev, t.getAttribute('data-h'));
      if (t.closest('.cv-rot') && cur()) return startRotate(ev);
      if (t === frame && cur()) return startMove(ev);
      var n = t.closest('[data-id]');
      if (n && artHost.contains(n)) { select(n.getAttribute('data-id')); return startMove(ev); }
      select(null);
    });
    stage.addEventListener('dblclick', function (ev) {
      var n = ev.target === frame ? nodeOf(sel) : ev.target.closest('[data-id]');
      if (n) { select(n.getAttribute('data-id')); startEdit(); }
    });
    stage.addEventListener('keydown', function (ev) {
      if (!doc || ev.target.isContentEditable) return;
      var k = ev.key, mod = ev.ctrlKey || ev.metaKey, e = cur(), done = true;
      if (mod && (k === 'z' || k === 'Z')) { if (ev.shiftKey) redo(); else undo(); }
      else if (mod && (k === 'y' || k === 'Y')) redo();
      else if (mod && (k === 'd' || k === 'D') && e) duplicate();
      else if (mod && (k === 'c' || k === 'C') && e) clip = JSON.parse(JSON.stringify(e));
      else if (mod && (k === 'v' || k === 'V') && clip) duplicate(clip);
      else if ((k === 'Delete' || k === 'Backspace') && e) remove();
      else if (k === 'Escape' && e) select(null);
      else if (k === 'Enter' && e) startEdit();
      else if (k.indexOf('Arrow') === 0 && e) {
        var st = ev.shiftKey ? 10 : 1;
        if (k === 'ArrowLeft') e.x -= st; else if (k === 'ArrowRight') e.x += st; else if (k === 'ArrowUp') e.y -= st; else e.y += st;
        patch(e); commitSoon(); drawProps();
      } else done = false;
      if (done) ev.preventDefault();
    });
    stage.addEventListener('dragstart', function (ev) { ev.preventDefault(); });
    stage.addEventListener('click', function (ev) { if (ev.target.closest('a')) ev.preventDefault(); });
    if (window.ResizeObserver) new ResizeObserver(fit).observe(stage);
    else addEventListener('resize', fit);

    // ---- 속성 패널 ----
    props.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' && ev.target.tagName === 'INPUT') ev.preventDefault(); }); // 폼 저장 방지
    function live() { emit(); drawArt(); drawFrame(); }
    function row(cls) { var r = h('div', 'cv-row' + (cls ? ' ' + cls : '')); props.appendChild(r); return r; }
    function field(parent, label, node) { var l = h('label', 'cv-f'); l.appendChild(h('span', '', label)); l.appendChild(node); parent.appendChild(l); return node; }
    function numIn(parent, label, obj, key, min, max, step, def) {
      var i = h('input'); i.type = 'number'; i.min = min; i.max = max; i.step = step || 1;
      i.value = obj[key] == null || obj[key] === '' ? def : obj[key];
      i.oninput = function () { if (i.value === '' || !isFinite(i.value)) return; obj[key] = clamp(i.value, min, max); if (step && step < 1) obj[key] = Math.round(obj[key] * 100) / 100; else obj[key] = Math.round(obj[key]); live(); };
      i.onchange = function () { i.value = obj[key] == null ? def : obj[key]; commit(); };
      return field(parent, label, i);
    }
    function colorIn(parent, label, obj, key, def) {
      var box = h('div', 'color set'), p = h('input'), t = h('input');
      p.type = 'color'; p.value = isHex(obj[key]) ? obj[key] : def; t.value = isHex(obj[key]) ? obj[key] : def; t.maxLength = 7; t.spellcheck = false;
      p.oninput = function () { t.value = p.value; obj[key] = p.value; live(); };
      p.onchange = commit;
      t.oninput = function () { var v = t.value.trim(); if (/^[0-9a-f]{6}$/i.test(v)) v = '#' + v; if (isHex(v)) { obj[key] = v; p.value = v; live(); } };
      t.onchange = function () { t.value = isHex(obj[key]) ? obj[key] : def; commit(); };
      box.appendChild(p); box.appendChild(t);
      return field(parent, label, box);
    }
    function segIn(parent, label, obj, key, opts, def) {
      var s = h('div', 'seg full cv-seg');
      opts.forEach(function (o) {
        var b = h('button', 'tab' + (String(obj[key] == null ? def : obj[key]) === String(o[0]) ? ' on' : ''), o[1]); b.type = 'button';
        b.onclick = function () { obj[key] = o[0]; commit(); drawArt(); drawFrame(); drawProps(); };
        s.appendChild(b);
      });
      return field(parent, label, s);
    }
    function rangeIn(parent, label, obj, key, def) {
      var i = h('input'), out = h('output'); i.type = 'range'; i.min = 0; i.max = 100;
      var v = obj[key] == null || obj[key] === '' ? def : obj[key];
      i.value = Math.round(v * 100); out.textContent = i.value + '%';
      i.oninput = function () { obj[key] = Number(i.value) / 100; out.textContent = i.value + '%'; live(); };
      i.onchange = commit;
      var l = h('label', 'cv-f cv-range'); var sp = h('span', '', label); sp.appendChild(out); l.appendChild(sp); l.appendChild(i); parent.appendChild(l);
    }
    function drawProps() {
      props.textContent = '';
      if (!doc) return;
      var e = cur();
      if (!e) return canvasProps();
      var head = row('cv-head');
      head.appendChild(h('b', '', NAMES[e.t]));
      var acts = h('div', 'cv-acts');
      acts.appendChild(btn('복제', '복제 (Ctrl+D)', function () { duplicate(); }, 'sm'));
      acts.appendChild(btn('삭제', '삭제 (Delete)', remove, 'sm danger'));
      head.appendChild(acts);
      if (e.t === 'text' || e.t === 'button') {
        var ta = h('textarea', 'cv-text'); ta.value = e.text || ''; ta.maxLength = 500; ta.rows = e.t === 'text' ? 3 : 1;
        ta.oninput = function () { e.text = ta.value; live(); };
        ta.onchange = commit;
        field(row(), '내용', ta);
        var r1 = row('c2');
        numIn(r1, '글자 크기', e, 'fs', 6, 400, 1, e.t === 'button' ? 18 : 28);
        colorIn(r1, '글자색', e, 'c', e.t === 'button' ? '#ffffff' : '#1a1a1a');
        segIn(row(), '굵기', e, 'fw', [[400, '보통'], [600, '중간'], [700, '굵게'], [900, '아주 굵게']], e.t === 'button' ? 700 : 400);
        segIn(row(), '글꼴', e, 'ff', [['site', '사이트'], ['sans', '고딕'], ['serif', '명조'], ['mono', '고정폭']], 'site');
        segIn(row(), '정렬', e, 'al', [['left', '왼쪽'], ['center', '가운데'], ['right', '오른쪽']], e.t === 'button' ? 'center' : 'left');
        var r2 = row('c2');
        numIn(r2, '줄 간격', e, 'lh', 0.8, 3, 0.05, 1.25);
        numIn(r2, '자간 (px)', e, 'ls', -20, 80, 0.5, 0);
        if (e.t === 'button') { var r3 = row('c2'); colorIn(r3, '버튼색', e, 'fill', '#1a1a1a'); numIn(r3, '모서리', e, 'rad', 0, 2000, 1, 8); }
      } else if (e.t === 'image') {
        var u = h('input', 'cv-src'); u.type = 'url'; u.placeholder = '이미지 주소 (https://…)'; u.value = e.src || ''; u.maxLength = 1000;
        u.oninput = function () { e.src = u.value.trim(); live(); };
        u.onchange = commit;
        field(row(), '이미지 주소', u);
        segIn(row(), '맞춤', e, 'fit', [['cover', '꽉 채우기'], ['contain', '전체 보이기']], 'cover');
        var r4 = row('c2');
        numIn(r4, '모서리', e, 'rad', 0, 2000, 1, 0);
        var nat = btn('원본 비율로', '이미지 원본 비율에 맞춰 높이 조정', function () {
          var src = A.safeUrl(e.src); if (!src) return;
          var im = new Image(); im.referrerPolicy = 'no-referrer';
          im.onload = function () { if (im.naturalWidth) { e.h = Math.round(e.w * im.naturalHeight / im.naturalWidth); commit(); draw(); } };
          im.src = src;
        }, 'sm cv-nat');
        r4.appendChild(nat);
      } else {
        var r5 = row('c2');
        colorIn(r5, '채우기', e, 'fill', e.t === 'ellipse' ? '#f0b429' : '#d4d4d8');
        if (e.t === 'rect') numIn(r5, '모서리', e, 'rad', 0, 2000, 1, 0);
        var r6 = row('c2');
        numIn(r6, '테두리 (px)', e, 'bw', 0, 60, 1, 0);
        colorIn(r6, '테두리색', e, 'bc', '#1a1a1a');
      }
      props.appendChild(h('hr'));
      var g = row('c4');
      numIn(g, 'X', e, 'x', -4000, 4000, 1, 0); numIn(g, 'Y', e, 'y', -4000, 4000, 1, 0);
      numIn(g, '너비', e, 'w', 1, 4000, 1, 100); numIn(g, '높이', e, 'h', 1, 4000, 1, 40);
      var g2 = row('c2');
      numIn(g2, '회전 (°)', e, 'r', -360, 360, 1, 0);
      rangeIn(g2, '불투명도 ', e, 'o', 1);
      var os = segIn(row(), '순서', { v: '' }, 'v', [['top', '맨 앞'], ['up', '앞으로'], ['down', '뒤로'], ['bottom', '맨 뒤']], '');
      Array.prototype.forEach.call(os.querySelectorAll('.tab'), function (b, i) {
        b.onclick = function () { order(['top', 'up', 'down', 'bottom'][i]); };
      });
    }
    function canvasProps() {
      var head = row('cv-head'); head.appendChild(h('b', '', '캔버스'));
      var s = h('div', 'cv-presets');
      PRESETS.forEach(function (p) {
        var b = h('button', 'cv-pre' + (doc.w === p[0] && doc.h === p[1] ? ' on' : '')); b.type = 'button';
        b.appendChild(h('b', '', p[0] + '×' + p[1])); b.appendChild(h('small', '', p[2]));
        b.onclick = function () { resize(p[0], p[1]); };
        s.appendChild(b);
      });
      field(row(), '크기', s);
      var r = row('c2');
      numIn(r, '너비', doc, 'w', 50, 2000, 1, 600).addEventListener('change', fit);
      numIn(r, '높이', doc, 'h', 20, 2000, 1, 400).addEventListener('change', fit);
      colorIn(row(), '배경색', doc, 'bg', '#ffffff');
      if (doc.els.length) { // 레이어: 겹쳐서 클릭하기 어려운 요소도 고를 수 있게
        var ul = h('ul', 'cv-layers');
        doc.els.slice().reverse().forEach(function (e) {
          var li = h('li'); li.appendChild(h('b', '', NAMES[e.t]));
          li.appendChild(h('span', '', e.t === 'text' || e.t === 'button' ? String(e.text || '').replace(/\s+/g, ' ') : e.t === 'image' ? (e.src || '주소 없음') : ''));
          li.onclick = function () { select(e.id); };
          ul.appendChild(li);
        });
        field(row(), '요소', ul);
      }
      props.appendChild(h('p', 'hint', '끌어서 옮기고, 모서리로 크기, 위쪽 동그라미로 회전합니다. 글자는 더블클릭해서 바로 고칩니다. Shift: 각도 15° 단위 / 도형 비율 유지, Alt: 맞춤선 끄기, Ctrl+Z 되돌리기, Ctrl+D 복제, Delete 삭제.'));
    }
    function resize(w, hh) {
      doc.w = w; doc.h = hh; commit(); fit(); drawProps();
    }

    function load(json) {
      if (editing) { editing.sp.contentEditable = 'false'; editing = null; }
      var d = null;
      try { d = JSON.parse(json || ''); } catch (x) {}
      if (!d || typeof d !== 'object' || !Array.isArray(d.els)) d = null;
      else {
        d.w = Math.round(clamp(d.w, 50, 2000)); d.h = Math.round(clamp(d.h, 20, 2000));
        if (!isHex(d.bg)) d.bg = '#ffffff';
        d.els = d.els.filter(function (e) { return e && NAMES[e.t]; });
        d.els.forEach(function (e) { if (!e.id) e.id = uid(); });
      }
      doc = d; sel = null;
      input.value = doc ? JSON.stringify(doc) : '';
      hist = doc ? [input.value] : []; hix = hist.length - 1;
      wrap.hidden = !doc;
      fit(); draw();
    }
    return { load: load, refit: fit };
  }

  window.AdCanvas = { create: create, defaults: defaults };
})();
