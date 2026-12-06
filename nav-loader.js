/**
 * nav-loader.js
 * Loads nav.html into #nav-placeholder, then sets the active link
 * and re-initialises sticky nav + topbar.
 *
 * Usage: add ONE line inside <head> (before </head>):
 *   <script src="nav-loader.js"></script>
 *
 * And replace your topbar + <header class="nav"> block with:
 *   <div id="nav-placeholder"></div>
 */
(function () {
  /* ── 1. inject placeholder early so layout doesn't jump ── */
  document.addEventListener('DOMContentLoaded', function () {
    var placeholder = document.getElementById('nav-placeholder');
    if (!placeholder) return;

    fetch('nav.html')
      .then(function (r) { return r.text(); })
      .then(function (html) {
        placeholder.innerHTML = html;
        afterNavLoaded();
        if (typeof window._onNavLoaded === 'function') window._onNavLoaded();
      })
      .catch(function (err) {
        console.warn('nav-loader: could not load nav.html', err);
      });
  });

  function afterNavLoaded() {
    /* ── 2. mark active link based on current page ── */
    var page = location.pathname.split('/').pop() || 'index.html';
    document.querySelectorAll('.nav-links-center a').forEach(function (a) {
      var href = a.getAttribute('href') || '';
      if (href === page || href.split('#')[0] === page) {
        a.classList.add('active');
      }
    });

    /* ── 3. fixed nav: sits below topbar at rest, sticks to top on scroll ── */
    var nav = document.getElementById('mainNav');
    var topbar = document.getElementById('topbar');
    var ph = document.getElementById('nav-placeholder');

    if (nav) {
      /* reserve the nav's space in the layout so content doesn't slide under it
         (index.html overlays the hero, so it doesn't need the spacer) */
      var isIndex = (location.pathname.split('/').pop() || 'index.html') === 'index.html';
      if (ph && !isIndex) ph.style.height = '68px';

      function updNav() {
        var sy = window.scrollY;
        nav.classList.toggle('sticky', sy > 8);
        /* track the topbar as it scrolls away, so the nav follows it up
           and locks to the top exactly when the topbar is gone */
        if (topbar && topbar.style.display !== 'none') {
          var t = topbar.offsetHeight - sy;
          nav.style.top = (t > 0 ? t : 0) + 'px';
        } else {
          nav.style.top = '0px';
        }
        /* update dropdown panel position to stay aligned with nav bottom */
        var navBottom = nav.getBoundingClientRect().bottom;
        document.documentElement.style.setProperty('--nav-bottom', navBottom + 'px');
      }
      window.addEventListener('scroll', updNav, { passive: true });
      /* re-check position once the dynamic topbar text loads */
      if (topbar) {
        var tmo = setInterval(function () {
          if (topbar.style.opacity === '1' || topbar.style.display === 'none') {
            clearInterval(tmo);
            updNav();
          }
        }, 300);
        setTimeout(function () { clearInterval(tmo); updNav(); }, 5000);
      }
      updNav();
    }

    /* ── 4. topbar: respect localStorage close + fetch content ── */
    if (topbar) {
      if (localStorage.getItem('aera-topbar-closed') === '1') topbar.style.display = 'none';
      window.addEventListener('storage', function (e) {
        if (e.key === 'aera-topbar-closed') topbar.style.display = e.newValue === '1' ? 'none' : '';
      });
      /* fetch dynamic topbar text from Supabase */
      var SURL = 'https://vhyveinrqamzycixhjsu.supabase.co';
      var SKEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZoeXZlaW5ycWFtenljaXhoanN1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMzNDk3ODUsImV4cCI6MjEwODkyNTc4NX0.dQDb_5JD7ZUstWoOMdeDWVOynQ_ut9_mNu8yCO5XmPE';
      fetch(SURL + '/rest/v1/site_content?select=key,value&key=in.(topbar_text,topbar_active)', {
        headers: { 'apikey': SKEY, 'Authorization': 'Bearer ' + SKEY }
      })
        .then(function (r) { return r.json(); })
        .then(function (data) {
          var txt = (data || []).find(function (x) { return x.key === 'topbar_text'; });
          var act = (data || []).find(function (x) { return x.key === 'topbar_active'; });
          if (txt && txt.value) {
            var a = topbar.querySelector('a');
            if (a) a.textContent = txt.value;
          }
          if (act && act.value === 'false') {
            topbar.style.display = 'none';
          } else {
            var a = topbar.querySelector('a');
            if (a) a.style.visibility = '';
            topbar.style.opacity = '1';
          }
        })
        .catch(function () {
          /* on error, still reveal the fallback text */
          var a = topbar.querySelector('a');
          if (a) a.style.visibility = '';
          topbar.style.opacity = '1';
        });
    }

    /* ── 5. mobile burger menu ── */
    var icons = document.querySelector('.nav-icons-right');
    if (!icons) return;

    /* avoid duplicate if already injected */
    if (document.querySelector('.m-burger')) return;

    var bg = document.createElement('button');
    bg.className = 'm-burger'; bg.type = 'button';
    bg.setAttribute('aria-label', 'Open menu');
    bg.setAttribute('aria-expanded', 'false');
    bg.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
    icons.appendChild(bg);

    var mm = document.createElement('div');
    mm.className = 'm-menu';
    mm.setAttribute('aria-hidden', 'true');
    mm.innerHTML =
      '<div class="m-menu-head">' +
        '<a class="m-link" href="index.html"><img src="images/aera-logo-black.png" style="width:48px;height:auto" alt="AERA"></a>' +
        '<button class="m-close" type="button" aria-label="Close menu"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg></button>' +
      '</div>' +
      '<a class="m-link" href="shop.html">Shop</a>' +
      '<div class="m-sub">' +
        '<a href="shop.html#mist" onclick="try{sessionStorage.setItem(\'aera-shop-filter\',\'mist\')}catch(e){}">Hair &amp; Body Mists</a>' +
        '<a href="shop.html#soap" onclick="try{sessionStorage.setItem(\'aera-shop-filter\',\'soap\')}catch(e){}">Soaps</a>' +
        '<a href="shop.html#serum" onclick="try{sessionStorage.setItem(\'aera-shop-filter\',\'serum\')}catch(e){}">Body Serum</a>' +
      '</div>' +
      '<a class="m-link" href="about.html">About Us</a>' +
      '<a class="m-link" href="blog.html">Blog</a>' +
      '<a class="m-link" href="track-order.html">Track my order</a>' +
      '<a class="m-link" href="circle.html">AERA Circle</a>' +
      '<a class="m-link" href="reseller.html">Reseller Login</a>';
    document.body.appendChild(mm);

    function mo(open) {
      mm.classList.toggle('open', open);
      mm.setAttribute('aria-hidden', open ? 'false' : 'true');
      bg.setAttribute('aria-expanded', open ? 'true' : 'false');
      document.body.style.overflow = open ? 'hidden' : '';
    }
    bg.addEventListener('click', function () { mo(true); });
    mm.querySelector('.m-close').addEventListener('click', function () { mo(false); });
    mm.addEventListener('click', function (e) { if (e.target.closest('a')) mo(false); });
    window.addEventListener('resize', function () { if (innerWidth > 1024) mo(false); });
    window._mobileMenuClose = function () { mo(false); };

    /* ── 6. cart icon wiring - try immediately and retry if needed ── */
    function wireCart() {
      var cartBtn = document.querySelector('.cart-btn');
      if (cartBtn && window.openCart) {
        cartBtn.addEventListener('click', function (e) { e.preventDefault(); window.openCart(); });
        return true;
      }
      return false;
    }
    if (!wireCart()) {
      /* retry after page script has had time to define window.openCart */
      var retries = 0;
      var retryInterval = setInterval(function() {
        if (wireCart() || retries++ > 10) {
          clearInterval(retryInterval);
        }
      }, 50);
    }

    /* ── 6b. search icon wiring - try immediately and retry if needed ── */
    function wireSearch() {
      var searchBtn = document.querySelector('.nav-icon-btn[aria-label="Search"]');
      if (searchBtn && window._searchOpen) {
        searchBtn.addEventListener('click', window._searchOpen);
        return true;
      }
      return false;
    }
    if (!wireSearch()) {
      /* retry after page script has had time to define window._searchOpen */
      var retries = 0;
      var retryInterval = setInterval(function() {
        if (wireSearch() || retries++ > 10) {
          clearInterval(retryInterval);
        }
      }, 50);
    }

    /* ── 7. dynamic shop dropdown from Supabase ── */
    loadDynamicDropdown();
  }

  function loadDynamicDropdown() {
    var SUPA_URL = 'https://vhyveinrqamzycixhjsu.supabase.co';
    var SUPA_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZoeXZlaW5ycWFtenljaXhoanN1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMzNDk3ODUsImV4cCI6MjEwODkyNTc4NX0.dQDb_5JD7ZUstWoOMdeDWVOynQ_ut9_mNu8yCO5XmPE';

    function esc(s) {
      return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
      });
    }

    fetch(SUPA_URL + '/rest/v1/products?select=id,name,category&active=eq.true&order=created_at.asc', {
      headers: { 'apikey': SUPA_KEY, 'Authorization': 'Bearer ' + SUPA_KEY }
    })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (!Array.isArray(data)) return;
        var mists  = data.filter(function (p) { return p.category === 'mist'; });
        var soaps  = data.filter(function (p) { return p.category === 'soap'; });
        var serums = data.filter(function (p) { return p.category === 'serum'; });

        var panel = document.querySelector('.nav-dropdown .dropdown-panel');
        if (!panel) return;

        var html = '';

        if (mists.length) {
          var mb = mists.filter(function (p) { return /bundle/i.test(p.name); });
          var mh = mists.filter(function (p) { return !(/bundle/i.test(p.name)) && /him|after hours|open windows/i.test(p.name); });
          var mr = mists.filter(function (p) { return !(/bundle/i.test(p.name)) && !(/him|after hours|open windows/i.test(p.name)); });
          html += '<div class="dropdown-col"><p class="dropdown-heading">Hair &amp; Body Mists</p><div class="dropdown-col-scroll">';
          if (mr.length) { html += '<details class="dd-accordion"><summary>For Her</summary><div class="dd-accordion-body">'; mr.forEach(function (p) { html += '<a href="product.html?p=' + p.id + '">' + esc(p.name) + '</a>'; }); html += '</div></details>'; }
          if (mh.length) { html += '<details class="dd-accordion"><summary>For Him</summary><div class="dd-accordion-body">'; mh.forEach(function (p) { html += '<a href="product.html?p=' + p.id + '">' + esc(p.name) + '</a>'; }); html += '</div></details>'; }
          if (mb.length) { html += '<a href="shop.html#bundle" onclick="try{sessionStorage.setItem(\'aera-shop-filter\',\'bundle\')}catch(e){}" class="dd-bundle-link">Bundles</a>'; }
          html += '</div></div>';
        }

        if (soaps.length) {
          html += '<div class="dropdown-col"><p class="dropdown-heading">Soaps</p>';
          soaps.forEach(function (p) { html += '<a href="product.html?p=' + p.id + '">' + esc(p.name) + '</a>'; });
          html += '</div>';
        }

        if (serums.length) {
          html += '<div class="dropdown-col"><p class="dropdown-heading">Body Serum</p>';
          serums.forEach(function (p) { html += '<a href="product.html?p=' + p.id + '">' + esc(p.name) + '</a>'; });
          html += '</div>';
        }

        html += '<div class="dropdown-col dropdown-featured"><p class="dropdown-heading">Featured</p><p class="dropdown-sub">New arrivals and bestsellers from AERA.</p><a href="shop.html" class="dropdown-cta">Shop All</a></div>';

        panel.innerHTML = html;
        panel.style.display = '';
      })
      .catch(function () {});
  }

})();
