/* Phoenix Solutions admin dashboard: plain JS, no build step. */
(function () {
  'use strict';

  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  var view = $('#view');
  var CAT = { ev: 'EV Charging', solar: 'Solar & Battery', smart: 'Smart Home', maint: 'Compliance' };
  var STATUS = ['new', 'replied', 'closed'];

  function esc(t) {
    return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }
  function when(iso) {
    if (!iso) return '';
    var d = new Date(iso), now = new Date();
    var diff = (now - d) / 1000;
    if (diff < 60) return 'just now';
    if (diff < 3600) return Math.floor(diff / 60) + ' min ago';
    if (diff < 86400 && d.getDate() === now.getDate()) return 'today ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' }) +
      ', ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }
  function num(n) { return Number(n || 0).toLocaleString('en-GB'); }

  function api(path, opts) {
    opts = opts || {};
    var headers = { 'X-Admin': '1' };
    var body = opts.body;
    if (body && !(body instanceof FormData)) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
    return fetch('/api/admin/' + path, { method: opts.method || 'GET', headers: headers, body: body, credentials: 'same-origin' })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) {
          if (r.status === 401 && ['login', 'reset', 'reset-code'].indexOf(path) === -1) { showLogin(); throw new Error('signed out'); }
          if (!r.ok || d.ok === false) throw new Error(d.error || ('Request failed (' + r.status + ')'));
          return d;
        });
      });
  }

  // ---------------------------------------------------------------- sign in
  var resetEmail = '';
  var me = null;
  function showForm(id) {
    ['f-login', 'f-reset', 'f-newpass'].forEach(function (f) { $('#' + f).hidden = f !== id; });
    loginError('');
    var first = $('#' + id + ' input'); if (first) setTimeout(function () { first.focus(); }, 30);
  }
  function showLogin() {
    $('#app').hidden = true; $('#login').hidden = false;
    showForm('f-login');
  }
  function loginError(msg) { var e = $('#login-err'); e.textContent = msg || ''; e.hidden = !msg; }
  $$('[data-go]').forEach(function (b) {
    b.addEventListener('click', function () {
      var go = b.getAttribute('data-go');
      if (go === 'reset') { $('#rs-email').value = $('#li-email').value; showForm('f-reset'); } else showForm('f-login');
    });
  });
  function busy(form, on) { var b = $('button[type=submit]', form); if (b) b.disabled = on; }

  $('#f-login').addEventListener('submit', function (e) {
    e.preventDefault(); var f = e.target; busy(f, true);
    api('login', { method: 'POST', body: { email: $('#li-email').value.trim(), password: $('#li-pass').value } })
      .then(function () { $('#li-pass').value = ''; start(); })
      .catch(function (err) { loginError(err.message); }).then(function () { busy(f, false); });
  });
  $('#f-reset').addEventListener('submit', function (e) {
    e.preventDefault(); var f = e.target; busy(f, true);
    resetEmail = $('#rs-email').value.trim();
    api('reset-code', { method: 'POST', body: { email: resetEmail } })
      .then(function () { $('#np-code').value = ''; $('#np-pass').value = ''; showForm('f-newpass'); })
      .catch(function (err) { loginError(err.message); }).then(function () { busy(f, false); });
  });
  $('#f-newpass').addEventListener('submit', function (e) {
    e.preventDefault(); var f = e.target; busy(f, true);
    api('reset', { method: 'POST', body: { email: resetEmail, code: $('#np-code').value, password: $('#np-pass').value } })
      .then(function () { $('#np-pass').value = ''; toast('Password saved'); start(); })
      .catch(function (err) { loginError(err.message); }).then(function () { busy(f, false); });
  });
  $('#logout').addEventListener('click', function () {
    api('logout', { method: 'POST' }).catch(function () {}).then(showLogin);
  });

  function start() {
    api('me').then(function (d) {
      me = d;
      $('#who').textContent = (d.name || d.email) + (d.role === 'owner' ? ' · owner' : '');
      $('#login').hidden = true; $('#app').hidden = false;
      route();
    }).catch(function () {});
  }

  // ---------------------------------------------------------------- router
  function route() {
    if ($('#app').hidden) return;
    var h = location.hash.replace(/^#\/?/, '');
    var parts = h.split('/');
    var page = parts[0] || 'overview';
    $$('.side nav a').forEach(function (a) { a.classList.toggle('active', a.getAttribute('data-nav') === page); });
    view.innerHTML = '<p class="muted">Loading…</p>';
    refreshBadge();
    if (page === 'enquiries' && parts[1]) return enquiryDetail(parts[1]);
    if (page === 'enquiries') return enquiries();
    if (page === 'gallery') return gallery();
    if (page === 'analytics') return analytics();
    if (page === 'team') return team();
    if (page === 'backups') return backups(parts[1]);
    return overview();
  }
  window.addEventListener('hashchange', route);

  function refreshBadge() {
    api('overview').then(function (d) {
      var b = $('#nav-new'); b.textContent = d.enquiries.new; b.hidden = !d.enquiries.new;
    }).catch(function () {});
  }
  function failed(err) { view.innerHTML = '<div class="notice">Something went wrong: ' + esc(err.message) + '</div>'; }

  // ---------------------------------------------------------------- overview
  function overview() {
    api('overview').then(function (d) {
      var e = d.enquiries;
      view.innerHTML =
        '<div class="page-head"><div><span class="eyebrow">Dashboard</span><h1>Overview</h1><p>Website enquiries, gallery and visitors at a glance.</p></div></div>' +
        '<div class="kpis">' +
          '<a class="kpi hot" href="#/enquiries"><span>New enquiries</span><strong>' + num(e.new) + '</strong><small>waiting for a reply</small></a>' +
          '<a class="kpi" href="#/enquiries"><span>Last 7 days</span><strong>' + num(e.week) + '</strong><small>enquiries received</small></a>' +
          '<a class="kpi" href="#/enquiries"><span>Last 30 days</span><strong>' + num(e.month) + '</strong><small>' + num(e.total) + ' all time</small></a>' +
          '<a class="kpi" href="#/gallery"><span>Gallery</span><strong>' + num(d.gallery.visible) + '</strong><small>photos on the website</small></a>' +
        '</div>' +
        '<div class="grid2">' +
          '<div class="card"><h2>Latest enquiries</h2>' + latestList(d.latest) + '</div>' +
          '<div class="card" id="ov-ga"><h2>Website visitors</h2><p class="muted">Loading…</p></div>' +
        '</div>';
      api('analytics').then(function (g) {
        var box = $('#ov-ga'); if (!box) return;
        if (!g.connected) { box.innerHTML = '<h2>Website visitors</h2>' + gaNotice(g.reason); return; }
        var s = g.summary;
        box.innerHTML = '<h2>Website visitors <span class="muted">last 28 days</span></h2>' +
          '<div class="kpis" style="grid-template-columns:1fr 1fr;margin-bottom:10px">' +
            kpi('Visitors', s.users) + kpi('Page views', s.views) +
          '</div>' + bars(g.daily) + '<p style="margin-top:12px"><a class="link" href="#/analytics">Full summary →</a></p>';
      }).catch(function () {});
    }).catch(failed);
  }
  function latestList(items) {
    if (!items.length) return '<p class="empty">No enquiries yet. New quote form submissions will appear here.</p>';
    return '<div class="list">' + items.map(function (it) {
      return '<a class="row' + (it.status === 'new' ? ' unread' : '') + '" style="grid-template-columns:1fr auto" href="#/enquiries/' + it.id + '">' +
        '<div><div class="name">' + esc(it.name) + '</div><div class="sub">' + esc(it.services || 'No service picked') + (it.postcode ? ' · ' + esc(it.postcode) : '') + '</div></div>' +
        '<div class="sub">' + esc(when(it.created_at)) + '</div></a>';
    }).join('') + '</div><p style="margin-top:12px"><a class="link" href="#/enquiries">All enquiries →</a></p>';
  }

  // ---------------------------------------------------------------- enquiries
  var enqState = { status: '', q: '', page: 1 };
  function enquiries() {
    var qs = '?page=' + enqState.page + (enqState.status ? '&status=' + enqState.status : '') + (enqState.q ? '&q=' + encodeURIComponent(enqState.q) : '');
    api('enquiries' + qs).then(function (d) {
      var c = d.counts || {};
      var all = (c.new || 0) + (c.replied || 0) + (c.closed || 0);
      view.innerHTML =
        '<div class="page-head"><div><span class="eyebrow">Quote form</span><h1>Enquiries</h1><p>Every quote form sent from the website. Each one is also emailed to you.</p></div>' +
          '<a class="btn btn-ghost" href="/api/admin/enquiries/export" download>Download spreadsheet (CSV)</a></div>' +
        '<div class="toolbar">' +
          '<div class="tabs">' +
            tab('', 'All', all) + tab('new', 'New', c.new) + tab('replied', 'Replied', c.replied) + tab('closed', 'Closed', c.closed) +
          '</div>' +
          '<input type="search" id="enq-q" placeholder="Search name, email, postcode, service…" value="' + esc(enqState.q) + '">' +
        '</div>' +
        '<div class="list">' +
          '<div class="row head"><div>Name</div><div class="c-hide">Service</div><div class="c-hide">Postcode</div><div class="c-hide">Received</div><div>Status</div></div>' +
          (d.items.length ? d.items.map(function (it) {
            return '<a class="row' + (it.status === 'new' ? ' unread' : '') + '" href="#/enquiries/' + it.id + '">' +
              '<div><div class="name">' + esc(it.name) + '</div><div class="sub">' + esc(it.email) + '</div></div>' +
              '<div class="c-hide sub">' + esc(it.services || '-') + (it.files ? ' · 📎 ' + it.files : '') + '</div>' +
              '<div class="c-hide">' + esc(it.postcode || '-') + '</div>' +
              '<div class="c-hide sub">' + esc(when(it.created_at)) + '</div>' +
              '<div><span class="pill ' + esc(it.status) + '">' + esc(it.status) + '</span></div></a>';
          }).join('') : '<div class="empty">' + (enqState.q || enqState.status ? 'Nothing matches.' : 'No enquiries yet.') + '</div>') +
        '</div>' +
        (d.pages > 1 ? '<div class="pager"><button class="btn btn-ghost btn-sm" id="pg-prev"' + (d.page <= 1 ? ' disabled' : '') + '>← Newer</button>' +
          '<span class="muted">Page ' + d.page + ' of ' + d.pages + '</span>' +
          '<button class="btn btn-ghost btn-sm" id="pg-next"' + (d.page >= d.pages ? ' disabled' : '') + '>Older →</button></div>' : '');

      $$('.tab', view).forEach(function (b) {
        b.addEventListener('click', function () { enqState.status = b.getAttribute('data-s'); enqState.page = 1; enquiries(); });
      });
      var q = $('#enq-q'), t;
      q.addEventListener('input', function () {
        clearTimeout(t); t = setTimeout(function () { enqState.q = q.value.trim(); enqState.page = 1; enquiries(); }, 350);
      });
      if (enqState.q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
      var p = $('#pg-prev'), n = $('#pg-next');
      if (p) p.addEventListener('click', function () { enqState.page--; enquiries(); });
      if (n) n.addEventListener('click', function () { enqState.page++; enquiries(); });
    }).catch(failed);
  }
  function tab(s, label, n) {
    return '<button class="tab' + (enqState.status === s ? ' active' : '') + '" data-s="' + s + '">' + label + ' (' + num(n) + ')</button>';
  }

  function enquiryDetail(id) {
    api('enquiries/' + encodeURIComponent(id)).then(function (d) {
      var it = d.item;
      var tel = (it.phone || '').replace(/[^\d+]/g, '');
      var rows = [
        ['Received', when(it.created_at)],
        ['Email', '<a href="mailto:' + esc(it.email) + '">' + esc(it.email) + '</a>', true],
        ['Phone', it.phone ? '<a href="tel:' + esc(tel) + '">' + esc(it.phone) + '</a>' : '-', true],
        ['Prefers', it.contact_pref || '-'],
        ['Services', it.services || '-'],
        ['Property', it.property_type || '-'],
        ['They are', it.role || '-'],
        ['Postcode', it.postcode || '-'],
        ['Timing', it.timing || '-'],
      ];
      view.innerHTML =
        '<a class="back" href="#/enquiries">← All enquiries</a>' +
        '<div class="page-head"><div><h1>' + esc(it.name) + '</h1><p>' + esc(it.services || 'Quote request') + (it.postcode ? ' · ' + esc(it.postcode) : '') + '</p></div>' +
          '<span class="pill ' + esc(it.status) + '">' + esc(it.status) + '</span></div>' +
        '<div class="detail">' +
          '<div><div class="card"><h2>Details</h2><dl class="kv">' + rows.map(function (r) {
              return '<dt>' + r[0] + '</dt><dd>' + (r[2] ? r[1] : esc(r[1])) + '</dd>';
            }).join('') + '</dl>' +
            '<h2 style="margin-top:22px">Job details</h2><div class="message">' + esc(it.details || '(none given)') + '</div>' +
            (it.files.length ? '<h2 style="margin-top:22px">Photos &amp; documents</h2>' + fileTiles(it.files) : '') +
            (it.drive_folder ? '<p class="drive-link"><a href="' + esc(it.drive_folder) + '" target="_blank" rel="noopener">Saved in Google Drive ↗</a></p>' : '') +
            '<div class="actions">' +
              '<a class="btn btn-primary" href="mailto:' + esc(it.email) + '?subject=' + encodeURIComponent('Your quote request - Phoenix Solutions') + '">Reply by email</a>' +
              (tel ? '<a class="btn btn-ghost" href="tel:' + esc(tel) + '">Call</a>' : '') +
              (tel ? '<a class="btn btn-ghost" target="_blank" rel="noopener" href="https://wa.me/' + esc(tel.replace(/^\+/, '').replace(/^0/, '44')) + '">WhatsApp</a>' : '') +
            '</div>' +
            (it.email_sent ? '' : '<p class="muted" style="margin-top:12px">Note: the email copy of this enquiry did not send, so it is only here.</p>') +
          '</div></div>' +
          '<div><div class="card"><h2>Status</h2><div class="status-pick">' + STATUS.map(function (s) {
              return '<button class="tab' + (it.status === s ? ' active' : '') + '" data-status="' + s + '">' + s.charAt(0).toUpperCase() + s.slice(1) + '</button>';
            }).join('') + '</div>' +
            '<label for="notes">Private notes</label><textarea id="notes" placeholder="Called back, booked survey for…">' + esc(it.notes) + '</textarea>' +
            '<div class="actions"><button class="btn btn-ghost" id="save-notes">Save notes</button></div></div>' +
            '<div class="card"><h2>Delete</h2><p class="muted">Removes this enquiry and its attachments from the dashboard. The email copy in your inbox and any Google Drive copy stay.</p>' +
            '<div class="actions"><button class="btn btn-danger" id="del-enq">Delete enquiry</button></div></div></div>' +
        '</div>';

      $$('[data-status]', view).forEach(function (b) {
        b.addEventListener('click', function () {
          api('enquiries/' + it.id, { method: 'PATCH', body: { status: b.getAttribute('data-status') } })
            .then(function () { toast('Status updated'); enquiryDetail(id); refreshBadge(); }).catch(function (e) { toast(e.message); });
        });
      });
      $('#save-notes').addEventListener('click', function () {
        api('enquiries/' + it.id, { method: 'PATCH', body: { notes: $('#notes').value } })
          .then(function () { toast('Notes saved'); }).catch(function (e) { toast(e.message); });
      });
      $('#del-enq').addEventListener('click', function () {
        if (!confirm('Delete this enquiry from ' + it.name + '? This cannot be undone.')) return;
        api('enquiries/' + it.id, { method: 'DELETE' }).then(function () { toast('Enquiry deleted'); location.hash = '#/enquiries'; })
          .catch(function (e) { toast(e.message); });
      });
      // Opening a new enquiry doesn't change its status: Rabih marks it "Replied" himself.
    }).catch(failed);
  }

  // ---------------------------------------------------------------- gallery
  var pending = null; // { full: Blob, thumb: Blob, w, h, url }
  function gallery() {
    api('gallery').then(function (d) {
      view.innerHTML =
        '<div class="page-head"><div><span class="eyebrow">Projects page</span><h1>Gallery</h1><p>Photos here appear on the <a class="link" href="https://phoenix-solutionsuk.com/projects" target="_blank" rel="noopener">Projects page</a>, newest first.</p></div></div>' +
        '<div class="card"><h2>Add a photo</h2><form id="up" class="upload">' +
          '<label class="drop" id="drop" for="file"><span id="drop-text">Tap to choose a photo<br><small>or drag one here</small></span></label>' +
          '<input type="file" id="file" accept="image/*" hidden>' +
          '<div><div class="form-grid">' +
            '<div class="full"><label for="g-title">Title</label><input id="g-title" maxlength="140" required placeholder="e.g. Zappi charger install, Harrow"></div>' +
            '<div><label for="g-cat">Category</label><select id="g-cat">' + Object.keys(CAT).map(function (k) { return '<option value="' + k + '">' + CAT[k] + '</option>'; }).join('') + '</select></div>' +
            '<div><label for="g-area">Area (optional)</label><input id="g-area" maxlength="80" placeholder="e.g. Watford, WD17"></div>' +
            '<div class="full"><label for="g-desc">Short description (optional)</label><textarea id="g-desc" maxlength="600" placeholder="What was installed and why it worked well."></textarea></div>' +
          '</div><div class="actions"><button class="btn btn-primary" type="submit" id="up-btn">Upload to website</button></div></div>' +
        '</form></div>' +
        '<div class="card"><h2>On the website (' + d.items.filter(function (x) { return x.visible; }).length + ')</h2>' +
          (d.items.length ? '<div class="gal" id="gal">' + d.items.map(gcard).join('') + '</div>' : '<p class="empty">No photos yet. Your first upload will appear on the Projects page straight away.</p>') +
        '</div>';
      wireUpload();
      wireGallery(d.items);
    }).catch(failed);
  }
  function gcard(it, i, arr) {
    return '<div class="gcard' + (it.visible ? '' : ' hidden-item') + '" data-id="' + it.id + '">' +
      '<div class="ph"><img src="' + esc(it.thumb) + '" alt="" loading="lazy"><span class="cat">' + esc(CAT[it.category] || it.category) + '</span></div>' +
      '<div class="gb"><strong>' + esc(it.title) + '</strong><span class="muted">' + esc(it.area || '') + (it.visible ? '' : ' · hidden') + '</span></div>' +
      '<div class="gtools">' +
        '<button class="btn btn-ghost btn-sm" data-act="up" title="Move earlier"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
        '<button class="btn btn-ghost btn-sm" data-act="down" title="Move later"' + (i === arr.length - 1 ? ' disabled' : '') + '>↓</button>' +
        '<button class="btn btn-ghost btn-sm" data-act="edit">Edit</button>' +
        '<button class="btn btn-ghost btn-sm" data-act="vis">' + (it.visible ? 'Hide' : 'Show') + '</button>' +
        '<button class="btn btn-danger btn-sm" data-act="del">Delete</button>' +
      '</div></div>';
  }
  function wireGallery(items) {
    var gal = $('#gal'); if (!gal) return;
    gal.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-act]'); if (!b) return;
      var card = b.closest('.gcard'); var id = Number(card.getAttribute('data-id'));
      var idx = items.findIndex(function (x) { return x.id === id; });
      var it = items[idx]; var act = b.getAttribute('data-act');
      if (act === 'up' || act === 'down') {
        var j = act === 'up' ? idx - 1 : idx + 1;
        if (j < 0 || j >= items.length) return;
        var tmp = items[idx]; items[idx] = items[j]; items[j] = tmp;
        api('gallery/order', { method: 'POST', body: { ids: items.map(function (x) { return x.id; }) } })
          .then(function () { toast('Order saved'); gallery(); }).catch(function (er) { toast(er.message); });
      } else if (act === 'vis') {
        api('gallery/' + id, { method: 'PATCH', body: { visible: !it.visible } })
          .then(function () { toast(it.visible ? 'Hidden from the website' : 'Shown on the website'); gallery(); }).catch(function (er) { toast(er.message); });
      } else if (act === 'del') {
        if (!confirm('Delete "' + it.title + '"? It will be removed from the website.')) return;
        api('gallery/' + id, { method: 'DELETE' }).then(function () { toast('Photo deleted'); gallery(); }).catch(function (er) { toast(er.message); });
      } else if (act === 'edit') {
        editPhoto(it);
      }
    });
  }
  function editPhoto(it) {
    var m = document.createElement('div'); m.className = 'modal';
    m.innerHTML = '<form class="card"><h2>Edit photo</h2>' +
      '<label for="e-title">Title</label><input id="e-title" maxlength="140" required value="' + esc(it.title) + '">' +
      '<label for="e-cat">Category</label><select id="e-cat">' + Object.keys(CAT).map(function (k) {
        return '<option value="' + k + '"' + (k === it.category ? ' selected' : '') + '>' + CAT[k] + '</option>'; }).join('') + '</select>' +
      '<label for="e-area">Area</label><input id="e-area" maxlength="80" value="' + esc(it.area) + '">' +
      '<label for="e-desc">Description</label><textarea id="e-desc" maxlength="600">' + esc(it.description) + '</textarea>' +
      '<div class="actions"><button class="btn btn-primary" type="submit">Save</button><button class="btn btn-ghost" type="button" data-close>Cancel</button></div></form>';
    document.body.appendChild(m);
    $('#e-title', m).focus();
    function close() { m.remove(); }
    m.addEventListener('click', function (e) { if (e.target === m || e.target.hasAttribute('data-close')) close(); });
    $('form', m).addEventListener('submit', function (e) {
      e.preventDefault();
      api('gallery/' + it.id, { method: 'PATCH', body: { title: $('#e-title', m).value, category: $('#e-cat', m).value, area: $('#e-area', m).value, description: $('#e-desc', m).value } })
        .then(function () { close(); toast('Saved'); gallery(); }).catch(function (er) { toast(er.message); });
    });
  }

  function wireUpload() {
    var drop = $('#drop'), file = $('#file');
    pending = null;
    file.addEventListener('change', function () { if (file.files[0]) prepare(file.files[0]); });
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { var f = e.dataTransfer.files[0]; if (f) prepare(f); });
    $('#up').addEventListener('submit', function (e) {
      e.preventDefault();
      if (!pending) { toast('Choose a photo first'); return; }
      var title = $('#g-title').value.trim(); if (!title) { $('#g-title').focus(); return; }
      var fd = new FormData();
      fd.append('full', pending.full, 'full.jpg'); fd.append('thumb', pending.thumb, 'thumb.jpg');
      fd.append('width', pending.w); fd.append('height', pending.h);
      fd.append('title', title); fd.append('category', $('#g-cat').value);
      fd.append('area', $('#g-area').value); fd.append('description', $('#g-desc').value);
      var b = $('#up-btn'); b.disabled = true; b.textContent = 'Uploading…';
      api('gallery', { method: 'POST', body: fd }).then(function () { toast('Uploaded. It is live on the Projects page.'); gallery(); })
        .catch(function (er) { toast(er.message); b.disabled = false; b.textContent = 'Upload to website'; });
    });
  }
  function prepare(f) {
    if (!/^image\//.test(f.type) && !/\.(heic|heif)$/i.test(f.name)) { toast('That file is not a photo'); return; }
    $('#drop-text').textContent = 'Preparing…';
    var url = URL.createObjectURL(f);
    var img = new Image();
    img.onload = function () {
      Promise.all([resize(img, 2000, 0.85), resize(img, 900, 0.8)]).then(function (r) {
        pending = { full: r[0].blob, thumb: r[1].blob, w: r[0].w, h: r[0].h };
        var drop = $('#drop'); drop.innerHTML = ''; var p = new Image(); p.src = URL.createObjectURL(r[1].blob); p.alt = 'Preview'; drop.appendChild(p);
        URL.revokeObjectURL(url);
        if (!$('#g-title').value) $('#g-title').focus();
      });
    };
    img.onerror = function () {
      URL.revokeObjectURL(url);
      $('#drop-text').innerHTML = 'This browser can\'t read that photo (iPhone HEIC on a computer?).<br><small>Try uploading from the phone, or export it as JPEG.</small>';
    };
    img.src = url;
  }
  function resize(img, max, q) {
    var scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    var w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(img, 0, 0, w, h);
    return new Promise(function (res) { c.toBlob(function (b) { res({ blob: b, w: w, h: h }); }, 'image/jpeg', q); });
  }

  // ---------------------------------------------------------------- analytics
  function analytics() {
    api('analytics').then(function (g) {
      if (!g.connected) {
        view.innerHTML = '<div class="page-head"><div><span class="eyebrow">Google Analytics</span><h1>Analytics</h1><p>Google Analytics summary for phoenix-solutionsuk.com.</p></div></div>' + gaNotice(g.reason);
        return;
      }
      var s = g.summary;
      var totalDev = g.devices.reduce(function (a, b) { return a + b.value; }, 0) || 1;
      view.innerHTML =
        '<div class="page-head"><div><span class="eyebrow">Google Analytics</span><h1>Analytics</h1><p>Last 28 days, compared with the 28 days before. Updated ' + esc(when(g.updated)) + '.</p></div>' +
          '<a class="btn btn-ghost" href="https://analytics.google.com/analytics/web/#/p' + esc(g.property) + '/reports/intelligenthome" target="_blank" rel="noopener">Open Google Analytics ↗</a></div>' +
        '<div class="kpis">' + kpi('Visitors', s.users) + kpi('Visits', s.sessions) + kpi('Page views', s.views) + kpi('Enquiries sent', s.keyEvents) + '</div>' +
        '<div class="card"><h2>Visitors per day</h2>' + bars(g.daily) + '</div>' +
        '<div class="grid2" style="margin-top:18px">' +
          '<div class="card"><h2>Most viewed pages</h2>' + hlist(g.pages, function (l) { return l === '/' ? 'Home' : l; }) + '</div>' +
          '<div class="card"><h2>Where visitors come from</h2>' + hlist(g.channels) +
            '<h2 style="margin-top:22px">Devices</h2>' + hlist(g.devices.map(function (d) { return { label: d.label, value: d.value, pct: Math.round(d.value / totalDev * 100) }; })) + '</div>' +
        '</div>' +
        '<p class="muted" style="margin-top:14px">Visitors are only counted if they accept cookies on the website, so real numbers are higher.</p>';
    }).catch(failed);
  }
  function gaNotice(reason) {
    var msg = reason === 'not_configured' ? 'Google Analytics is not connected yet. The owner can connect it on the Enquiries data page (one Google sign-in covers both).'
      : reason === 'no_access' ? 'The connected Google account cannot see the website\'s Google Analytics. Connect the account that owns Analytics, or give it Viewer access there.'
      : 'Google Analytics could not be reached just now. Please try again later.';
    return '<div class="notice">' + esc(msg) + ' Enquiries and the gallery work normally.</div>';
  }
  function kpi(label, m) {
    var cur = m.current, prev = m.previous, ch = '';
    if (prev) { var p = Math.round((cur - prev) / prev * 100); ch = '<small class="' + (p >= 0 ? 'up' : 'down') + '">' + (p >= 0 ? '▲ ' : '▼ ') + Math.abs(p) + '% vs previous</small>'; }
    else ch = '<small>no earlier data</small>';
    return '<div class="kpi"><span>' + esc(label) + '</span><strong>' + num(cur) + '</strong>' + ch + '</div>';
  }
  function bars(daily) {
    if (!daily || !daily.length) return '<p class="muted">No visits recorded yet.</p>';
    var max = Math.max.apply(null, daily.map(function (d) { return d.value; })) || 1;
    function fmt(s) { return s.slice(6, 8) + '/' + s.slice(4, 6); }
    return '<div class="bars">' + daily.map(function (d) {
      return '<div style="height:' + Math.max(2, d.value / max * 100) + '%" title="' + fmt(d.label) + ': ' + d.value + ' visitors"></div>';
    }).join('') + '</div><div class="bars-axis"><span>' + fmt(daily[0].label) + '</span><span>' + fmt(daily[daily.length - 1].label) + '</span></div>';
  }
  function hlist(rows, labelFn) {
    if (!rows || !rows.length) return '<p class="muted">No data yet.</p>';
    var max = Math.max.apply(null, rows.map(function (r) { return r.value; })) || 1;
    return '<div class="hlist">' + rows.map(function (r) {
      return '<div class="hl"><span>' + esc(labelFn ? labelFn(r.label) : r.label) + '</span><b>' + num(r.value) + (r.pct != null ? ' (' + r.pct + '%)' : '') + '</b>' +
        '<div class="track"><i style="width:' + (r.value / max * 100) + '%"></i></div></div>';
    }).join('') + '</div>';
  }



  // ---------------------------------------------------------------- customer files
  function fileUrl(f, viewIt) { return '/api/admin/files/' + f.key.split('/').map(encodeURIComponent).join('/') + (viewIt ? '?view=1' : ''); }
  function isImg(f) { return /^image\/(jpeg|png|webp|gif)$/i.test(f.type || ''); }
  function isPdf(f) { return /^application\/pdf$/i.test(f.type || ''); }
  function fsize(n) { n = Number(n) || 0; return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
  function fileTiles(files) {
    return '<div class="ftiles">' + files.map(function (f) {
      if (isImg(f)) {
        return '<a class="ftile" href="' + esc(fileUrl(f, 1)) + '" data-lightbox data-name="' + esc(f.name) + '" data-dl="' + esc(fileUrl(f)) + '">' +
          '<img src="' + esc(fileUrl(f, 1)) + '" alt="' + esc(f.name) + '" loading="lazy"><span>' + esc(f.name) + '</span></a>';
      }
      var ext = isPdf(f) ? 'PDF' : ((f.name || '').split('.').pop() || 'FILE').slice(0, 4).toUpperCase();
      return '<a class="ftile doc" href="' + esc(isPdf(f) ? fileUrl(f, 1) : fileUrl(f)) + '"' + (isPdf(f) ? ' target="_blank" rel="noopener"' : '') + '>' +
        '<b>' + esc(ext) + '</b><span>' + esc(f.name) + '</span><small>' + fsize(f.size) + (isPdf(f) ? ' · opens in new tab' : ' · download') + '</small></a>';
    }).join('') + '</div>';
  }
  function loadLibrary() {
    var el = $('#lib'); if (!el) return;
    api('library').then(function (d) {
      if (!document.body.contains(el)) return;
      if (!d.items.length) {
        el.innerHTML = '<div class="card"><h2>Customer files</h2><p class="muted">No photos or documents yet. Anything customers attach to the quote form will appear here.</p></div>';
        return;
      }
      el.innerHTML = '<div class="card"><div class="lib-head"><div><h2>Customer files</h2><span class="muted">' + num(d.count) + ' file' + (d.count === 1 ? '' : 's') + ' from ' + num(d.items.length) + ' enquir' + (d.items.length === 1 ? 'y' : 'ies') + ' · ' + fsize(d.bytes) + '</span></div>' +
        '<input type="search" id="lib-q" placeholder="Search name or postcode" aria-label="Search files by customer name or postcode"></div>' +
        d.items.map(function (it) {
          return '<div class="lib-group" data-q="' + esc((it.name + ' ' + (it.postcode || '') + ' ' + (it.services || '')).toLowerCase()) + '">' +
            '<div class="lib-meta"><a href="#/enquiries/' + it.id + '"><b>' + esc(it.name) + '</b></a>' +
            '<span class="muted">' + esc([it.postcode, it.services, when(it.created_at)].filter(Boolean).join(' · ')) + '</span>' +
            (it.drive_folder ? '<a class="lib-drive" href="' + esc(it.drive_folder) + '" target="_blank" rel="noopener">Drive folder ↗</a>' : '') + '</div>' +
            fileTiles(it.files) + '</div>';
        }).join('') + '<p class="muted" id="lib-none" hidden>No files match that search.</p></div>';
      $('#lib-q').addEventListener('input', function () {
        var q = this.value.trim().toLowerCase(), shown = 0;
        $$('.lib-group', el).forEach(function (g) { g.hidden = !!q && g.getAttribute('data-q').indexOf(q) === -1; if (!g.hidden) shown++; });
        $('#lib-none').hidden = shown > 0;
      });
    }).catch(function (e) { el.innerHTML = '<div class="notice">Could not load the files: ' + esc(e.message) + '</div>'; });
  }

  // Full-screen photo viewer (click a photo tile; arrows / Esc on the keyboard)
  var lb = document.createElement('div');
  lb.className = 'lb'; lb.hidden = true; lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-modal', 'true'); lb.setAttribute('aria-label', 'Photo viewer');
  lb.innerHTML = '<button class="lb-x" type="button" aria-label="Close">×</button><button class="lb-nav lb-prev" type="button" aria-label="Previous photo">‹</button>' +
    '<img alt=""><button class="lb-nav lb-next" type="button" aria-label="Next photo">›</button>' +
    '<div class="lb-bar"><span class="lb-name"></span><span class="lb-count"></span><a class="btn btn-ghost btn-sm lb-dl">Download</a><a class="btn btn-ghost btn-sm lb-open" target="_blank" rel="noopener">Open full size ↗</a></div>';
  document.body.appendChild(lb);
  var lbItems = [], lbAt = 0;
  function lbShow(i) {
    lbAt = (i + lbItems.length) % lbItems.length;
    var a = lbItems[lbAt];
    $('img', lb).src = a.getAttribute('href'); $('img', lb).alt = a.getAttribute('data-name');
    $('.lb-name', lb).textContent = a.getAttribute('data-name');
    $('.lb-count', lb).textContent = lbItems.length > 1 ? (lbAt + 1) + ' of ' + lbItems.length : '';
    $('.lb-dl', lb).href = a.getAttribute('data-dl'); $('.lb-open', lb).href = a.getAttribute('href');
    $$('.lb-nav', lb).forEach(function (b) { b.hidden = lbItems.length < 2; });
  }
  function lbClose() { lb.hidden = true; $('img', lb).src = ''; document.body.style.overflow = ''; }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('[data-lightbox]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    lbItems = $$('[data-lightbox]', a.closest('.ftiles') || document);
    lb.hidden = false; document.body.style.overflow = 'hidden';
    lbShow(lbItems.indexOf(a)); $('.lb-x', lb).focus();
  });
  $('.lb-x', lb).addEventListener('click', lbClose);
  $('.lb-prev', lb).addEventListener('click', function () { lbShow(lbAt - 1); });
  $('.lb-next', lb).addEventListener('click', function () { lbShow(lbAt + 1); });
  lb.addEventListener('click', function (e) { if (e.target === lb) lbClose(); });
  document.addEventListener('keydown', function (e) {
    if (lb.hidden) return;
    if (e.key === 'Escape') lbClose();
    else if (e.key === 'ArrowLeft' && lbItems.length > 1) lbShow(lbAt - 1);
    else if (e.key === 'ArrowRight' && lbItems.length > 1) lbShow(lbAt + 1);
  });
  window.addEventListener('hashchange', function () { if (!lb.hidden) lbClose(); });

  // ---------------------------------------------------------------- enquiries data (copy in Google Drive)
  var BACKUP_MSG = {
    connected: 'Google is connected. Copying everything to Drive now.',
    cancelled: 'Google sign-in was cancelled. Nothing was changed.',
    expired: 'That sign-in link expired. Please click Connect Google again.',
    failed: 'Google sign-in did not complete. Please try again.',
    'no-drive': 'Google Drive access was not ticked. Please connect again and allow Drive.',
    'owner-only': 'Only the account owner can connect Google.',
    setup: 'Google sign-in is not set up on the website yet.'
  };
  function backups(msg) {
    api('backup').then(function (d) {
      var owner = me && me.role === 'owner';
      var p = d.pending, waiting = p.enquiries + p.gallery;
      var head = '<div class="page-head"><div><span class="eyebrow">Copied to Google Drive</span><h1>Enquiries data</h1>' +
        '<p>Every photo and document customers have sent, by enquiry. A copy of everything is also added to Google Drive automatically: each enquiry gets its own folder, plus gallery photos and a spreadsheet of all enquiries.</p></div>' +
        (d.folder ? '<a class="btn btn-ghost" href="' + esc(d.folder) + '" target="_blank" rel="noopener">Open in Drive ↗</a>' : '') + '</div>';
      setTimeout(loadLibrary, 0);
      var note = msg && BACKUP_MSG[msg] ? '<div class="notice' + (msg === 'connected' ? ' ok' : '') + '">' + esc(BACKUP_MSG[msg]) + '</div>' : '';
      if (!d.configured) {
        view.innerHTML = head + note + '<div id="lib"><p class="muted">Loading files…</p></div>' + '<div class="notice">Google sign-in is not set up on the website yet. Everything is still saved safely in the dashboard.</div>';
        return;
      }
      if (!d.connected) {
        view.innerHTML = head + note + '<div id="lib"><p class="muted">Loading files…</p></div>' + (d.error ? '<div class="notice">' + esc(d.error) + '</div>' : '') +
          '<div class="card"><h2>Connect Google</h2><p class="muted">Sign in once with the business Google account. The dashboard can only see the folders it creates in Drive, never the rest of your files. It can also read (not change) Google Analytics for the visitor summary.</p>' +
          (owner ? '<div class="actions"><a class="btn btn-primary" href="/api/admin/google/connect">Connect Google</a></div>'
                 : '<p class="muted">Ask the account owner to connect Google.</p>') + '</div>';
        return;
      }
      view.innerHTML = head + note + '<div id="lib"><p class="muted">Loading files…</p></div>' + (d.error ? '<div class="notice">' + esc(d.error) + '</div>' : '') +
        '<div class="kpis">' +
          '<div class="kpi"><span>Status</span><strong class="kpi-word">' + (waiting || p.sheet ? 'Copying' : 'Up to date') + '</strong><small>' + (d.last_ok ? 'checked ' + esc(when(d.last_ok)) : 'not run yet') + '</small></div>' +
          '<div class="kpi"><span>Enquiries</span><strong>' + num(d.totals.enquiries - p.enquiries) + '</strong><small>of ' + num(d.totals.enquiries) + ' in Drive</small></div>' +
          '<div class="kpi"><span>Gallery photos</span><strong>' + num(d.totals.gallery - p.gallery) + '</strong><small>of ' + num(d.totals.gallery) + ' in Drive</small></div>' +
        '</div>' +
        '<div class="grid2">' +
          '<div class="card"><h2>Connected account</h2><dl class="kv"><dt>Google account</dt><dd>' + esc(d.email) + '</dd>' +
            '<dt>Connected</dt><dd>' + esc(when(d.connected_at)) + '</dd>' +
            '<dt>Analytics</dt><dd>' + (d.analytics ? 'Allowed (read only)' : 'Not allowed') + '</dd></dl>' +
            (d.sheet ? '<p style="margin-top:14px"><a class="link" href="' + esc(d.sheet) + '" target="_blank" rel="noopener">Open the enquiries spreadsheet ↗</a></p>' : '') +
            (owner ? '<div class="actions"><button class="btn btn-ghost btn-sm" id="g-disconnect">Disconnect</button></div>' : '') + '</div>' +
          '<div class="card"><h2>How it works</h2><ul class="plain">' +
            '<li>New enquiries and gallery photos are copied within a minute.</li>' +
            '<li>Status and note changes update the enquiry\'s document in Drive.</li>' +
            '<li>Everything is checked again every 30 minutes, so nothing is missed.</li>' +
            '<li>Deleting something here does not delete the Drive copy.</li></ul>' +
            '<div class="actions"><button class="btn btn-primary" id="g-run">Copy now</button></div></div>' +
        '</div>';
      $('#g-run').addEventListener('click', function () {
        var b = this; b.disabled = true; b.textContent = 'Copying…';
        (function step(n) {
          api('backup', { method: 'POST' }).then(function (r) {
            var left = r.pending.enquiries + r.pending.gallery + (r.pending.sheet ? 1 : 0);
            var moved = r.run && r.run.done ? r.run.done.enquiries + r.run.done.gallery + (r.run.done.sheet ? 1 : 0) : 0;
            if (r.run && r.run.ok === false) { toast('Backup problem: ' + r.run.error); return backups(); }
            if (left && n < 40 && (moved || (r.run && r.run.reason === 'busy'))) { b.textContent = 'Copying… ' + left + ' to go'; return setTimeout(function () { step(n + 1); }, r.run.reason === 'busy' ? 4000 : 300); }
            toast(left ? 'Some items are still copying; they\'ll finish in the background.' : 'Everything is copied to Drive');
            backups();
          }).catch(function (e) { toast(e.message); backups(); });
        })(0);
      });
      var dc = $('#g-disconnect');
      if (dc) dc.addEventListener('click', function () {
        if (!confirm('Disconnect Google? New enquiries will stop being copied to Drive (existing copies stay), and the Analytics summary will stop.')) return;
        api('google/disconnect', { method: 'POST' }).then(function () { toast('Google disconnected'); backups(); }).catch(function (e) { toast(e.message); });
      });
    }).catch(failed);
  }

  // ---------------------------------------------------------------- team
  function team() {
    api('team').then(function (d) {
      var owner = me && me.role === 'owner';
      view.innerHTML =
        '<div class="page-head"><div><span class="eyebrow">Access</span><h1>Team</h1><p>Everyone who can sign in to this dashboard.' +
          (owner ? ' New admins get an email-code link to set their own password.' : '') + '</p></div></div>' +
        (owner ? '<div class="card"><h2>Add an admin</h2><form id="add-admin" class="form-grid">' +
          '<div><label for="t-name">Name</label><input id="t-name" maxlength="80" placeholder="e.g. Sam (office)"></div>' +
          '<div><label for="t-email">Email address</label><input id="t-email" type="email" required placeholder="name@example.com"></div>' +
          '<div class="full actions"><button class="btn btn-primary" type="submit">Add admin</button></div></form></div>' : '') +
        '<div class="card"><h2>People with access</h2><div class="list">' +
          '<div class="row head" style="grid-template-columns:1.6fr .7fr 1fr 110px"><div>Person</div><div>Role</div><div class="c-hide">Last signed in</div><div></div></div>' +
          d.items.map(function (p) {
            return '<div class="row" style="grid-template-columns:1.6fr .7fr 1fr 110px"><div><div class="name">' + esc(p.name || p.email) + '</div>' +
              '<div class="sub">' + esc(p.email) + (p.active ? '' : ' · has not set a password yet') + '</div></div>' +
              '<div><span class="role ' + p.role + '">' + p.role + '</span></div>' +
              '<div class="c-hide sub">' + (p.last_login ? esc(when(p.last_login)) : 'never') + '</div>' +
              '<div>' + (owner && p.role === 'admin' ? '<button class="btn btn-danger btn-sm" data-remove="' + esc(p.email) + '">Remove</button>' : '') + '</div></div>';
          }).join('') + '</div>' +
          '<p class="muted" style="margin-top:12px">To change your own password, sign out and use “Set or reset password”.</p></div>';
      var f = $('#add-admin');
      if (f) f.addEventListener('submit', function (e) {
        e.preventDefault();
        var email = $('#t-email').value.trim();
        api('team', { method: 'POST', body: { email: email, name: $('#t-name').value } })
          .then(function () { toast('Added. Ask them to open this dashboard and click “Set or reset password”.'); team(); })
          .catch(function (er) { toast(er.message); });
      });
      $$('[data-remove]', view).forEach(function (b) {
        b.addEventListener('click', function () {
          var em = b.getAttribute('data-remove');
          if (!confirm('Remove ' + em + '? They will be signed out straight away.')) return;
          api('team/' + encodeURIComponent(em), { method: 'DELETE' }).then(function () { toast('Removed'); team(); }).catch(function (er) { toast(er.message); });
        });
      });
    }).catch(failed);
  }

  start();
  // start() shows the login screen itself if there is no session (api() handles 401).
})();
