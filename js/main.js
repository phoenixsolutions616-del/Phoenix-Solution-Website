/* Phoenix Solutions — shared site behaviour */
(function () {
  // Mobile nav
  var toggle = document.querySelector('.nav-toggle');
  if (toggle) {
    toggle.addEventListener('click', function () {
      document.body.classList.toggle('nav-open');
      toggle.setAttribute('aria-expanded', document.body.classList.contains('nav-open'));
    });
    document.querySelectorAll('.nav-links a').forEach(function (a) {
      a.addEventListener('click', function () { document.body.classList.remove('nav-open'); });
    });
  }

  // Scroll reveal
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      });
    }, { threshold: 0.12 });
    document.querySelectorAll('.reveal').forEach(function (el) { io.observe(el); });
  } else {
    document.querySelectorAll('.reveal').forEach(function (el) { el.classList.add('in'); });
  }

  // FAQ accordion
  document.querySelectorAll('.faq-item').forEach(function (item) {
    var q = item.querySelector('.faq-q');
    var a = item.querySelector('.faq-a');
    if (!q || !a) return;
    q.addEventListener('click', function () {
      var open = item.classList.toggle('open');
      a.style.maxHeight = open ? a.scrollHeight + 'px' : 0;
      q.setAttribute('aria-expanded', open);
    });
  });

  // Projects filter
  var filterBtns = document.querySelectorAll('.filter-btn');
  if (filterBtns.length) {
    filterBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        filterBtns.forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        var f = btn.getAttribute('data-filter');
        document.querySelectorAll('[data-cat]').forEach(function (card) {
          card.style.display = (f === 'all' || card.getAttribute('data-cat') === f) ? '' : 'none';
        });
      });
    });
  }

  // Quote form
  var quoteForm = document.getElementById('quote-form');
  if (quoteForm) {
    var servicesInput = document.getElementById('q-services');
    function syncServices() {
      if (!servicesInput) return;
      var sel = [];
      document.querySelectorAll('.service-tile.selected').forEach(function (t) {
        sel.push(t.textContent.trim());
      });
      servicesInput.value = sel.join(', ');
    }
    document.querySelectorAll('.service-tile').forEach(function (tile) {
      tile.addEventListener('click', function () {
        tile.classList.toggle('selected');
        syncServices();
      });
      tile.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tile.click(); }
      });
    });
    quoteForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = quoteForm.querySelector('[name="name"]');
      var email = quoteForm.querySelector('[name="email"]');
      if (!name.value.trim() || !email.value.trim()) {
        alert('Please add your name and email so we can reply to you.');
        return;
      }
      syncServices();
      var btn = document.getElementById('q-submit');
      var err = document.getElementById('quote-error');
      if (err) err.style.display = 'none';
      if (btn) { btn.disabled = true; btn.textContent = 'Sending\u2026'; }

      fetch('/api/quote', { method: 'POST', body: new FormData(quoteForm) })
        .then(function (r) { return r.json().catch(function () { return { ok: r.ok }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error(res.error || 'send failed');
          if (window.gtag) gtag('event', 'generate_lead', { form: 'quote' });
          quoteForm.style.display = 'none';
          var ok = document.getElementById('quote-success');
          if (ok) { ok.style.display = 'block'; ok.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
        })
        .catch(function () {
          if (btn) { btn.disabled = false; btn.textContent = 'Send My Quote Request'; }
          if (err) { err.style.display = 'block'; err.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
        });
    });
  }


  // ---- Polish pass (2026-12) ---------------------------------------------
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Compact header + mobile quote bar once the page scrolls
  function onScroll() { document.body.classList.toggle('scrolled', window.scrollY > 80); }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // Brand slider: duplicate the logos so the loop is seamless
  document.querySelectorAll('.brands-row').forEach(function (row) {
    Array.prototype.slice.call(row.children).forEach(function (li) {
      var c = li.cloneNode(true);
      c.setAttribute('aria-hidden', 'true');
      var img = c.querySelector('img'); if (img) img.alt = '';
      row.appendChild(c);
    });
  });

  // Count-up stats and the process timeline, when they come into view
  function countUp(el) {
    var raw = el.getAttribute('data-count');
    var m = raw.match(/^([\d,]*\.?\d+)(.*)$/);
    if (!m || reduceMotion) return;
    var target = parseFloat(m[1].replace(/,/g, ''));
    var decimals = (m[1].split('.')[1] || '').length;
    var suffix = m[2];
    var start = null, dur = 1600;
    function fmt(v) { return v.toLocaleString('en-GB', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }); }
    function tick(t) {
      if (!start) start = t;
      var p = Math.min((t - start) / dur, 1);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = fmt(target * eased) + suffix;
      if (p < 1) requestAnimationFrame(tick); else el.textContent = raw;
    }
    el.textContent = fmt(0) + suffix;
    requestAnimationFrame(tick);
  }
  if ('IntersectionObserver' in window) {
    var io2 = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        if (e.target.hasAttribute('data-count')) countUp(e.target);
        else e.target.classList.add('drawn');
        io2.unobserve(e.target);
      });
    }, { threshold: 0.4 });
    document.querySelectorAll('[data-count], .timeline').forEach(function (el) { io2.observe(el); });
  }

  // Cookie consent + Google Analytics (loads only after the visitor agrees)
  var GA_ID = 'G-F1EZWZX7YB';
  var KEY = 'ps_cookie_consent';
  var bar = document.getElementById('cookie-bar');
  function loadGA() {
    if (window.__gaLoaded) return;
    window.__gaLoaded = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { dataLayer.push(arguments); };
    gtag('js', new Date());
    gtag('config', GA_ID, { anonymize_ip: true });
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    document.head.appendChild(s);
  }
  function clearGACookies() {
    document.cookie.split(';').forEach(function (c) {
      var n = c.split('=')[0].trim();
      if (/^_ga/.test(n)) {
        var host = location.hostname.replace(/^www\./, '');
        ['', '; domain=.' + host, '; domain=' + location.hostname].forEach(function (d) {
          document.cookie = n + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/' + d;
        });
      }
    });
  }
  function getConsent() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function setConsent(v) { try { localStorage.setItem(KEY, v); } catch (e) {} }
  var consent = getConsent();
  if (consent === 'granted') loadGA();
  else if (!consent && bar) bar.classList.add('show');
  if (bar) {
    bar.querySelector('[data-consent="accept"]').addEventListener('click', function () {
      setConsent('granted'); bar.classList.remove('show'); loadGA();
    });
    bar.querySelector('[data-consent="reject"]').addEventListener('click', function () {
      var had = getConsent() === 'granted';
      setConsent('denied'); bar.classList.remove('show'); clearGACookies();
      if (had) location.reload();
    });
  }
  document.querySelectorAll('[data-cookie-settings]').forEach(function (b) {
    b.addEventListener('click', function () { if (bar) bar.classList.add('show'); });
  });

  // Projects page: photos Rabih uploads in the admin dashboard
  var galleryGrid = document.getElementById('gallery-grid');
  if (galleryGrid && window.fetch) {
    var CAT_LABEL = { ev: 'Phoenix EV', solar: 'Phoenix Solar', smart: 'Phoenix Smart', maint: 'Phoenix Maintenance' };
    var CAT_TINT = { ev: 'rgba(0,122,255,.55)', solar: 'rgba(255,213,0,.55)', smart: 'rgba(229,57,53,.55)' };
    function esc(t) { var d = document.createElement('div'); d.textContent = t == null ? '' : String(t); return d.innerHTML; }
    fetch('/api/gallery').then(function (r) { return r.ok ? r.json() : { items: [] }; }).then(function (res) {
      var items = (res && res.items) || [];
      if (!items.length) return;
      var html = items.map(function (it) {
        var tint = CAT_TINT[it.category] ? ' style="--pm:' + CAT_TINT[it.category] + '"' : '';
        return '<article class="card project-card gallery-new" data-cat="' + esc(it.category) + '">' +
          '<div class="project-media"' + tint + '><img src="' + esc(it.thumb) + '" alt="' + esc(it.title) + '" loading="lazy"' +
          (it.width ? ' width="' + it.width + '" height="' + it.height + '"' : '') + '><span>' + esc(CAT_LABEL[it.category] || 'Phoenix Solutions') + '</span></div>' +
          '<div class="project-body"><h3>' + esc(it.title) + '</h3>' +
          (it.description ? '<p>' + esc(it.description) + '</p>' : '') +
          (it.area ? '<div class="project-meta"><span>' + esc(it.area) + '</span></div>' : '') +
          '</div></article>';
      }).join('');
      galleryGrid.insertAdjacentHTML('afterbegin', html);
      var active = document.querySelector('.filter-btn.active');
      if (active) active.click();
    }).catch(function () {});
  }

  // Footer year
  var y = document.getElementById('year');
  if (y) y.textContent = new Date().getFullYear();
})();
