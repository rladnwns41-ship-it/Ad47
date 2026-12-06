(function () {
  'use strict';
  var A = window.AdSys, C = A.cfg, F = A.fs, $ = function (id) { return document.getElementById(id); };
  var ads = [], reports = [], editing = null, size = [1280, 720], form = $('form');
  var KEY = 'adsys_admin', auth = null; // { id, refresh, exp, uid, email }
  var ERR = {
    INVALID_LOGIN_CREDENTIALS: '이메일 또는 비밀번호가 틀렸습니다.',
    INVALID_PASSWORD: '이메일 또는 비밀번호가 틀렸습니다.',
    EMAIL_NOT_FOUND: '이메일 또는 비밀번호가 틀렸습니다.',
    INVALID_EMAIL: '이메일 형식이 올바르지 않습니다.',
    USER_DISABLED: '비활성화된 계정입니다.',
    TOO_MANY_ATTEMPTS_TRY_LATER: '시도가 너무 많습니다. 잠시 후 다시 시도하세요.',
    OPERATION_NOT_ALLOWED: 'Firebase 콘솔 → Authentication 에서 이메일/비밀번호 로그인을 켜주세요.',
    TOKEN_EXPIRED: '로그인이 만료됐습니다. 다시 로그인하세요.',
    INVALID_REFRESH_TOKEN: '로그인이 만료됐습니다. 다시 로그인하세요.',
    USER_NOT_FOUND: '로그인이 만료됐습니다. 다시 로그인하세요.',
    PERMISSION_DENIED: '권한이 없습니다. (관리자 등록 또는 firestore.rules 확인)',
    NOT_FOUND: '데이터베이스를 찾을 수 없습니다. Firestore Database 를 만들었는지 확인하세요.',
    UNAUTHENTICATED: '로그인이 필요합니다.'
  };

  try { auth = JSON.parse(sessionStorage.getItem(KEY)); } catch (e) {}
  function store(v) {
    auth = v;
    try { v ? sessionStorage.setItem(KEY, JSON.stringify(v)) : sessionStorage.removeItem(KEY); } catch (e) {}
  }

  async function call(url, opt) {
    var r = await fetch(url, Object.assign({ credentials: 'omit' }, opt)), t = await r.text(), d = {};
    try { d = t ? JSON.parse(t) : {}; } catch (e) {}
    if (!r.ok) {
      var x = ((Array.isArray(d) ? d[0] : d) || {}).error || {};
      var code = String(x.message || '').split(' ')[0];
      var err = new Error(ERR[code] || ERR[x.status] || x.message || '요청 실패 ' + r.status);
      err.code = x.status || code;
      throw err;
    }
    return d;
  }

  // ---- 로그인 (Firebase Auth REST) ----
  async function signIn(email, password) {
    var d = await call('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + C.apiKey, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, password: password, returnSecureToken: true })
    });
    store({ id: d.idToken, refresh: d.refreshToken, exp: Date.now() + d.expiresIn * 1000, uid: d.localId, email: d.email });
  }
  async function token() {
    if (!auth || !auth.refresh) throw new Error(ERR.UNAUTHENTICATED);
    if (Date.now() < auth.exp - 60000) return auth.id;
    try {
      var d = await call('https://securetoken.googleapis.com/v1/token?key=' + C.apiKey, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(auth.refresh)
      });
      store(Object.assign({}, auth, { id: d.id_token, refresh: d.refresh_token, exp: Date.now() + d.expires_in * 1000 }));
      return auth.id;
    } catch (e) { store(null); throw e; }
  }

  // ---- Firestore REST ----
  async function fs(method, path, body) {
    var h = { Authorization: 'Bearer ' + await token() };
    if (body) h['Content-Type'] = 'application/json';
    return call(F.base + path + (path.indexOf('?') < 0 ? '?' : '&') + 'key=' + C.apiKey,
      { method: method, headers: h, body: body && JSON.stringify(body) });
  }
  async function query(sq) {
    var d = await fs('POST', ':runQuery', { structuredQuery: sq });
    return d.filter(function (x) { return x.document; }).map(function (x) { return F.fromDoc(x.document); });
  }
  function time(v) { return Date.parse(v) || 0; }

  var table = function (t) { return '/' + t; };
  function guard(fn) {
    return async function (e) {
      if (e) e.preventDefault();
      $('msg').textContent = '';
      try { await fn(e); } catch (err) { $('msg').textContent = err.message; }
    };
  }
  function el(tag, text, cls) { var n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; }
  function button(text, fn, cls) { var b = el('button', text, cls); b.type = 'button'; b.onclick = guard(fn); return b; }

  async function refresh() {
    // 신고 목록 읽기는 관리자만 가능 → 권한 확인 겸용 (정렬은 색인 없이 쓰려고 브라우저에서)
    reports = (await query({ from: [{ collectionId: 'reports' }], where: F.eq('status', 'pending'), limit: 300 }))
      .sort(function (a, b) { return time(b.createdAt) - time(a.createdAt); });
    ads = await query({ from: [{ collectionId: 'ads' }], orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }], limit: 200 });
    drawList(); drawReports();
  }
  function data() {
    var f = form.elements;
    return { type: f.type.value, theme: f.theme.value, desc: f.desc.value.trim(), cta: f.cta.value.trim(), title: f.title.value.trim(), image: f.image.value.trim(), link: f.link.value.trim(), ratio: f.ratio.value.trim(),
      w: Math.round(Number(f.w.value) || 320), x: Math.round(Number(f.x.value)), y: Math.round(Number(f.y.value)),
      site: f.site.value.trim(), path: f.path.value.trim(), active: f.active.checked };
  }
  function fill(ad) {
    editing = ad ? ad.$id : null;
    form.reset();
    if (ad) Object.keys(data()).forEach(function (k) {
      var f = form.elements[k];
      if (ad[k] == null || (ad[k] === '' && (k === 'type' || k === 'theme'))) return;
      if (f.type === 'checkbox') f.checked = !!ad[k]; else f.value = ad[k];
    });
    $('formTitle').textContent = ad ? '광고 수정' : '새 광고';
    Array.prototype.forEach.call($('list').children, function (li, i) { li.classList.toggle('sel', !!ad && ads[i] === ad); });
    preview();
  }
  var TYPE_NAME = { banner: '이미지', card: '카드', overlay: '오버레이', bar: '가로 바', strip: '띠 배너' };
  function drawList() {
    var list = $('list'); list.textContent = '';
    if (!ads.length) list.appendChild(el('li', '아직 등록된 광고가 없어요.', 'empty'));
    ads.forEach(function (ad) {
      var li = el('li', '', ad.$id === editing ? 'sel' : ''), img = el('img', '', 'thumbs'), txt = el('div', '', 'li-txt'), sub = el('span');
      img.alt = ''; img.referrerPolicy = 'no-referrer';
      if (A.safeUrl(ad.image)) img.src = A.safeUrl(ad.image);
      img.onerror = function () { img.removeAttribute('src'); };
      txt.appendChild(el('b', ad.title || '(제목 없음)'));
      sub.appendChild(el('i', '', ad.active ? 'dot on' : 'dot'));
      sub.appendChild(document.createTextNode((ad.active ? '게시 중' : '중지') + ' · ' + (TYPE_NAME[ad.type] || '이미지')));
      txt.appendChild(sub);
      var del = button('', async function (e) { e.stopPropagation(); if (confirm('"' + (ad.title || '') + '" 광고를 삭제할까요?')) { await removeAd(ad.$id); await refresh(); fill(); } }, 'li-del');
      del.title = '삭제'; del.setAttribute('aria-label', '삭제');
      del.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3"/></svg>';
      li.onclick = function () { fill(ad); };
      li.appendChild(img); li.appendChild(txt); li.appendChild(del); list.appendChild(li);
    });
  }
  async function resolve(id, status) {
    await fs('PATCH', table('reports') + '/' + id + '?updateMask.fieldPaths=status&currentDocument.exists=true', { fields: F.toFields({ status: status }) });
  }
  async function removeAd(adId) {
    await fs('DELETE', table('ads') + '/' + adId);
    if (editing === adId) fill();
    // 메모리에 있는 것만이 아니라 이 광고의 대기 중 신고를 전부 정리
    var rel = await query({ from: [{ collectionId: 'reports' }], where: { compositeFilter: { op: 'AND', filters: [F.eq('adId', adId), F.eq('status', 'pending')] } }, limit: 500 });
    await Promise.all(rel.map(function (r) { return resolve(r.$id, 'deleted'); }));
  }
  function drawReports() {
    var s = $('reports'); s.textContent = ''; $('count').textContent = reports.length; $('count').toggleAttribute('data-zero', !reports.length);
    if (!reports.length) s.appendChild(el('div', '검토할 신고가 없습니다.', 'card'));
    reports.forEach(function (r) {
      var card = el('div', '', 'card report'), ad = ads.find(function (a) { return a.$id === r.adId; });
      card.appendChild(el('h2', ad ? ad.title : (r.adTitle || r.adId) + ' (삭제된 광고)'));
      if (ad && A.safeUrl(ad.image)) { var img = el('img', '', 'thumb'); img.src = A.safeUrl(ad.image); img.alt = ''; card.appendChild(img); }
      card.appendChild(el('p', '신고 사유: ' + r.reason));
      card.appendChild(el('p', new Date(r.createdAt).toLocaleString('ko-KR') + ' · ' + r.page, 'meta'));
      var act = el('div', '', 'actions');
      act.appendChild(button('광고 삭제', async function () { if (confirm('광고를 모든 방문자에게서 삭제할까요?')) { await removeAd(r.adId); await refresh(); } }, 'danger'));
      act.appendChild(button('기각 (문제 없음)', async function () { await resolve(r.$id, 'dismissed'); await refresh(); }));
      card.appendChild(act); s.appendChild(card);
    });
  }

  // ---- 커스텀 드롭다운 (기본 select / datalist 대신) ----
  var RATIOS = [['16:9', '와이드'], ['4:3', '기본'], ['1:1', '정사각'], ['3:4', '세로'], ['9:16', '세로 풀'], ['6:1', '가는 띠'], ['728:90', '리더보드'], ['320:50', '모바일 배너'], ['320:100', '모바일 큰 배너']];
  var syncs = [], openDd = null, ddCount = 0;
  addEventListener('pointerdown', function (e) { if (openDd && !openDd.host.contains(e.target)) openDd.close(); });
  function dropdown(host, trigger, items, get, pick) {
    var menu = el('ul', '', 'dd-menu'), rows = [], idx = -1, self = { host: host };
    menu.id = 'dd' + (++ddCount); menu.setAttribute('role', 'listbox'); menu.hidden = true;
    trigger.setAttribute('aria-controls', menu.id); trigger.setAttribute('aria-expanded', 'false');
    function paint(scroll) {
      var v = get();
      rows.forEach(function (li, i) { li.setAttribute('aria-selected', String(items[i].v === v)); li.classList.toggle('act', i === idx); });
      if (scroll && rows[idx]) rows[idx].scrollIntoView({ block: 'nearest' });
    }
    items.forEach(function (it, i) {
      var li = el('li', '', 'dd-opt');
      li.setAttribute('role', 'option'); li.appendChild(el('span', it.t));
      if (it.s) li.appendChild(el('small', it.s));
      li.onpointerdown = function (e) { e.preventDefault(); }; // 포커스를 트리거에 유지
      li.onpointerenter = function () { idx = i; paint(); };
      li.onclick = function () { pick(it.v); self.close(); };
      rows.push(li); menu.appendChild(li);
    });
    host.appendChild(menu);
    self.open = function () {
      if (openDd && openDd !== self) openDd.close();
      openDd = self; menu.hidden = false; host.classList.add('open'); trigger.setAttribute('aria-expanded', 'true');
      var v = get(); idx = -1;
      items.forEach(function (it, i) { if (it.v === v) idx = i; });
      paint(true);
    };
    self.close = function () { if (openDd === self) openDd = null; menu.hidden = true; host.classList.remove('open'); trigger.setAttribute('aria-expanded', 'false'); };
    self.toggle = function () { if (menu.hidden) self.open(); else self.close(); };
    self.paint = function () { paint(false); };
    trigger.addEventListener('keydown', function (e) {
      var k = e.key, n = items.length;
      if (k === 'ArrowDown' || k === 'ArrowUp') {
        e.preventDefault();
        if (menu.hidden) { self.open(); return; }
        idx = idx < 0 ? (k === 'ArrowDown' ? 0 : n - 1) : (idx + (k === 'ArrowDown' ? 1 : -1) + n) % n;
        paint(true);
      } else if (k === 'Enter' && !menu.hidden && idx >= 0) {
        e.preventDefault(); pick(items[idx].v); self.close();
      } else if (k === 'Escape' && !menu.hidden) {
        e.preventDefault(); self.close();
      } else if (k === 'Tab') self.close();
    });
    return self;
  }
  function fire(node) { node.dispatchEvent(new Event('input', { bubbles: true })); }
  function customSelect(sel, label) {
    var host = el('div', '', 'dd'), btn = el('button', '', 'dd-btn'), txt = el('span'), dd;
    var items = Array.prototype.map.call(sel.options, function (o) { return { v: o.value, t: o.textContent }; });
    btn.type = 'button'; btn.setAttribute('role', 'combobox'); btn.setAttribute('aria-haspopup', 'listbox'); btn.setAttribute('aria-label', label);
    btn.appendChild(txt);
    sel.hidden = true; sel.tabIndex = -1;
    sel.parentNode.insertBefore(host, sel); host.appendChild(btn); host.appendChild(sel); // 진짜 select 는 숨긴 채 값 저장용으로 유지
    dd = dropdown(host, btn, items, function () { return sel.value; }, function (v) { sel.value = v; fire(sel); });
    btn.onclick = function () { dd.toggle(); };
    function sync() { var o = sel.options[sel.selectedIndex]; txt.textContent = o ? o.textContent : ''; dd.paint(); }
    syncs.push(sync); sync();
  }
  function comboBox(input, list, label) { // 직접 입력도 되고 목록에서 고를 수도 있는 입력칸
    var host = el('div', '', 'dd combo'), chev = el('button', '', 'dd-chev'), dd;
    input.parentNode.insertBefore(host, input); host.appendChild(input); host.appendChild(chev);
    input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'none'); input.autocomplete = 'off';
    chev.type = 'button'; chev.tabIndex = -1; chev.setAttribute('aria-label', label + ' 목록');
    dd = dropdown(host, input, list.map(function (r) { return { v: r[0], t: r[0], s: r[1] }; }),
      function () { return input.value.trim(); }, function (v) { input.value = v; fire(input); });
    chev.onpointerdown = function (e) { e.preventDefault(); };
    chev.onclick = function () { dd.toggle(); input.focus(); };
    input.addEventListener('click', function () { if (!host.classList.contains('open')) dd.open(); });
    syncs.push(dd.paint);
  }

  // 미리보기: 실제 사이트와 같은 계산/스타일 사용
  var host = el('div', '', 'host'); $('layer').appendChild(host);
  var root = host.attachShadow({ mode: 'open' });
  function scale() { return $('wrap').clientWidth ? Math.min($('wrap').clientWidth / size[0], 640 / size[1]) : 0.5; }
  function preview() {
    var d = data(), s;
    syncs.forEach(function (f) { f(); });
    $('ox').textContent = d.x + '%'; $('oy').textContent = d.y + '%';
    s = scale();
    $('stage').style.width = size[0] + 'px'; $('stage').style.height = size[1] + 'px';
    $('stage').style.transform = 'scale(' + s + ')';
    $('stage').style.left = Math.max(0, ($('wrap').clientWidth - size[0] * s) / 2) + 'px';
    $('wrap').style.height = size[1] * s + 'px';
    root.textContent = '';
    root.appendChild(el('style', A.css + '.box{cursor:move;touch-action:none;animation:none}.box a{pointer-events:none}'));
    if (!A.safeUrl(d.image)) d.image = '';
    var box = A.makeBox(d);
    if (!d.image) { var im = box.querySelector('img'); im.onerror = null; im.removeAttribute('src'); im.alt = '이미지 주소를 입력하세요'; box.style.background = '#c9d4fb'; }
    A.place(box, d, size[0], size[1]); root.appendChild(box);
    box.onpointerdown = function (e) {
      e.preventDefault();
      var p = A.layout(d, size[0], size[1]), sx = e.clientX, sy = e.clientY;
      function move(ev) {
        var k = scale(), fx = size[0] - 16 - p.w, fy = size[1] - 16 - p.h;
        var nx = p.left - 8 + (ev.clientX - sx) / k, ny = p.top - 8 + (ev.clientY - sy) / k;
        if (fx > 0) form.elements.x.value = d.x = Math.round(Math.min(100, Math.max(0, nx / fx * 100)));
        if (fy > 0) form.elements.y.value = d.y = Math.round(Math.min(100, Math.max(0, ny / fy * 100)));
        $('ox').textContent = d.x + '%'; $('oy').textContent = d.y + '%';
        A.place(box, d, size[0], size[1]);
      }
      function up() { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); }
      addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    };
  }
  function tab(name) {
    if (openDd) openDd.close();
    $('ads').hidden = name !== 'ads'; $('reports').hidden = name !== 'reports';
    $('tabAds').classList.toggle('on', name === 'ads'); $('tabReports').classList.toggle('on', name === 'reports');
    if (name === 'ads') preview();
  }
  function device(m) { size = m ? [390, 760] : [1280, 720]; $('mobile').classList.toggle('on', m); $('pc').classList.toggle('on', !m); preview(); }
  function show() { $('login').hidden = true; $('app').hidden = false; preview(); }

  $('login').onsubmit = async function (e) {
    e.preventDefault(); $('loginMsg').textContent = '';
    try {
      await signIn($('email').value.trim(), $('pw').value);
      $('pw').value = '';
      await refresh(); show();
    } catch (err) {
      $('loginMsg').textContent = err.code === 'PERMISSION_DENIED' && auth
        ? '관리자로 등록되지 않은 계정입니다. Firestore 에 admins 컬렉션을 만들고 문서 ID 를 ' + auth.uid + ' 로 해서 문서를 추가하세요.'
        : err.message;
    }
  };
  customSelect(form.elements.theme, '테마');
  comboBox(form.elements.ratio, RATIOS, '비율');
  form.oninput = preview;
  form.onsubmit = guard(async function () {
    var d = data();
    if (!A.safeUrl(d.image) || !A.safeUrl(d.link)) throw new Error('이미지/이동 주소는 https:// 로 시작해야 합니다.');
    if (editing) {
      var mask = Object.keys(d).map(function (k) { return 'updateMask.fieldPaths=' + k; }).join('&');
      await fs('PATCH', table('ads') + '/' + editing + '?' + mask + '&currentDocument.exists=true', { fields: F.toFields(d) });
    } else {
      d.createdAt = new Date();
      await fs('POST', table('ads'), { fields: F.toFields(d) });
    }
    await refresh(); fill();
  });
  $('newAd').onclick = function () { fill(); };
  $('tabAds').onclick = function () { tab('ads'); };
  $('tabReports').onclick = guard(async function () { tab('reports'); await refresh(); });
  $('logout').onclick = function () { store(null); location.reload(); };
  $('pc').onclick = function () { device(false); };
  $('mobile').onclick = function () { device(true); };
  $('loadSite').onclick = guard(function () {
    var v = $('siteUrl').value.trim(), u = v && A.safeUrl(v);
    if (v && (!u || new URL(u).origin === location.origin)) throw new Error('다른 도메인의 https 주소만 불러올 수 있습니다.');
    $('frame').hidden = !u; $('fake').hidden = !!u; $('frame').src = u || 'about:blank';
  });
  addEventListener('resize', function () { if (!$('app').hidden) preview(); });
  if (auth) refresh().then(show).catch(function () {});
})();
