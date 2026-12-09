(function () {
  'use strict';
  var A = window.AdSys, C = A.cfg, F = A.fs, $ = function (id) { return document.getElementById(id); };
  var ads = [], reports = [], editing = null, size = [1280, 720], form = $('form'), globalOn = true, filter = 'all';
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

  function guard(fn) {
    return async function (e) {
      if (e && e.preventDefault) e.preventDefault();
      $('msg').textContent = '';
      try { await fn(e); } catch (err) { $('msg').textContent = err.message; }
    };
  }
  function el(tag, text, cls) { var n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; }
  function button(text, fn, cls) { var b = el('button', text, cls); b.type = 'button'; b.onclick = guard(fn); return b; }
  var toastTimer = 0;
  function toast(text) {
    var t = $('toast') || document.body.appendChild(Object.assign(el('div', '', 'toast'), { id: 'toast' }));
    t.textContent = text; t.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('on'); }, 1800);
  }

  // ---- 데이터 ----
  async function loadGlobal() {
    try {
      var d = await fs('GET', '/config/global');
      globalOn = !(d.fields && d.fields.enabled && d.fields.enabled.booleanValue === false);
    } catch (e) {
      if (e.code === 'NOT_FOUND') globalOn = true;
      else if (e.code === 'PERMISSION_DENIED') { // 예전 firestore.rules 가 아직 게시된 상태
        globalOn = true;
        setTimeout(function () { $('msg').textContent = 'Firebase 에 예전 규칙이 게시돼 있습니다. 저장소의 firestore.rules 를 Firestore → 규칙 탭에 붙여넣고 게시해야 전체 광고 스위치와 새 형식 저장이 동작합니다.'; });
      } else throw e;
    }
  }
  async function refresh() {
    // 신고 목록 읽기는 관리자만 가능 → 권한 확인 겸용 (정렬은 색인 없이 쓰려고 브라우저에서)
    reports = (await query({ from: [{ collectionId: 'reports' }], where: F.eq('status', 'pending'), limit: 300 }))
      .sort(function (a, b) { return time(b.createdAt) - time(a.createdAt); });
    ads = await query({ from: [{ collectionId: 'ads' }], orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }], limit: 300 });
    await loadGlobal();
    drawAll();
  }
  function drawAll() { drawMaster(); drawStats(); drawList(); drawReports(); drawSugg(); }

  var NUM = { w: [80, 1200, 320], x: [0, 100, 100], y: [0, 100, 100], radius: [0, 32, 8], delay: [0, 60, 0], closeDelay: [0, 30, 0], hideHours: [0, 720, 0] };
  function num(k) {
    var v = Number(form.elements[k].value), r = NUM[k];
    return form.elements[k].value === '' || !isFinite(v) ? r[2] : Math.round(Math.min(r[1], Math.max(r[0], v)));
  }
  function data() {
    var f = form.elements, d = {
      type: f.type.value || 'banner', theme: f.theme.value, title: f.title.value.trim(), desc: f.desc.value.trim(), cta: f.cta.value.trim(),
      image: f.image.value.trim(), link: f.link.value.trim(), ratio: f.ratio.value.trim().replace(/\s+/g, '') || 'auto',
      sites: A.entries(f.sites.value).join('\n'), exclude: A.entries(f.exclude.value).join('\n'),
      device: f.device.value, start: f.start.value, end: f.end.value,
      shadow: f.shadow.value, border: f.border.checked, bg: f.bg.value.trim(), fg: f.fg.value.trim(), btn: f.btn.value.trim(),
      font: f.font.value, label: f.label.value.trim() || '광고', anim: f.anim.value, active: f.active.checked
    };
    Object.keys(NUM).forEach(function (k) { d[k] = num(k); });
    return d;
  }
  function legacySites(ad) { return A.siteList(ad).join('\n'); }
  function fill(ad, dup) {
    editing = ad && !dup ? ad.$id : null;
    form.reset();
    form.elements.sites.value = ''; form.elements.exclude.value = ''; // hidden 입력은 reset 으로 안 지워짐
    if (ad) {
      var src = Object.assign({}, ad, { sites: legacySites(ad) });
      Object.keys(data()).forEach(function (k) {
        var f = form.elements[k];
        if (src[k] == null || (src[k] === '' && /^(type|theme|ratio|device|shadow|font|anim|label)$/.test(k))) return;
        if (f.type === 'checkbox') f.checked = !!src[k]; else f.value = src[k];
      });
      if (dup) { form.elements.title.value = (ad.title || '') + ' 복사본'; form.elements.active.checked = false; }
    }
    $('formTitle').textContent = dup ? '새 광고 (복제)' : ad ? '광고 수정' : '새 광고';
    $('dup').hidden = !editing;
    drawList(); drawSugg(); preview();
    if (innerWidth < 1100 && ad) form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ---- 상단: 전체 스위치, 통계 ----
  function drawMaster() {
    $('master').checked = globalOn;
    $('masterTxt').textContent = globalOn ? '전체 광고 켜짐' : '전체 광고 꺼짐';
    $('off').hidden = globalOn;
    document.body.classList.toggle('alloff', !globalOn);
  }
  function drawStats() {
    var on = ads.filter(function (a) { return a.active; }).length, sites = {};
    ads.forEach(function (a) { if (a.active) A.siteList(a).forEach(function (s) { sites[s.toLowerCase()] = 1; }); });
    $('sAll').textContent = ads.length; $('sOn').textContent = on; $('sOff').textContent = ads.length - on;
    $('sSites').textContent = Object.keys(sites).length || (on ? '전체' : 0);
    $('sRep').textContent = reports.length;
  }

  // ---- 목록 ----
  var TYPE_NAME = { banner: '이미지', card: '카드', overlay: '오버레이', bar: '가로 바', strip: '띠 배너', popup: '팝업', full: '전면', text: '텍스트', video: '동영상' };
  function visible() {
    var q = $('q').value.trim().toLowerCase();
    return ads.filter(function (a) {
      if (filter === 'on' && !a.active) return false;
      if (filter === 'off' && a.active) return false;
      return !q || ((a.title || '') + ' ' + A.siteList(a).join(' ') + ' ' + (TYPE_NAME[a.type] || '')).toLowerCase().indexOf(q) >= 0;
    });
  }
  async function setActive(ids, on) {
    await Promise.all(ids.map(function (id) {
      return fs('PATCH', '/ads/' + id + '?updateMask.fieldPaths=active&currentDocument.exists=true', { fields: F.toFields({ active: on }) });
    }));
    ads.forEach(function (a) { if (ids.indexOf(a.$id) >= 0) a.active = on; });
    if (editing && ids.indexOf(editing) >= 0) form.elements.active.checked = on;
    drawStats(); drawList(); drawSugg();
  }
  function drawList() {
    var list = $('list'), rows = visible(), rep = {};
    reports.forEach(function (r) { rep[r.adId] = (rep[r.adId] || 0) + 1; });
    list.textContent = '';
    if (!rows.length) list.appendChild(el('li', ads.length ? '조건에 맞는 광고가 없습니다.' : '아직 등록된 광고가 없습니다.', 'empty'));
    rows.forEach(function (ad) {
      var li = el('li', '', (ad.$id === editing ? 'sel ' : '') + (ad.active ? '' : 'paused')), th = el('div', '', 'th'), txt = el('div', '', 'li-txt');
      var src = A.safeUrl(ad.image);
      if (ad.type === 'text' || !src) th.textContent = ad.type === 'text' ? 'Aa' : '';
      else if (ad.type === 'video') th.textContent = '▶';
      else { var img = el('img'); img.alt = ''; img.referrerPolicy = 'no-referrer'; img.src = src; img.onerror = function () { img.remove(); }; th.appendChild(img); }
      txt.appendChild(el('b', ad.title || '(제목 없음)'));
      var s = A.siteList(ad);
      txt.appendChild(el('span', (TYPE_NAME[ad.type] || '이미지') + ' · ' + (s.length ? s[0] + (s.length > 1 ? ' 외 ' + (s.length - 1) : '') : '모든 사이트')));
      li.appendChild(th); li.appendChild(txt);
      if (rep[ad.$id]) { var b = el('b', String(rep[ad.$id]), 'badge'); b.title = '신고 대기'; li.appendChild(b); }
      var sw = el('label', '', 'switch mini'), cb = el('input'), sp = el('span');
      cb.type = 'checkbox'; cb.checked = !!ad.active; cb.setAttribute('aria-label', '게시');
      sw.title = ad.active ? '게시 중 (누르면 중지)' : '중지됨 (누르면 게시)';
      sw.onclick = function (e) { e.stopPropagation(); };
      cb.onchange = guard(async function () { await setActive([ad.$id], cb.checked); });
      sw.appendChild(cb); sw.appendChild(sp); li.appendChild(sw);
      var del = button('', async function (e) { e.stopPropagation(); if (confirm('"' + (ad.title || '') + '" 광고를 삭제할까요?')) { await removeAd(ad.$id); await refresh(); if (!editing) fill(); } }, 'li-del');
      del.title = '삭제'; del.setAttribute('aria-label', '삭제');
      del.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3"/></svg>';
      li.onclick = function () { fill(ad); };
      li.appendChild(del); list.appendChild(li);
    });
  }
  async function resolve(id, status) {
    await fs('PATCH', '/reports/' + id + '?updateMask.fieldPaths=status&currentDocument.exists=true', { fields: F.toFields({ status: status }) });
  }
  async function removeAd(adId) {
    await fs('DELETE', '/ads/' + adId);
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
      if (ad && A.safeUrl(ad.image) && ad.type !== 'video') { var img = el('img', '', 'thumb'); img.src = A.safeUrl(ad.image); img.alt = ''; img.referrerPolicy = 'no-referrer'; card.appendChild(img); }
      card.appendChild(el('p', '신고 사유: ' + r.reason));
      card.appendChild(el('p', new Date(r.createdAt).toLocaleString('ko-KR') + ' · ' + r.page, 'meta'));
      var act = el('div', '', 'actions');
      if (ad && ad.active) act.appendChild(button('광고 중지', async function () { await setActive([ad.$id], false); await resolve(r.$id, 'dismissed'); await refresh(); }));
      act.appendChild(button('광고 삭제', async function () { if (confirm('광고를 모든 방문자에게서 삭제할까요?')) { await removeAd(r.adId); await refresh(); } }, 'danger'));
      act.appendChild(button('기각', async function () { await resolve(r.$id, 'dismissed'); await refresh(); }));
      card.appendChild(act); s.appendChild(card);
    });
  }

  // ---- 커스텀 드롭다운 (기본 select / datalist 대신) ----
  var RATIOS = [['auto', '원본 비율'], ['16:9', '와이드'], ['4:3', '기본'], ['1:1', '정사각'], ['4:5', '세로'], ['9:16', '세로 풀'], ['6:1', '가는 띠'], ['728:90', '리더보드'], ['300:250', '중간 사각형'], ['160:600', '세로 사이드'], ['320:50', '모바일 배너'], ['320:100', '모바일 큰 배너']];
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
  function customSelect(sel) {
    var host = el('div', '', 'dd'), btn = el('button', '', 'dd-btn'), txt = el('span'), dd;
    var items = Array.prototype.map.call(sel.options, function (o) { return { v: o.value, t: o.textContent }; });
    btn.type = 'button'; btn.setAttribute('role', 'combobox'); btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-label', sel.closest('.lab').querySelector('span').textContent);
    btn.appendChild(txt);
    sel.hidden = true; sel.tabIndex = -1;
    sel.parentNode.insertBefore(host, sel); host.appendChild(btn); host.appendChild(sel); // 진짜 select 는 숨긴 채 값 저장용으로 유지
    dd = dropdown(host, btn, items, function () { return sel.value; }, function (v) { sel.value = v; fire(sel); });
    btn.onclick = function () { dd.toggle(); };
    function sync() { var o = sel.options[sel.selectedIndex]; txt.textContent = o ? o.textContent : ''; dd.paint(); }
    syncs.push(sync); sync();
  }
  function comboBox(input, list, label, show) { // 직접 입력도 되고 목록에서 고를 수도 있는 입력칸
    var host = el('div', '', 'dd combo'), chev = el('button', '', 'dd-chev'), dd;
    input.parentNode.insertBefore(host, input); host.appendChild(input); host.appendChild(chev);
    input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'none'); input.autocomplete = 'off';
    chev.type = 'button'; chev.tabIndex = -1; chev.setAttribute('aria-label', label + ' 목록');
    dd = dropdown(host, input, list.map(function (r) { return { v: r[0], t: show ? show(r[0]) : r[0], s: r[1] }; }),
      function () { return input.value.trim(); }, function (v) { input.value = v; fire(input); });
    chev.onpointerdown = function (e) { e.preventDefault(); };
    chev.onclick = function () { dd.toggle(); input.focus(); };
    input.addEventListener('click', function () { if (!host.classList.contains('open')) dd.open(); });
    syncs.push(dd.paint);
  }

  // ---- 형식 선택 ----
  var FMTS = [
    ['banner', '이미지', '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m3 16 5-5 4 4 3-3 6 6"/>', '이미지 한 장. 원하는 위치에 떠 있습니다.'],
    ['card', '카드', '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 13h16M8 17h8"/>', '이미지 아래에 제목, 설명, 버튼.'],
    ['overlay', '오버레이', '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 14h18M7 17h6"/>', '이미지 위에 글자와 버튼을 겹칩니다.'],
    ['bar', '가로 바', '<rect x="2" y="8" width="20" height="8" rx="2"/><path d="M6 12h.01M10 12h6"/>', '작은 썸네일 + 한 줄 글. 화면을 적게 가립니다.'],
    ['strip', '띠 배너', '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 16h18"/>', '화면 맨 위나 맨 아래에 가로로 꽉 차게 붙습니다.'],
    ['popup', '팝업', '<rect x="2" y="3" width="20" height="18" rx="2" stroke-dasharray="2 2"/><rect x="7" y="7" width="10" height="10" rx="1"/>', '화면 가운데에 배경을 어둡게 하고 띄웁니다. 방문 시 한 번.'],
    ['full', '전면', '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>', '화면 전체를 덮습니다. 닫기 대기와 함께 쓰는 걸 권장합니다.'],
    ['text', '텍스트', '<path d="M5 7h14M5 12h10M5 17h7"/>', '이미지 없이 글과 버튼만. 가장 가볍습니다.'],
    ['video', '동영상', '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/>', 'mp4 주소를 넣으면 소리 없이 자동 반복 재생합니다.']
  ];
  (function () {
    var box = $('fmts');
    FMTS.forEach(function (f, i) {
      var lab = el('label', '', 'fmt'), r = el('input');
      r.type = 'radio'; r.name = 'type'; r.value = f[0]; if (!i) { r.checked = true; r.defaultChecked = true; }
      lab.appendChild(r);
      lab.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + f[2] + '</svg>');
      lab.appendChild(el('span', f[1])); box.appendChild(lab);
    });
  })();

  // ---- 사이트 칩 입력 ----
  function normSite(v) {
    v = String(v || '').trim().replace(/^https?:\/\//i, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
    var i = v.indexOf('/');
    return i < 0 ? v.toLowerCase() : v.slice(0, i).toLowerCase() + v.slice(i);
  }
  var chipSets = {};
  Array.prototype.forEach.call(document.querySelectorAll('.chips'), function (box) {
    var name = box.dataset.for, hidden = form.elements[name], input = el('input');
    input.placeholder = box.dataset.ph; input.autocomplete = 'off'; input.setAttribute('aria-label', name === 'sites' ? '표시할 사이트 추가' : '제외할 사이트 추가');
    function vals() { return A.entries(hidden.value); }
    function set(arr) {
      var seen = {}; hidden.value = arr.filter(function (v) { var k = v.toLowerCase(); if (seen[k]) return false; seen[k] = 1; return true; }).join('\n');
      render(); preview(); drawSugg();
    }
    function add(v) {
      var parts = String(v).split(/[\s,]+/).map(normSite).filter(Boolean);
      if (parts.length) set(vals().concat(parts));
    }
    function render() {
      Array.prototype.slice.call(box.querySelectorAll('.chip')).forEach(function (c) { c.remove(); });
      vals().forEach(function (v, i) {
        var c = el('span', '', 'chip'), x = el('button', '×');
        c.appendChild(el('span', v)); x.type = 'button'; x.setAttribute('aria-label', v + ' 빼기');
        x.onclick = function (e) { e.stopPropagation(); var a = vals(); a.splice(i, 1); set(a); };
        c.appendChild(x); box.insertBefore(c, input);
      });
      input.placeholder = vals().length ? '' : box.dataset.ph;
    }
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ',' || (e.key === ' ' && input.value.trim())) { e.preventDefault(); add(input.value); input.value = ''; }
      else if (e.key === 'Backspace' && !input.value && vals().length) { var a = vals(); a.pop(); set(a); }
    });
    input.addEventListener('blur', function () { if (input.value.trim()) { add(input.value); input.value = ''; } });
    input.addEventListener('paste', function () { setTimeout(function () { if (/[\s,]/.test(input.value)) { add(input.value); input.value = ''; } }); });
    box.onclick = function () { input.focus(); };
    box.appendChild(input);
    chipSets[name] = { add: add };
    syncs.push(render);
  });
  function drawSugg() { // 다른 광고에서 쓴 사이트를 바로 고를 수 있게
    var have = {}, all = {}, box = $('sugg');
    A.entries(form.elements.sites.value).forEach(function (s) { have[s.toLowerCase()] = 1; });
    ads.forEach(function (a) { A.siteList(a).forEach(function (s) { if (!have[s.toLowerCase()]) all[s] = 1; }); });
    box.textContent = '';
    var keys = Object.keys(all).sort();
    if (!keys.length) return;
    box.appendChild(el('small', '다른 광고에서 쓴 사이트'));
    keys.slice(0, 20).forEach(function (s) {
      var b = el('button', '+ ' + s, 'sg'); b.type = 'button';
      b.onclick = function () { chipSets.sites.add(s); };
      box.appendChild(b);
    });
  }

  // ---- 색상 입력 ----
  function isHex(c) { return /^#[0-9a-fA-F]{6}$/.test(c || ''); }
  Array.prototype.forEach.call(document.querySelectorAll('.color'), function (box) {
    var pick = box.querySelector('[type=color]'), txt = form.elements[pick.dataset.for], def = pick.value;
    pick.addEventListener('input', function () { txt.value = pick.value; });
    txt.addEventListener('input', function () { var v = txt.value.trim(); if (!v.startsWith('#') && /^[0-9a-f]{6}$/i.test(v)) txt.value = v = '#' + v; if (isHex(v)) pick.value = v; });
    syncs.push(function () { pick.value = isHex(txt.value) ? txt.value : def; box.classList.toggle('set', isHex(txt.value)); });
  });

  // ---- 원본 비율 ----
  function gcd(a, b) { return b ? gcd(b, a % b) : a; }
  var nat = null; // [url, w, h]
  function showNat(url, w, h) {
    nat = [url, w, h];
    var g = gcd(w, h), auto = form.elements.ratio.value.trim() === 'auto';
    $('nat').textContent = '원본 ' + w + ' × ' + h + ' (' + w / g + ':' + h / g + ')' + (auto ? ' · 자동으로 맞춰집니다' : '');
    $('useNat').hidden = false;
  }

  // ---- 미리보기: 실제 사이트와 같은 계산/스타일 사용 ----
  var host = el('div', '', 'host'); $('layer').appendChild(host);
  var root = host.attachShadow({ mode: 'open' });
  function scale() { return $('wrap').clientWidth ? Math.min($('wrap').clientWidth / size[0], 600 / size[1]) : 0.5; }
  function toggleFields(t) {
    Array.prototype.forEach.call(form.querySelectorAll('[data-show],[data-hide]'), function (n) {
      var s = n.dataset.show, h = n.dataset.hide;
      n.hidden = (s && s.split(' ').indexOf(t) < 0) || (h && h.split(' ').indexOf(t) >= 0);
    });
    $('imgLabel').textContent = t === 'video' ? '동영상 주소 (mp4, webm)' : '이미지 주소';
    form.elements.image.placeholder = t === 'video' ? 'https://…/video.mp4' : 'https://…/image.jpg';
    $('fmtHint').textContent = (FMTS.find(function (f) { return f[0] === t; }) || FMTS[0])[3];
  }
  function preview() {
    var d = data(), s;
    syncs.forEach(function (f) { f(); });
    toggleFields(d.type);
    $('ox').textContent = d.x + '%'; $('oy').textContent = d.y + '%'; $('or').textContent = d.radius + 'px';
    if (!nat || nat[0] !== d.image) { nat = null; $('useNat').hidden = true; $('nat').textContent = "비율 '자동'은 이미지 원본 비율에 맞춥니다."; }
    else showNat(nat[0], nat[1], nat[2]);
    s = scale();
    $('stage').style.width = size[0] + 'px'; $('stage').style.height = size[1] + 'px';
    $('stage').style.transform = 'scale(' + s + ')';
    $('stage').style.left = Math.max(0, ($('wrap').clientWidth - size[0] * s) / 2) + 'px';
    $('wrap').style.height = size[1] * s + 'px';
    root.textContent = '';
    root.appendChild(el('style', A.css + '.box{cursor:move;touch-action:none;animation:none!important}.box a{pointer-events:none}.box.full,.box.popup{cursor:default}'));
    if (!A.safeUrl(d.image)) d.image = '';
    var box = A.makeBox(d, null, null, { preview: true });
    box._onmedia = function (w, h) { if (w && h && d.image) showNat(d.image, w, h); };
    A.place(box, d, size[0], size[1]); root.appendChild(box);
    if (d.type === 'full' || d.type === 'popup') return; // 위치 고정 형식은 끌기 없음
    box.onpointerdown = function (e) {
      e.preventDefault();
      var p = A.layout(d, size[0], size[1]), sx = e.clientX, sy = e.clientY;
      function move(ev) {
        var k = scale(), fx = size[0] - 24 - p.w, fy = size[1] - 24 - p.h;
        var nx = p.left - 12 + (ev.clientX - sx) / k, ny = p.top - 12 + (ev.clientY - sy) / k;
        if (d.type === 'strip') ny = p.top + (ev.clientY - sy) / k < size[1] / 2 - p.h / 2 ? 0 : fy;
        if (fx > 0 && d.type !== 'strip') form.elements.x.value = d.x = Math.round(Math.min(100, Math.max(0, nx / fx * 100)));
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

  // ---- 이벤트 ----
  $('login').onsubmit = async function (e) {
    e.preventDefault(); $('loginMsg').textContent = '';
    try {
      await signIn($('email').value.trim(), $('pw').value);
      $('pw').value = '';
      await refresh(); show();
    } catch (err) {
      var msg = err.message;
      if (err.code === 'PERMISSION_DENIED' && auth) {
        var isAdmin = false;
        try { await fs('GET', '/admins/' + auth.uid); isAdmin = true; } catch (e) {}
        msg = isAdmin
          ? '관리자 등록은 확인됐지만 Firestore 규칙이 거부했습니다. 저장소의 firestore.rules 를 Firestore → 규칙 탭에 붙여넣고 게시하세요.'
          : '관리자로 등록되지 않은 계정입니다. Firestore 에 admins 컬렉션을 만들고 문서 ID 를 ' + auth.uid + ' 로 해서 문서를 추가하세요.';
      }
      $('loginMsg').textContent = msg;
    }
  };
  Array.prototype.forEach.call(form.querySelectorAll('select'), function (s) { customSelect(s); });
  comboBox(form.elements.ratio, RATIOS, '비율', function (v) { return v === 'auto' ? '자동' : v; });
  form.elements.ratio.addEventListener('blur', function () { if (!form.elements.ratio.value.trim()) { form.elements.ratio.value = 'auto'; preview(); } });
  form.oninput = preview;
  form.onchange = preview;
  form.onsubmit = guard(async function () {
    var d = data();
    if (!d.title) throw new Error('제목을 입력하세요.');
    if (d.type !== 'text' && !A.safeUrl(d.image)) throw new Error((d.type === 'video' ? '동영상' : '이미지') + ' 주소는 https:// 로 시작해야 합니다.');
    if (d.image && !A.safeUrl(d.image)) throw new Error('이미지 주소는 https:// 로 시작해야 합니다.');
    if (!A.safeUrl(d.link)) throw new Error('이동 주소는 https:// 로 시작해야 합니다.');
    if (d.ratio !== 'auto' && !/^\d+(\.\d+)?[:\/]\d+(\.\d+)?$/.test(d.ratio)) throw new Error("비율은 16:9 처럼 입력하거나 '자동'(auto)으로 두세요.");
    if (d.start && d.end && d.end < d.start) throw new Error('종료일이 시작일보다 빠릅니다.');
    ['bg', 'fg', 'btn'].forEach(function (k) { if (d[k] && !isHex(d[k])) throw new Error('색상은 #1a2b3c 형식으로 입력하세요.'); });
    var id;
    if (editing) {
      // site/path 는 예전 형식 필드 → 마스크에만 넣고 값은 안 보내서 삭제
      var mask = Object.keys(d).concat(['site', 'path']).map(function (k) { return 'updateMask.fieldPaths=' + k; }).join('&');
      await fs('PATCH', '/ads/' + editing + '?' + mask + '&currentDocument.exists=true', { fields: F.toFields(d) });
      id = editing;
    } else {
      d.createdAt = new Date();
      var res = await fs('POST', '/ads', { fields: F.toFields(d) });
      id = String(res.name || '').split('/').pop();
    }
    await refresh();
    fill(ads.find(function (a) { return a.$id === id; }));
    toast('저장했습니다');
  });
  $('dup').onclick = function () { var ad = ads.find(function (a) { return a.$id === editing; }); if (ad) fill(ad, true); };
  $('useNat').onclick = function () { if (nat) { var g = gcd(nat[1], nat[2]); form.elements.ratio.value = nat[1] / g + ':' + nat[2] / g; preview(); } };
  $('newAd').onclick = function () { fill(); form.elements.title.focus(); };
  $('q').oninput = drawList;
  Array.prototype.forEach.call($('filt').children, function (b) {
    b.onclick = function () { filter = b.dataset.f; Array.prototype.forEach.call($('filt').children, function (x) { x.classList.toggle('on', x === b); }); drawList(); };
  });
  $('allOn').onclick = guard(async function () {
    var ids = visible().filter(function (a) { return !a.active; }).map(function (a) { return a.$id; });
    if (!ids.length) return toast('게시할 광고가 없습니다');
    if (confirm('목록에 보이는 광고 ' + ids.length + '개를 게시할까요?')) { await setActive(ids, true); toast(ids.length + '개 게시'); }
  });
  $('allOff').onclick = guard(async function () {
    var ids = visible().filter(function (a) { return a.active; }).map(function (a) { return a.$id; });
    if (!ids.length) return toast('중지할 광고가 없습니다');
    if (confirm('목록에 보이는 광고 ' + ids.length + '개를 중지할까요?')) { await setActive(ids, false); toast(ids.length + '개 중지'); }
  });
  $('master').onchange = guard(async function () {
    var on = $('master').checked;
    if (!on && !confirm('모든 사이트에서 광고를 끌까요? 개별 광고 설정은 그대로 남습니다.')) { $('master').checked = true; return; }
    try {
      await fs('PATCH', '/config/global?updateMask.fieldPaths=enabled', { fields: F.toFields({ enabled: on }) });
      globalOn = on; drawMaster(); toast(on ? '전체 광고를 켰습니다' : '전체 광고를 껐습니다');
    } catch (e) { $('master').checked = globalOn; throw e; }
  });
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
