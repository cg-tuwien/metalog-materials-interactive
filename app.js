(function () {
  'use strict';
  var nav = document.getElementById('nav');
  var main = document.getElementById('main');
  var toggle = document.getElementById('navtoggle');
  var figs = [], byKey = {}, talk = [], open = {}, lastTabs = null;
  var entries = [];         // the viewer and vector entries in the order of the sidebar (for preloading)
  var split = false;        // split view on or off; kept while browsing
  var jeri = [];            // the JERI viewers on the page: one, or two in split view
  var watch = 0;            // number of the current zoom/pan watcher; a new number ends the old one
  // a device whose main pointer is a finger: hint texts speak of fingers
  var coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  var lastTouch = 0;        // time of the last touch, to tell a double tap from a double click
  var finger = 'always';    // what one finger does on an image: see TOUCH_ONE_FINGER in the build script
  var pinch = { z: 1, base: null };   // touch zoom of the image viewer: factor, and the view to return to

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function href(f, v) { return '#' + f.key + (v && v.id ? '/' + v.id : ''); }

  // Sections marked "local" (the presentation videos) exist only when the page is
  // opened on the machine that serves it.
  var local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

  function buildNav(sections) {
    var meta = el('div', 'navmeta');
    ['.top .authors', '.top .links'].forEach(function (q) { var n = document.querySelector(q); if (n) meta.appendChild(n.cloneNode(true)); });
    nav.appendChild(meta);
    // One look per level. Level 1 (bold): the name of a section; it opens the page of the
    // section, or the first entry of its group. Level 2: the entries. Level 3: their
    // sub-entries. A small label stands over a kind of entries inside a group.
    sections.forEach(function (s) {
      if (s.local && !local) return;
      if (!s.figures.length) return;
      var h = el('h2'), top = el('a', 'navtop', s.title), band = null;
      top.href = href(s.figures[0], s.figures[0].views[0]);
      h.appendChild(top); nav.appendChild(h);
      if (s.single) { var page = s.figures[0]; figs.push(page); byKey[page.key] = page; h.id = 'nav-' + page.key; return; }
      var ul = el('ul');
      s.figures.forEach(function (f) {
        figs.push(f); byKey[f.key] = f;
        f.views.forEach(function (v) { if (v.video) talk.push({ f: f, v: v }); else if (!v.demo && !v.page && !v.gallery) entries.push(v); });
        if (f.group && f.group !== band) { band = f.group; ul.appendChild(el('li', 'band', band)); }
        var li = el('li', f.num ? null : 'nonum'); li.id = 'nav-' + f.key;
        var a = el('a', 'fig'); a.href = href(f, f.views[0]);
        if (f.num) a.appendChild(el('span', 'num', f.num));
        a.appendChild(el('span', 'ttl', f.title));
        if (f.views.length > 1) {
          a.appendChild(el('span', 'caret', '▶'));
          a.addEventListener('click', function (ev) {
            // a second click on the current entry folds its list
            if (li.classList.contains('cur')) { ev.preventDefault(); open[f.key] = !open[f.key]; mark(); }
          });
          var subs = el('ul', 'subs'), group = null;
          f.views.forEach(function (v) {
            if (v.group && v.group !== group) { group = v.group; subs.appendChild(el('li', 'grp', group)); }
            var sl = el('li');
            var sa = el('a', 'sub' + (v.mono ? ' mono' : ''), v.label);
            sa.href = href(f, v); sa.dataset.view = v.id;
            sl.appendChild(sa); subs.appendChild(sl);
          });
          li.appendChild(a); li.appendChild(subs);
        } else {
          li.appendChild(a);
        }
        ul.appendChild(li);
      });
      nav.appendChild(ul);
    });
  }

  var cur = { f: null, v: null };
  function mark() {
    figs.forEach(function (f) {
      var li = document.getElementById('nav-' + f.key);
      li.classList.toggle('cur', f === cur.f);
      li.classList.toggle('open', !!open[f.key]);
      Array.prototype.forEach.call(li.querySelectorAll('a.sub'), function (a) {
        a.classList.toggle('cur', f === cur.f && a.dataset.view === cur.v.id);
      });
    });
  }

  // Preloading. Images the visitor is likely to open next are fetched in the background,
  // nearest first, PRE_PARALLEL at a time and with low priority; the viewer and the demos
  // then find them in the cache of the browser. The images of the demo that is open come
  // PRE_PARALLEL_DEMO at a time: they are many small files, and what limits them is the
  // time a server takes per request (TU server: 0.19 s; 501 frames took 50 s two at a
  // time, 18 s six at a time, measured 2026-12-06). A new list replaces the pending one, so
  // the downloads follow the visitor; a download in progress is given up if its image is
  // not among the first PRE_KEEP of the new list, so that it does not hold up what is
  // needed now. Nothing is preloaded when the browser asks to save data or reports a 2G
  // connection.
  var PRE_PARALLEL = 2;     // downloads at a time
  var PRE_PARALLEL_DEMO = 6;   // ... for the images of the open demo (the list given with keep)
  var PRE_AHEAD = 2;        // viewer entries before and after the current one
  var PRE_KEEP = 12;        // a download in progress continues if it is this near the front of a new list
  var pre = { queue: [], busy: 0, seen: {}, calls: 0, loaded: 0, active: [], keep: false, tail: [], own: 0 };
  // The fetched images of a demo are held here (keep = true): the demo draws from them and
  // asks for no file again. Otherwise a fetched file lives in the cache of the browser,
  // which asks the server again once the cache life of the file has run out (short for a
  // file that was changed on the server a short while ago): a request for every picture.
  var held = {};
  var conn = navigator.connection || {};
  var preOff = !!conn.saveData || /(^|-)2g$/.test(conn.effectiveType || '');
  function preload(urls, keep) {
    pre.calls++;
    if (preOff) return;
    pre.keep = !!keep;
    // fetched before without being held (as an entry of the viewer): once more, from the cache
    if (keep) urls.forEach(function (u) { if (pre.seen[u] && got[u] && !held[u]) pre.seen[u] = false; });
    var front = urls.slice(0, PRE_KEEP), listed = {};
    urls.forEach(function (u) { listed[u] = true; });
    // (a list with nothing new in it leaves the downloads under way alone: the files for later)
    if (urls.some(function (u) { return u && !pre.seen[u]; })) pre.active = pre.active.filter(function (img) {
      if (front.indexOf(img.__url) >= 0) return true;
      img.onload = img.onerror = null; img.src = '';      // gives the download up
      pre.seen[img.__url] = false; pre.busy--;
      return false;
    });
    // after the list: the files for later (pre.tail, the images of the other demos)
    pre.queue = urls.filter(function (u) { return u && !pre.seen[u]; });
    pre.own = keep ? pre.queue.length : 0;     // so many at the front of the queue belong to the open demo
    pre.queue = pre.queue.concat(pre.tail.filter(function (u) { return u && !pre.seen[u] && !listed[u]; }));
    pump();
  }
  function pump() {
    while (pre.queue.length && pre.busy < (pre.own > 0 ? PRE_PARALLEL_DEMO : PRE_PARALLEL)) {
      var u = pre.queue.shift();
      if (pre.own > 0) pre.own--;
      if (pre.seen[u]) continue;
      pre.seen[u] = true; pre.busy++;
      var img = new Image();
      img.fetchPriority = 'low'; img.__url = u; img.__keep = pre.keep;
      img.onload = img.onerror = done;
      pre.active.push(img);
      img.src = u;
    }
  }
  function done(e) {
    var ok = !e || e.type !== 'error';
    if (ok && this.__keep) held[this.__url] = this;
    arrived(this.__url, ok);
    var k = pre.active.indexOf(this);
    if (k >= 0) pre.active.splice(k, 1);
    pre.busy--; pre.loaded++; pump();
  }
  window.MMPreload = preload;
  window.MMPreloadState = pre;

  // Which image files have arrived, whoever fetched them (the preloading above, a demo, a
  // probe started here), and the sign shown in a box whose image has not. An image element
  // for an address that is already being fetched shares that download.
  var got = {}, lost = {}, askers = {}, hearers = [];
  function arrived(u, ok) {
    if (ok === false) { if (!got[u]) lost[u] = true; } else { got[u] = true; delete lost[u]; }
    var a = askers[u] || []; delete askers[u];
    a.forEach(function (f) { f(); });
    hearers.slice().forEach(function (f) { f(u); });
  }
  function whenArrived(u, f) {
    if (got[u] || lost[u]) { f(); return; }
    if (askers[u]) { askers[u].push(f); return; }
    askers[u] = [f];
    var img = new Image();
    img.onload = function () { arrived(u); }; img.onerror = function () { arrived(u, false); };
    img.src = u;
  }
  // The sign in the middle of a box (which must be a positioned element): "wait" shows it
  // after 250 ms unless "done" came first, "fail" replaces it by a message.
  function loadPill(box) {
    var node = el('div', 'loadpill'), timer = 0;
    node.setAttribute('role', 'status'); box.appendChild(node);
    function set(text, cls) { clearTimeout(timer); timer = 0; node.textContent = text; node.className = 'loadpill' + cls; }
    return {
      wait: function () {
        if (timer || node.className === 'loadpill on') return;
        node.className = 'loadpill';
        timer = setTimeout(function () { set('Loading …', ' on'); }, 250);
      },
      done: function () { set('', ''); },
      // something was shown, something newer is still on its way: the wait starts again
      again: function () { set('', ''); timer = setTimeout(function () { set('Loading …', ' on'); }, 250); },
      fail: function () { set('The image could not be loaded.', ' on bad'); }
    };
  }
  // The note in the corner of a box while the files "urls" of a demo are being fetched:
  // how many of them have arrived. Returns the function that ends it.
  function loadNote(box, urls, word) {
    if (preOff) return function () {};       // nothing is fetched ahead (data saver, 2G)
    var node = el('div', 'loadnote'); box.appendChild(node);
    function count() {
      if (!document.contains(node)) { stop(); return; }
      var n = 0; urls.forEach(function (u) { if (got[u]) n++; });
      if (n >= urls.length) { node.className = 'loadnote'; stop(); return; }
      node.textContent = 'Loading ' + word + ': ' + n + ' of ' + urls.length; node.className = 'loadnote on';
    }
    function stop() { var k = hearers.indexOf(count); if (k >= 0) hearers.splice(k, 1); }
    hearers.push(count);
    setTimeout(count, 0);      // the box is put into the page by the caller
    return stop;
  }
  window.MMLoad = { has: function (u) { return !!got[u]; }, failed: function (u) { return !!lost[u]; }, mark: arrived, when: whenArrived, pill: loadPill, note: loadNote,
    image: function (u) { return held[u] || null; },
    // fetch an image now (not in the queue of the preloading) and hold it: f(image), or f(null) if it fails
    need: function (u, f) {
      if (held[u]) { f(held[u]); return; }
      var img = new Image();
      img.onload = function () { held[u] = img; arrived(u); f(img); };
      img.onerror = function () { arrived(u, false); f(null); };
      img.src = u;
    } };
  // The image files of an entry: the tabs of a viewer, a vector figure, or every image
  // named in the settings of a demo. Videos are not preloaded.
  function filesOf(v) {
    if (v.tabs) return v.tabs.map(function (t) { return t.src; });
    if (v.svg) return [v.svg];
    var out = [];
    (function walk(o) {
      if (typeof o === 'string') { if (/^(img|demo)\/.+\.(png|webp|jpe?g|svg)$/.test(o)) out.push(o); }
      else if (o && typeof o === 'object') Object.keys(o).forEach(function (k) { walk(o[k]); });
    })(v.cfg);
    return out;
  }
  // What to preload at an entry, nearest first; the list is long on purpose, the queue
  // fetches it two files at a time with low priority and a new entry replaces it.
  // Viewer: its other images, then the entries after and before it in the order of the
  // sidebar (PRE_AHEAD on each side), then the remaining entries of the same figure.
  // Demo: what the demo itself names (demos.js, MMDemos.files), else all images of all its
  // entries. Overview: the pictures of its tiles' targets, first of all the material
  // interpolation, the entry most visitors open next.
  function plan(f, v) {
    var list = [], k, j;
    if (v.video || v.gallery) return list;
    if (v.page) return list;          // (the overview: only the files for later, see later())
    if (v.demo) {
      var own = window.MMDemos.files && window.MMDemos.files(v);
      if (own) return own;
      f.views.forEach(function (x) { list = list.concat(filesOf(x)); });
      return list;
    }
    var i = entries.indexOf(v);
    list = filesOf(v);
    for (k = 1; k <= PRE_AHEAD; k++) {
      for (j = 0; j < 2; j++) {
        var x = entries[j ? i - k : i + k];
        if (x) list = list.concat(filesOf(x));
      }
    }
    var at = f.views.indexOf(v);
    f.views.map(function (x, n) { return [Math.abs(n - at), x]; }).sort(function (a, b) { return a[0] - b[0]; })
      .forEach(function (q) { if (q[0] > PRE_AHEAD) list = list.concat(filesOf(q[1])); });
    return list;
  }

  // The files for later: on the overview and in a demo, the images of all (other) demos are
  // fetched as early as possible, in the order of the menu from the open demo on; the
  // files of the open demo itself come first (its own list). A demo opened next then
  // finds its images there.
  function later(f, v) {
    if (!(v.demo || (v.page && f.key === 'overview'))) return [];
    var all = [], list = [];
    figs.forEach(function (g) { g.views.forEach(function (x) { if (x.demo) all.push(x); }); });
    var at = all.indexOf(v);
    all.slice(at + 1).concat(all.slice(0, Math.max(at, 0))).forEach(function (x) {
      list = list.concat((window.MMDemos.files && window.MMDemos.files(x)) || filesOf(x));
    });
    return list;
  }

  // fn is called once all images inside node have arrived or failed (or after 10 s)
  function afterImages(node, fn) {
    var imgs = Array.prototype.filter.call(node.querySelectorAll('img'), function (i) { return !i.complete; });
    var left = imgs.length, done = false;
    function go() { if (!done) { done = true; fn(); } }
    if (!left) { go(); return; }
    imgs.forEach(function (i) { i.addEventListener('load', one); i.addEventListener('error', one); });
    function one() { if (--left === 0) go(); }
    setTimeout(go, 10000);
  }

  function route() {
    if ((location.hash === '#slideshow' || (only && !only.opened)) && slides.length) {   // direct start of the slideshow
      if (only) only.opened = true;
      if (!cur.f) { cur = { f: figs[0], v: figs[0].views[0] }; open[cur.f.key] = true; show(cur.f, cur.v); mark(); }
      startShow();
      return;
    }
    var m = /^#([^\/]+)(?:\/(.+))?$/.exec(decodeURIComponent(location.hash));
    var f = m && byKey[m[1]];
    if (!f) {
      if (location.hash && location.hash !== '#') { fail('No such entry: ' + location.hash); return; }
      f = figs[0];
    }
    var v = f.views[0];
    if (m && m[2]) {
      v = f.views.filter(function (x) { return x.id === m[2]; })[0];
      if (!v) { fail('No such entry in ' + f.short + ': ' + m[2]); return; }
    }
    var changedFig = cur.f !== f;
    cur = { f: f, v: v };
    if (changedFig) { open = {}; open[f.key] = true; }
    var calls = pre.calls;
    // (setting picturesFirst: on the overview the files for later wait for its own pictures)
    var first = picturesFirst && v.page && f.key === 'overview';
    pre.tail = first ? [] : later(f, v);
    show(f, v);
    if (pre.calls === calls) preload(plan(f, v), !!v.demo || !!v.page);   // a demo that orders its own preload keeps it
    if (first) afterImages(main, function () { if (cur.f === f && cur.v === v) { pre.tail = later(f, v); preload([], true); } });
    mark();
    nav.classList.remove('open'); toggle.setAttribute('aria-expanded', 'false');
    var a = nav.querySelector('a.sub.cur') || nav.querySelector('li.cur > a.fig') || nav.querySelector('h2.cur');
    if (a && a.scrollIntoView) a.scrollIntoView({ block: 'nearest' });
  }

  // Empty the main area. A JERI viewer is unmounted first and its WebGL context is given
  // up explicitly: browsers allow about 16 live contexts and free unused ones only later.
  function clear() {
    watch++;
    var old = document.getElementById('viewer');
    if (old) {
      Array.prototype.forEach.call(old.querySelectorAll('canvas'), function (c) {
        var gl = null;
        try { gl = c.getContext('webgl') || c.getContext('experimental-webgl'); } catch (e) { /* canvas has another context type */ }
        var ext = gl && gl.getExtension('WEBGL_lose_context');
        if (ext) ext.loseContext();
      });
      var halves = old.querySelectorAll('.half');
      Array.prototype.forEach.call(halves.length ? halves : [old], function (r) { ReactDOM.unmountComponentAtNode(r); });
    }
    jeri = []; pinch = { z: 1, base: null };
    if (viewWatch) { viewWatch.disconnect(); viewWatch = null; }
    viewPills = [];
    main.textContent = '';
    lastTabs = null;
  }

  // Zoom and pan of the JERI viewers. JERI has no split view and no event for a changed
  // view, but each viewer can report and set its transformation: every frame the two
  // viewers are compared and the one that moved is copied to the other. "carry" is a
  // transformation to set once the images are there (the view before split was toggled).
  function watchViews(carry) {
    var me = ++watch, last = [], n = 0;
    function key(v) { return v.imageFrame ? Array.prototype.join.call(v.imageFrame.getTransformation().data, ',') : null; }
    (function tick() {
      if (me !== watch) return;
      // a viewer learns about its image frame only when it renders again
      if (n++ % 20 === 0) jeri.forEach(function (v) { v.forceUpdate(); });
      var k = jeri.map(key);
      if (k.length && k.every(Boolean)) {
        if (carry) {
          jeri.forEach(function (v) { v.setTransformation(carry); });
          carry = null; k = jeri.map(key);
        } else if (k.length === 2 && k[0] !== k[1]) {
          var from = (last[1] != null && k[1] !== last[1] && k[0] === last[0]) ? 1 : 0;
          jeri[1 - from].setTransformation(jeri[from].imageFrame.getTransformation());
          k[1 - from] = k[from];
        }
        if (k.length < 2 && !carry) return;   // a single viewer needs no watching
      }
      last = k;
      requestAnimationFrame(tick);
    })();
  }

  function fail(msg) {
    clear();
    main.appendChild(el('p', 'err', msg));
  }

  // Icons of the buttons above the viewer, drawn on a 20 x 20 grid. The name of the
  // button is its tooltip and its label for screen readers.
  var ICONS = {
    prev: '<path d="M12.5 4.5 7 10l5.5 5.5"/>',
    next: '<path d="M7.5 4.5 13 10l-5.5 5.5"/>',
    split: '<rect x="2.5" y="4" width="15" height="12" rx="2"/><path d="M10 4v12"/>',
    help: '<circle cx="10" cy="10" r="7.5"/><path d="M7.7 8.1a2.4 2.4 0 1 1 3.6 2.1c-.8.5-1.3 1-1.3 1.8"/><path d="M10 14.4v.1"/>'
  };
  function icon(node, name, label, tip) {
    node.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true">' + ICONS[name] + '</svg>';
    node.setAttribute('aria-label', label); node.title = tip || label;
  }

  function heading(head, f, v, steps, i, tool, help) {
    head.textContent = '';
    head.appendChild(el('h1', null, f.head));
    if (v.label) head.appendChild(el('span', 'sel' + (v.mono ? ' mono' : ''), v.label));     // the subtitle
    head.classList.toggle('sub', !!v.label);
    var n = steps.length, right = el('div', 'headright');
    if (tool) right.appendChild(tool);
    if (help) {
      // how to use the box: a button that shows the text (also its tooltip), in place of a
      // line of text under every figure
      var hb = el('button', 'toggle ib'), pop = el('div', 'helppop', help);
      hb.type = 'button'; icon(hb, 'help', 'Controls', help); hb.setAttribute('aria-expanded', 'false'); pop.hidden = true;
      var showHelp = function (on) { pop.hidden = !on; hb.setAttribute('aria-expanded', on ? 'true' : 'false'); };
      hb.addEventListener('click', function () { showHelp(pop.hidden); });
      hb.addEventListener('blur', function () { showHelp(false); });
      right.appendChild(hb); head.appendChild(pop);
    }
    if (n > 1) {
      var step = el('div', 'step');
      var p = el('a', i > 0 ? '' : 'off'); if (i > 0) p.href = href(steps[i - 1].f, steps[i - 1].v);
      var q = el('a', i < n - 1 ? '' : 'off'); if (i < n - 1) q.href = href(steps[i + 1].f, steps[i + 1].v);
      icon(p, 'prev', 'Previous'); icon(q, 'next', 'Next');
      step.appendChild(p); step.appendChild(el('span', null, (i + 1) + ' / ' + n)); step.appendChild(q);
      right.appendChild(step);
    }
    if (right.firstChild) head.appendChild(right);
    document.title = f.short + (v.label ? ', ' + v.label : '') + ' | Metalog Materials';
  }

  // Wheel zoom has one direction and one speed on the page: a wheel event whose deltaY
  // has the sign wheelIn zooms in (-1 as in map viewers), by 1.001 to the power wheelGain
  // per pixel of wheel travel (both set in the build script). A pinch on a trackpad comes
  // as wheel events with the Ctrl key set (Chrome, Firefox): spreading the fingers zooms
  // in, by 1 % per unit, the usual measure. JERI itself zooms in for a positive deltaY, by
  // 1.001 per pixel: its wheel events are replaced by events that give the wanted zoom in
  // its measure before it sees them. If JERI does not use the event, the original keeps
  // its effect and scrolls the page.
  var wheelIn = -1, wheelGain = 1;
  var picturesFirst = false;   // see PICTURES_FIRST in the build script
  function wheelPixels(e) { return e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1); }
  // the zoom of a wheel event as pixels in JERI's measure: positive zooms in, 1.001 per pixel
  function zoomPixels(e) { return e.ctrlKey ? -10 * wheelPixels(e) : wheelIn * wheelGain * wheelPixels(e); }
  function turnWheel(e) {
    if (e.__turned) return;
    e.stopPropagation();
    var c = new WheelEvent('wheel', {
      bubbles: true, cancelable: true, view: window, clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY,
      deltaX: 0, deltaY: zoomPixels(e), deltaZ: 0, deltaMode: 0,
      ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey
    });
    c.__turned = true;
    if (!e.target.dispatchEvent(c)) e.preventDefault();
  }

  // JERI takes the wheel, dragging and the number keys only while it has the keyboard
  // focus, which it gets by a click. The page gives it the focus as soon as the pointer
  // moves over it (in split view: the half under the pointer), so no click is needed.
  function wake(e) {
    var halves = this.querySelectorAll('.half'), k = halves.length && halves[1].contains(e.target) ? 1 : 0;
    var box = jeri[k] && jeri[k].mainContainer;
    if (box && document.activeElement !== box) box.focus({ preventScroll: true });
  }

  // Touch on a zoomable box. Two fingers zoom and move the content; a double tap zooms in
  // or resets. One finger, by the setting "finger": it moves the content always, or only
  // while it is zoomed, or never; where it does not, the browser scrolls the page.
  // "api" does the work: zoomed(), begin(x, y), zoomBy(factor, x, y), moveTo(x, y), end(),
  // settle() after a pinch, tap2(x, y). "accept" says whether a touch on a node counts.
  function touchView(node, api, accept) {
    var g = null, tap = null;
    function pts(e) { return Array.prototype.map.call(e.touches, function (t) { return [t.clientX, t.clientY]; }); }
    function mid(p) { return [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2]; }
    function gap(p) { return Math.max(1, Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1])); }
    node.addEventListener('touchstart', function (e) {
      lastTouch = Date.now();
      if (accept && !accept(e.target)) { g = null; return; }
      var p = pts(e);
      if (p.length === 1) {
        g = { n: 1, p: p[0], at: Date.now(), still: true, on: false, free: false };
      } else if (p.length === 2) {
        if (e.cancelable) e.preventDefault();
        if (g && g.on) api.end();
        var c = mid(p);
        g = { n: 2, d: gap(p), on: true, still: false };
        api.begin(c[0], c[1]);
      } else if (g && g.on) { api.end(); g = null; }
    }, { passive: false });
    node.addEventListener('touchmove', function (e) {
      if (!g) return;
      var p = pts(e);
      if (g.n === 2 && p.length === 2) {
        if (e.cancelable) e.preventDefault();
        var c = mid(p), d = gap(p);
        api.zoomBy(d / g.d, c[0], c[1]); api.moveTo(c[0], c[1]);
        g.d = d;
      } else if (g.n === 1 && p.length === 1) {
        if (Math.hypot(p[0][0] - g.p[0], p[0][1] - g.p[1]) > 6) g.still = false;
        if (g.free) return;                                   // the browser scrolls the page
        if (!g.on) {
          if (g.still) return;
          if (finger === 'never' || (finger === 'zoomed' && !api.zoomed()) || !e.cancelable) { g.free = true; return; }
          g.on = true; api.begin(g.p[0], g.p[1]);
        }
        if (e.cancelable) e.preventDefault();
        api.moveTo(p[0][0], p[0][1]);
      }
    }, { passive: false });
    function finish(e) {
      lastTouch = Date.now();
      if (!g) return;
      var p = pts(e);
      // Only where one finger cannot move an unzoomed image must a pinch that ends unzoomed
      // return to the first view; otherwise the image stays where the fingers left it.
      if (g.on) { api.end(); if (g.n === 2 && api.settle && finger === 'zoomed') api.settle(); }
      if (p.length === 1 && g.n === 2) { g = { n: 1, p: p[0], at: 0, still: false, on: false, free: false }; return; }
      if (p.length === 0 && g.n === 1 && g.still && e.type === 'touchend' && Date.now() - g.at < 350) {
        if (tap && Date.now() - tap.at < 400 && Math.hypot(tap.p[0] - g.p[0], tap.p[1] - g.p[1]) < 40) {
          if (e.cancelable) e.preventDefault();
          api.tap2(g.p[0], g.p[1]); tap = null;
        } else tap = { at: Date.now(), p: g.p };
      }
      if (p.length === 0) g = null;
    }
    node.addEventListener('touchend', finish, { passive: false });
    node.addEventListener('touchcancel', finish, { passive: false });
    // Safari reports a pinch as gesture events: on a trackpad these are all there is, and
    // the pinch zooms the content here; on a touch screen they come on top of the touch
    // events above and are only kept from zooming the whole page.
    var spread = 0;
    node.addEventListener('gesturestart', function (e) {
      if (accept && !accept(e.target)) return;
      e.preventDefault();
      if (g || Date.now() - lastTouch < 800) return;
      spread = e.scale || 1; api.begin(e.clientX, e.clientY);
    });
    node.addEventListener('gesturechange', function (e) {
      if (!spread) return;
      e.preventDefault();
      var now = e.scale || 1;
      api.zoomBy(now / spread, e.clientX, e.clientY); spread = now;
    });
    node.addEventListener('gestureend', function () { if (spread) { spread = 0; api.end(); } });
  }

  // The hint under a box for touch screens, by the setting "finger".
  function fingerHint(what, back) {
    return (finger === 'always' ? 'One finger moves the ' + what + ', two fingers zoom it'
      : finger === 'zoomed' ? 'Two fingers zoom and move the ' + what + ', one finger moves it while it is zoomed'
      : 'Two fingers zoom and move the ' + what) + ', a double tap zooms in or ' + back + '.';
  }

  // Touch zoom of the image viewer. JERI knows the mouse only, so the gestures are passed
  // on as the mouse and wheel events it handles itself: a drag for the movement, wheel
  // steps at the point between the fingers for the zoom (it zooms by 1.001 per pixel).
  // The view before the first gesture is kept, to return to it.
  function viewerTouch(viewer) {
    var k = 0, target = null;
    function fire(node, type, x, y, more) {
      var o = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, button: 0 };
      for (var q in (more || {})) o[q] = more[q];
      var ev = type === 'wheel' ? new WheelEvent(type, o) : new MouseEvent(type, o);
      ev.__turned = true;                                     // not to be turned round by turnWheel
      node.dispatchEvent(ev);
    }
    function reset() {
      if (pinch.base) jeri.forEach(function (v) { v.setTransformation(pinch.base); });
      pinch.z = 1;
    }
    touchView(viewer, {
      zoomed: function () { return pinch.z > 1.02; },
      begin: function (x, y) {
        var halves = viewer.querySelectorAll('.half');
        target = document.elementFromPoint(x, y);
        k = halves.length && halves[1].contains(target) ? 1 : 0;
        var v = jeri[k]; if (!v) return;
        if (v.mainContainer && document.activeElement !== v.mainContainer) v.mainContainer.focus({ preventScroll: true });
        if (!pinch.base) { v.forceUpdate(); if (v.imageFrame) { pinch.base = v.imageFrame.getTransformation(); pinch.z = 1; } }
        fire(target, 'mousedown', x, y);
      },
      zoomBy: function (r, x, y) {
        var z = Math.min(40, Math.max(1, pinch.z * r)), step = z / pinch.z;
        if (target && step !== 1) fire(target, 'wheel', x, y, { deltaY: Math.log(step) / Math.log(1.001), deltaMode: 0 });
        pinch.z = z;
      },
      moveTo: function (x, y) { fire(document, 'mousemove', x, y); },
      end: function () { fire(document, 'mouseup', 0, 0); },
      settle: function () { if (pinch.z <= 1.02) reset(); },
      tap2: function (x, y) {
        if (pinch.z > 1.02) { reset(); return; }
        this.begin(x, y); this.zoomBy(2.5, x, y); this.end();
      }
    }, function (node) { return node.tagName === 'CANVAS'; });
  }

  // The image viewer shows nothing while an image is on its way (and the image before it
  // when another tab was chosen). JERI does not report this, but the chosen tab of each
  // viewer can be read from its tab row, and whether its image has arrived is known here.
  var viewPills = [], viewWatch = null;
  function viewerLoading() {
    var viewer = document.getElementById('viewer');
    if (!viewer || !cur.v || !cur.v.tabs) return;
    var halves = viewer.querySelectorAll('.half'), roots = halves.length ? halves : [viewer];
    Array.prototype.forEach.call(roots, function (root, k) {
      var pill = viewPills[k]; if (!pill) return;
      var tabs = root.querySelectorAll('a.sc-EHOje'), at = 0;
      Array.prototype.forEach.call(tabs, function (a, i) { if (a.classList.contains('gjDJFD')) at = i; });
      var t = cur.v.tabs[Math.min(at, cur.v.tabs.length - 1)], u = t && t.src;
      if (!u || got[u]) pill.done();
      else if (lost[u]) pill.fail();
      else { pill.wait(); whenArrived(u, viewerLoading); }
    });
  }

  function show(f, v) {
    if (v.demo) { showDemo(f, v); return; }
    if (v.video) { showVideo(f, v); return; }
    if (v.svg) { showVector(f, v); return; }
    if (v.page) { showPage(f, v); return; }
    if (v.gallery) { showGallery(f, v); return; }
    var steps = f.views.map(function (x) { return { f: f, v: x }; });
    var two = split && v.tabs.length > 1;
    var tabs = (two ? 'split|' : '') + v.tabs.map(function (t) { return t.t; }).join('|');
    var keep = lastTabs === tabs && document.getElementById('viewer');
    var head, under, cap, viewer, carry = null;
    if (!keep) {
      // split view switched on or off for the same images: keep zoom and pan
      if (lastTabs && lastTabs.replace(/^split\|/, '') === tabs.replace(/^split\|/, '') && jeri[0] && jeri[0].imageFrame) {
        carry = jeri[0].imageFrame.getTransformation();
      }
      var kept = carry ? pinch : null;
      clear();
      if (kept) pinch = kept;
      head = el('div', 'fighead'); head.id = 'fighead';
      viewer = el('div'); viewer.id = 'viewer';
      viewer.addEventListener('wheel', turnWheel, { capture: true, passive: false });
      viewer.addEventListener('mousemove', wake);
      viewerTouch(viewer);
      if (two) { viewer.className = 'split'; viewer.appendChild(el('div', 'half')); viewer.appendChild(el('div', 'half')); }
      under = el('div', 'under'); under.id = 'under';
      cap = el('p', 'caption'); cap.id = 'caption';
      var wrap = el('div', 'viewwrap'), layer = el('div', 'loadlayer');
      wrap.appendChild(viewer); wrap.appendChild(layer);
      viewPills = (two ? [0, 1] : [0]).map(function () { return loadPill(layer.appendChild(el('div'))); });
      if (viewWatch) viewWatch.disconnect();
      if (window.MutationObserver) {
        viewWatch = new MutationObserver(viewerLoading);          // JERI marks the chosen tab by a class
        viewWatch.observe(viewer, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
      }
      main.appendChild(head); main.appendChild(wrap); main.appendChild(under); main.appendChild(cap);
    } else {
      head = document.getElementById('fighead'); under = document.getElementById('under');
      cap = document.getElementById('caption'); viewer = document.getElementById('viewer');
    }
    var tool = null;
    if (v.tabs.length > 1) {
      tool = el('button', 'toggle ib'); tool.type = 'button';
      tool.setAttribute('aria-pressed', two ? 'true' : 'false');
      icon(tool, 'split', 'Split view', 'Split view: two viewers side by side with shared zoom and pan');
      tool.addEventListener('click', function () { split = !split; show(cur.f, cur.v); document.querySelector('#fighead .toggle').focus(); });
    }
    var k = v.tabs.length;
    // JERI numbers the tabs 1-9 and gives the tenth the key 0
    var help = coarse ? (k > 1 ? 'Tap a name to switch images. ' : '') + fingerHint('image', 'back') + (two ? ' Zoom and position are shared by both halves.' : '')
      : (k > 1 ? 'Keys 1–' + Math.min(k, 9) + (k > 9 ? ' and 0' : '') + ' switch images' + (two ? ' in the half under the pointer' : '') + '. ' : '') +
        'Wheel zooms, drag moves' + (two ? ', both halves together' : '') + '. ? opens the viewer’s own help.';
    heading(head, f, v, steps, f.views.indexOf(v), tool, help);

    under.textContent = '';
    if (v.bar) {
      var bar = el('div', 'bar');
      // the editing figures show the change made on purpose, not an error
      bar.appendChild(el('span', null, v.bar === 'gray' ? 'FLIP difference' : 'FLIP error'));
      bar.appendChild(el('span', null, '0'));
      var img = el('img'); img.src = 'colorbar-' + v.bar + '.png'; img.alt = v.bar === 'gray' ? 'white to black' : 'inferno colour map';
      bar.appendChild(img);
      bar.appendChild(el('span', null, '1'));
      under.appendChild(bar);
    }
    cap.innerHTML = '<b>' + f.num + '.</b> ' + (v.caption || f.caption);

    // Same tab set as before (next material of a figure): update in place, so the
    // selected tab is kept. Otherwise this is a fresh viewer.
    var data = { title: 'root', children: v.tabs.map(function (t) { return { title: t.t, image: t.src }; }) };
    if (two) {
      var halves = viewer.querySelectorAll('.half');
      jeri = [Jeri.renderViewer(halves[0], data), Jeri.renderViewer(halves[1], data)];
      if (!keep) {
        jeri[1].setState({ selection: [v.tabs[1].t] });   // left opens on the first image, right on the second
        watchViews(carry);
      }
    } else {
      jeri = [Jeri.renderViewer(viewer, data)];
      if (carry) watchViews(carry);
    }
    lastTabs = tabs;
    if (!keep) main.scrollTop = 0;
    viewerLoading();
  }

  // Plots and diagrams: the vector figure in a box with wheel zoom and drag pan.
  function showVector(f, v) {
    clear();
    var head = el('div', 'fighead'); head.id = 'fighead';
    heading(head, f, v, f.views.map(function (x) { return { f: f, v: x }; }), f.views.indexOf(v), null,
      coarse ? fingerHint('figure', 'fits it to the box') : 'Wheel zooms, drag moves, double-click fits the figure to the box.');
    var box = el('div', 'vecbox');
    var img = el('img'); img.alt = f.head; img.draggable = false;
    box.appendChild(img);
    var cap = el('p', 'caption');
    cap.innerHTML = '<b>' + f.num + '.</b> ' + (v.caption || f.caption);
    main.appendChild(head); main.appendChild(box); main.appendChild(cap);
    main.scrollTop = 0;

    var w = 0, h = 0, s = 1, x = 0, y = 0, fitS = 1, fitted = true;
    function apply() {
      // the image is laid out at its zoomed size, so the browser redraws the vector sharply
      img.style.width = (w * s) + 'px'; img.style.height = (h * s) + 'px';
      img.style.left = x + 'px'; img.style.top = y + 'px';
    }
    function fit() {
      if (!w) return;
      var bw = box.clientWidth, bh = box.clientHeight, m = 14;
      fitS = Math.min((bw - 2 * m) / w, (bh - 2 * m) / h);
      s = fitS; x = (bw - w * s) / 2; y = (bh - h * s) / 2; fitted = true; apply();
    }
    var pill = loadPill(box); pill.wait();
    img.addEventListener('load', function () { w = img.naturalWidth; h = img.naturalHeight; fit(); img.style.visibility = 'visible'; pill.done(); arrived(v.svg); });
    img.addEventListener('error', function () { pill.fail(); });
    box.addEventListener('wheel', function (e) {
      e.preventDefault();
      if (!w) return;
      var r = box.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
      var ns = Math.min(Math.max(s * Math.pow(1.001, zoomPixels(e)), fitS * 0.5), fitS * 40);
      x = px - (px - x) * ns / s; y = py - (py - y) * ns / s; s = ns; fitted = false; apply();
    }, { passive: false });
    var drag = null;
    box.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || e.pointerType === 'touch') return;      // touch: see touchView below
      drag = { px: e.clientX, py: e.clientY, x: x, y: y }; box.setPointerCapture(e.pointerId); box.classList.add('drag');
    });
    box.addEventListener('pointermove', function (e) {
      if (!drag) return;
      x = drag.x + e.clientX - drag.px; y = drag.y + e.clientY - drag.py; fitted = false; apply();
    });
    function end() { drag = null; box.classList.remove('drag'); }
    box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
    box.addEventListener('dblclick', function () { if (Date.now() - lastTouch > 700) fit(); });
    // touch: the figure is never smaller than fitted and stays in the box
    var hold = null;
    function inBox() {
      var bw = box.clientWidth, bh = box.clientHeight, m = 40;
      x = Math.min(bw - m, Math.max(m - w * s, x)); y = Math.min(bh - m, Math.max(m - h * s, y));
    }
    function zoomAt(r, cx, cy) {
      var q = box.getBoundingClientRect(), px = cx - q.left, py = cy - q.top;
      var ns = Math.min(Math.max(s * r, fitS), fitS * 40);
      x = px - (px - x) * ns / s; y = py - (py - y) * ns / s; s = ns; fitted = false; inBox(); apply();
    }
    touchView(box, {
      zoomed: function () { return w > 0 && s > fitS * 1.02; },
      begin: function (cx, cy) { hold = [cx, cy]; },
      zoomBy: function (r, cx, cy) { if (w) zoomAt(r, cx, cy); },
      moveTo: function (cx, cy) { if (!w || !hold) return; x += cx - hold[0]; y += cy - hold[1]; hold = [cx, cy]; fitted = false; inBox(); apply(); },
      end: function () { hold = null; },
      settle: function () { if (s <= fitS * 1.02) fit(); },
      tap2: function (cx, cy) { if (!w) return; if (s > fitS * 1.02) fit(); else zoomAt(2.5, cx, cy); }
    });
    if (window.ResizeObserver) new ResizeObserver(function () { if (fitted) fit(); }).observe(box);
    img.src = v.svg;
  }

  // A page of text built by the build script (the summary).
  function showPage(f, v) {
    clear();
    var head = el('div', 'fighead'); head.id = 'fighead';
    heading(head, f, v, [], 0);
    var box = el('div', 'page'); box.innerHTML = v.page;
    main.appendChild(head); main.appendChild(box);
    main.scrollTop = 0;
  }

  // The page of all fitted materials: a small picture per material, the reference or the
  // fit by the two buttons; with a mouse, the pointer over an image shows the other one
  // of the pair. A click or tap opens the material in the viewer.
  function showGallery(f, v) {
    clear();
    var head = el('div', 'fighead'); head.id = 'fighead';
    heading(head, f, v, [], 0);
    var g = v.gallery, which = 1, cells = [];
    var intro = el('p', 'intro', g.text + ' ' + g.hints[coarse ? 1 : 0]);
    var box = el('div', 'page gallery'), bar = el('div', 'dbar');
    bar.appendChild(el('span', 'dlabel', 'Show:'));
    var buttons = g.names.map(function (name, k) {
      var b = el('button', 'toggle', name); b.type = 'button';
      b.addEventListener('click', function () { which = k; paint(); });
      bar.appendChild(b); return b;
    });
    box.appendChild(bar);
    g.groups.forEach(function (grp) {
      box.appendChild(el('h2', null, grp.title));
      var grid = el('div', 'gal');
      grp.items.forEach(function (it) {
        var a = el('a', 'gcell'), img = el('img');
        a.href = it.h; img.alt = ''; img.loading = 'lazy'; img.width = img.height = 256;
        a.appendChild(img); a.appendChild(el('span', it.m ? 'mono' : null, it.l));
        a.addEventListener('mouseenter', function () { if (Date.now() - lastTouch > 700) img.src = which ? it.a : it.b; });
        a.addEventListener('mouseleave', function () { img.src = which ? it.b : it.a; });
        cells.push([img, it]); grid.appendChild(a);
      });
      box.appendChild(grid);
    });
    function paint() {
      buttons.forEach(function (b, k) { b.setAttribute('aria-pressed', k === which ? 'true' : 'false'); });
      cells.forEach(function (c) { c[0].src = which ? c[1].b : c[1].a; });
    }
    paint();
    main.appendChild(head); main.appendChild(intro); main.appendChild(box);
    main.scrollTop = 0;
  }

  // Interactive demos: demos.js builds controls and plots into the box.
  function showDemo(f, v) {
    clear();
    var head = el('div', 'fighead'); head.id = 'fighead';
    heading(head, f, v, f.views.map(function (x) { return { f: f, v: x }; }), f.views.indexOf(v));
    var box = el('div', 'demo'); box.id = 'demo';
    // a demo is not a figure: a description under the heading, no caption under the box
    var intro = el('p', 'intro'); intro.innerHTML = v.intro || f.intro || '';
    main.appendChild(head); main.appendChild(intro); main.appendChild(box);
    main.scrollTop = 0;
    window.MMDemos[v.demo](box, v.cfg);
  }

  // Presentation sequences: a plain video element; Previous/Next run through the whole talk.
  function showVideo(f, v) {
    clear();
    var head = el('div', 'fighead'); head.id = 'fighead';
    var i = 0;
    talk.forEach(function (s, k) { if (s.v === v) i = k; });
    heading(head, f, v, talk, i);
    var box = el('div', 'videobox');
    var video = el('video');
    // starts by itself (allowed because it has no sound), plays once and stops
    video.controls = true; video.muted = true; video.autoplay = true; video.playsInline = true;
    video.preload = 'auto'; video.src = v.video;
    // the waiting time of the slideshow counts from the end of the video
    video.addEventListener('ended', function () { if (cfg) arm(); });
    video.addEventListener('pause', function () { if (cfg && !showing) arm(); });
    box.appendChild(video);
    var under = el('div', 'under');
    under.appendChild(el('span', null, v.note));
    main.appendChild(head); main.appendChild(box); main.appendChild(under);
    main.scrollTop = 0;
  }

  // Slideshow. After cfg.idle seconds without input a layer covers the page and shows
  // pairs (left reference, right metalog material) drawn at random from the entries of
  // the fitting figures, cfg.each seconds each. Any input removes the layer; the page
  // below is untouched. A playing video and a running animation of a demo count as input.
  // ?scene=<number or key> in the address opens the slideshow on that scene and stays on it
  // (for a check; also in a narrow window). The key S and #slideshow start
  // it directly; ?idle=<seconds> in the address replaces the waiting time (for tests).
  var showEl = document.getElementById('show'), stage = document.getElementById('showstage');
  var auto = true;          // false: the slideshow does not start by itself (other host than localhost)
  var slides = [], cfg = null, order = [], lastSlide = -1, upcoming = null, showing = false, startedAt = 0;
  var scenes = [], shown = 0, sceneAt = 0;     // demos that run by themselves; slides since the start; the next scene
  var only = null;                             // ?scene=: the one scene that is shown
  var idleTimer = null, slideTimer = null, mouse = null, shield = 0;

  function initShow(c) {
    if (!c) return;
    auto = !(c.autoLocal && !local);
    cfg = c;
    var q = /[?&]idle=(\d+(?:\.\d+)?)/.exec(location.search);
    if (q) cfg.idle = Math.max(2, parseFloat(q[1]));
    q = /[?&]pairs=(\d+)/.exec(location.search);                 // for a check: pairs between two scenes
    if (q) cfg.pairs = parseInt(q[1], 10);
    c.figures.forEach(function (key) {
      var f = byKey[key];
      f.views.forEach(function (v) {
        var a = null, b = null;
        (v.tabs || []).forEach(function (t) { if (t.t === c.tabs[0]) a = t.src; if (t.t === c.tabs[1]) b = t.src; });
        if (a && b) slides.push({ f: f, v: v, left: a, right: b });
      });
    });
    if (!slides.length) return;
    (c.scenes || []).forEach(function (x) { if (byKey[x.key]) scenes.push({ f: byKey[x.key], text: x.text, turn: 0 }); });
    q = /[?&]scene=([\w-]+)/.exec(location.search);
    if (q) only = scenes[parseInt(q[1], 10) - 1] || scenes.filter(function (x) { return x.f.key === q[1] || x.f.key === 'demo-' + q[1]; })[0] || null;
    ['mousemove', 'mousedown', 'wheel', 'touchstart'].forEach(function (t) {
      window.addEventListener(t, activity, { capture: true, passive: true });
    });
    window.addEventListener('keydown', activity, true);
    // the click that follows the tap which ended the slideshow would hit the page below
    window.addEventListener('click', function (e) { if (Date.now() < shield) { e.preventDefault(); e.stopPropagation(); shield = 0; } }, true);
    if (coarse) { var foot = document.querySelector('.showfoot'); if (foot) foot.textContent = 'Tap to return to the interactive viewer.'; }
    window.addEventListener('resize', sizeShow);
    arm();
  }
  function arm() {
    clearTimeout(idleTimer);
    if (!auto) return;
    idleTimer = setTimeout(function () {
      var video = main.querySelector('video');
      // not while a video plays or an animation of a demo runs
      if (document.hidden || (video && !video.paused && !video.ended) || (window.MMDemos && window.MMDemos.playing())) arm(); else startShow();
    }, cfg.idle * 1000);
  }
  function activity(e) {
    if (e.type === 'mousemove') {
      // browsers also send this event when the content under a resting pointer changes
      var same = mouse && mouse[0] === e.screenX && mouse[1] === e.screenY;
      mouse = [e.screenX, e.screenY];
      if (same || (showing && Date.now() - startedAt < 800)) return;
    }
    if (showing) {
      if (e.type === 'keydown') { e.preventDefault(); e.stopPropagation(); }   // the key only ends the slideshow
      if (e.type === 'touchstart') shield = Date.now() + 800;   // the tap only ends the slideshow, too
      stopShow();
    } else if (e.type === 'keydown' && (e.key === 's' || e.key === 'S') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      var tag = e.target.tagName, typing = tag === 'TEXTAREA' || tag === 'SELECT' ||
        (tag === 'INPUT' && !/^(range|checkbox|radio|button)$/.test(e.target.type));
      if (!typing) { e.preventDefault(); startShow(); return; }   // S starts the slideshow
    }
    arm();
  }
  function sizeShow() {
    if (!showing) return;
    var pad = parseFloat(getComputedStyle(showEl).getPropertyValue('--pad')) || 24;
    // room for title, subtitle and the two labels above the images
    // (a low window, as a phone held sideways, has smaller texts: see style.css)
    var low = window.innerHeight <= 560;
    var side = Math.min((stage.clientWidth - 3 * pad) / 2, stage.clientHeight - (low ? 72 : 140));
    stage.style.setProperty('--img', Math.max(low ? 80 : 120, Math.floor(side)) + 'px');
  }
  function startShow() {
    if (showing || !slides.length) return;
    showing = true; startedAt = Date.now(); shown = 0;
    clearTimeout(idleTimer);
    stage.textContent = '';
    showEl.hidden = false;
    sizeShow();
    void showEl.offsetWidth;            // start from opacity 0, so the layer fades in
    showEl.classList.add('on');
    nextSlide();
  }
  function stopShow() {
    if (!showing) return;
    showing = false;
    clearTimeout(slideTimer);
    showEl.classList.remove('on'); showEl.hidden = true;
    Array.prototype.forEach.call(stage.querySelectorAll('.slide'), function (d) { if (d.__stop) d.__stop(); });
    stage.textContent = '';
    if (location.hash === '#slideshow') history.replaceState(null, '', href(cur.f, cur.v));
  }
  function pick() {
    if (!order.length) {
      // every entry once in random order, then a new order; no entry twice in a row
      order = slides.map(function (x, i) { return i; });
      for (var i = order.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1)), t = order[i]; order[i] = order[j]; order[j] = t;
      }
      if (order.length > 1 && order[order.length - 1] === lastSlide) { order[order.length - 1] = order[0]; order[0] = lastSlide; }
    }
    lastSlide = order.pop();
    return slides[lastSlide];
  }
  function nextSlide() {
    // after every cfg.pairs pairs one scene, in the order of the settings; no scene on a
    // window narrower than the three-column layout of the demos
    var sc = only || (scenes.length && window.innerWidth >= 1181 && shown % (cfg.pairs + 1) === cfg.pairs ? scenes[sceneAt++ % scenes.length] : null);
    shown++;
    var div = el('div', 'slide' + (sc ? ' scene' : '')), pending = 2, done = false, handle = null;
    var FADE = 400;                     // ms, the opacity transition of .slide in style.css
    var old = stage.querySelector('.slide.on');
    var fadedAt = Date.now() + (old ? FADE : 0);
    // the old slide fades out completely before the new one fades in: never both at once
    if (old) {
      old.classList.remove('on');
      setTimeout(function () { if (old.__stop) old.__stop(); if (old.parentNode) old.parentNode.removeChild(old); }, FADE);
    }
    function ready() {
      if (done || !showing || !div.parentNode) return;
      var wait = fadedAt - Date.now();
      if (wait > 0) { setTimeout(ready, wait); return; }
      done = true;
      div.classList.add('on');
      if (handle && handle.play) div.__stop = handle.play();
      // cfg.each or cfg.scene seconds from one fade-in to the next; a scene whose animation
      // has a length of its own (the times of the talk) takes that long
      var ms = sc ? (div.__stop && div.__stop.ms) || cfg.scene * 1000 : cfg.each * 1000;
      slideTimer = setTimeout(nextSlide, ms - FADE);
      // load the images of the next pair now, so that the change comes on time
      if (!upcoming) {
        upcoming = pick();
        [upcoming.left, upcoming.right].forEach(function (u) { new Image().src = u; });
      }
    }
    if (sc) {
      // a scene: the demo of the page, built here a second time and played by itself
      // as an entry of the page, centred: title, subtitle, the text of the scene, the box
      var v = sc.f.views[sc.turn++ % sc.f.views.length], box = el('div', 'demo');
      div.dataset.entry = sc.f.key + (v.id ? '/' + v.id : '');
      div.appendChild(el('h2', 'slidetitle', sc.f.title));
      if (v.label) div.appendChild(el('p', 'slidesub' + (v.mono ? ' mono' : ''), v.label));
      div.appendChild(el('p', 'slidetext', sc.text)); div.appendChild(box);
      stage.appendChild(div);
      handle = window.MMDemos[v.demo](box, v.cfg);
      ready();
      return;
    }
    var s = upcoming || pick();
    upcoming = null;
    var pair = el('div', 'pair');
    div.dataset.entry = s.f.key + '/' + s.v.id;
    [[cfg.tabs[0], s.left], [cfg.tabs[1], s.right]].forEach(function (x) {
      var fig = el('figure'), img = el('img');
      fig.appendChild(el('figcaption', null, x[0]));
      img.alt = x[0] + ', ' + s.v.label;
      var pill = loadPill(fig); pill.wait();
      img.onload = function () { pill.done(); arrived(x[1]); if (--pending === 0) ready(); };
      img.onerror = function () { pill.fail(); if (--pending === 0) ready(); };
      img.src = x[1];
      fig.appendChild(img); pair.appendChild(fig);
    });
    // as an entry of the page, centred: the title of the figure, the material as subtitle, the images
    div.appendChild(el('h2', 'slidetitle', s.f.head));
    div.appendChild(el('p', 'slidesub' + (s.v.mono ? ' mono' : ''), s.v.label));
    div.appendChild(pair);
    stage.appendChild(div);
    setTimeout(ready, 4000);            // do not wait for ever for an image
  }

  toggle.addEventListener('click', function () {
    var on = nav.classList.toggle('open');
    toggle.setAttribute('aria-expanded', on ? 'true' : 'false');
  });

  // the stamp of the build in the address: data of another build, stored by the browser, is not used
  fetch('data.json?v=' + (document.documentElement.dataset.build || '')).then(function (r) {
    if (!r.ok) throw new Error('data.json: HTTP ' + r.status);
    return r.json();
  }).then(function (data) {
    if (data.wheelIn) wheelIn = data.wheelIn;
    var wq = /[?&]wheel=(\d+(?:\.\d+)?)/.exec(location.search);            // for a comparison
    wheelGain = wq ? Math.max(0.1, parseFloat(wq[1])) : (data.wheelGain || 1);
    picturesFirst = !!data.picturesFirst;
    var fq = /[?&]finger=(always|zoomed|never)\b/.exec(location.search);   // for a comparison
    finger = fq ? fq[1] : (data.finger || finger);
    document.body.classList.add('finger-' + finger);
    window.MMMath = data.math || {};          // typeset pieces for the labels of the demos
    buildNav(data.sections);
    initShow(data.slideshow);
    window.addEventListener('hashchange', route);
    route();
  }).catch(function (e) { fail('The page data could not be loaded (' + e.message + '). Serve this folder over HTTP.'); });
})();
