/* Interactive demos of the metalog materials interactive viewer. Each demo is a function
   (container, cfg) that builds its controls and plots inside the container.
   Formulas: Eqs. (1)-(4) of the paper and inputs/favicon/metalog.tex (umqf, umpdf, mqf, mpdf). */
(function () {
  'use strict';
  var BLUE = '#3b7cc4', BLUE_FILL = 'rgba(59,124,196,0.18)', TEAL = '#17897a', PURPLE = '#7b3fd1',
      PURPLE_FILL = 'rgba(123,63,209,0.2)', ORANGE = '#ff7f00', RED = '#d1242f', AXIS = '#444', GREY = '#b9b9c6';
  var FONT = '13px Inter, "Segoe UI", sans-serif';
  var MATH_ROMAN = '16px KaTeX_Main, "Times New Roman", serif';             // 1.21 x 13 px, as KaTeX sets mathematics next to text
  var MATH_ITALIC = 'italic 16px KaTeX_Math, "Times New Roman", serif';
  // The typeset pieces of the build (data.json): "a_k =", "t =" and so on. A number after
  // them is set in KaTeX's roman font by the class of its stylesheet.
  function piece(key, k) { var m = window.MMMath || {}; return (k == null ? m[key] : (m[key] || [])[k]) || ''; }
  function num(text, cls) { return '<span class="katex' + (cls ? ' ' + cls : '') + '">' + text + '</span>'; }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function fmt(v, d) { return (v < 0 ? '−' : '') + Math.abs(v).toFixed(d == null ? 2 : d); }

  // ---------------------------------------------------------------- metalog
  // Basis functions g_l(y) and their derivatives for l = 1..k.
  function terms(y, k, g, dg) {
    var L = Math.log(y / (1 - y)), d = y - 0.5, v = y * (1 - y);
    for (var l = 1; l <= k; l++) {
      var a, da, p;
      if (l === 1) { a = 1; da = 0; }
      else if (l === 2) { a = L; da = 1 / v; }
      else if (l === 3) { a = d * L; da = d / v + L; }
      else if (l === 4) { a = d; da = 1; }
      else if (l % 2) { p = (l - 1) / 2; a = Math.pow(d, p); da = p * Math.pow(d, p - 1); }
      else { p = l / 2 - 1; a = Math.pow(d, p) * L; da = Math.pow(d, p) / v + p * Math.pow(d, p - 1) * L; }
      g[l - 1] = a; dg[l - 1] = da;
    }
  }
  // Quantile x and density p at one y. bounds = [lower, upper] gives the bounded metalog.
  function at(a, y, bounds, g, dg) {
    terms(y, a.length, g, dg);
    var m = 0, dm = 0;
    for (var j = 0; j < a.length; j++) { m += a[j] * g[j]; dm += a[j] * dg[j]; }
    var x = m, p = 1 / dm;
    if (bounds) {
      x = bounds[0] + (bounds[1] - bounds[0]) / (1 + Math.exp(-m));
      p = p * (2 + Math.exp(m) + Math.exp(-m)) / (bounds[1] - bounds[0]);
      if (!isFinite(p)) p = 0;
    }
    return { x: x, p: p, dm: dm };
  }
  // The metalog on a grid of cumulative probabilities, denser towards 0 and 1.
  function curve(a, bounds, n) {
    n = n || 1400;
    var g = [], dg = [], out = { y: [], x: [], p: [], bad: [], valid: true };
    for (var i = 0; i < n; i++) {
      var y = 0.5 - 0.5 * Math.cos(Math.PI * (i + 0.5) / n);
      y = Math.min(Math.max(y, 1e-7), 1 - 1e-7);
      var r = at(a, y, bounds, g, dg), bad = !(r.dm > 0);
      if (bad) out.valid = false;
      out.y.push(y); out.x.push(r.x); out.p.push(bad ? NaN : r.p); out.bad.push(bad);
    }
    return out;
  }
  // Least squares solution of A x = b by Householder reflections (A: m rows of n numbers).
  function lstsq(A, b) {
    var m = A.length, n = A[0].length, diag = [], x = [], i, j, k, s;
    for (k = 0; k < n; k++) {
      var norm = 0;
      for (i = k; i < m; i++) norm += A[i][k] * A[i][k];
      norm = Math.sqrt(norm);
      if (A[k][k] > 0) norm = -norm;
      diag[k] = norm;
      A[k][k] -= norm;
      var vv = 0;
      for (i = k; i < m; i++) vv += A[i][k] * A[i][k];
      if (vv === 0) continue;
      for (j = k + 1; j < n; j++) {
        s = 0; for (i = k; i < m; i++) s += A[i][k] * A[i][j];
        s = 2 * s / vv; for (i = k; i < m; i++) A[i][j] -= s * A[i][k];
      }
      s = 0; for (i = k; i < m; i++) s += A[i][k] * b[i];
      s = 2 * s / vv; for (i = k; i < m; i++) b[i] -= s * A[i][k];
    }
    for (k = n - 1; k >= 0; k--) {
      s = b[k]; for (j = k + 1; j < n; j++) s -= A[k][j] * x[j];
      x[k] = s / diag[k];
    }
    return x;
  }

  // ------------------------------------------------------------------ plots
  // A canvas with a data window: x and y ranges mapped into the area inside the padding.
  function Plot(canvas, o) {
    var dpr = window.devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = Math.max(1, Math.round(w * dpr)); canvas.height = Math.max(1, Math.round(h * dpr));
    var c = canvas.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    c.font = FONT; c.lineJoin = 'round'; c.lineCap = 'round';
    this.c = c; this.w = w; this.h = h; this.o = o;
    this.l = o.pad[3]; this.r = w - o.pad[1]; this.t = o.pad[0]; this.b = h - o.pad[2];
  }
  Plot.prototype.X = function (v) { return this.l + (v - this.o.x[0]) / (this.o.x[1] - this.o.x[0]) * (this.r - this.l); };
  Plot.prototype.Y = function (v) { return this.b + (v - this.o.y[0]) / (this.o.y[1] - this.o.y[0]) * (this.t - this.b); };
  function lim(v) { return v > 1e5 ? 1e5 : v < -1e5 ? -1e5 : v; }
  Plot.prototype.clip = function (fn) {
    var c = this.c; c.save(); c.beginPath(); c.rect(this.l - 1, this.t - 1, this.r - this.l + 2, this.b - this.t + 2); c.clip(); fn(); c.restore();
  };
  // Polyline through the points; NaN lifts the pen. keep(i) selects points.
  Plot.prototype.line = function (xs, ys, color, width, keep) {
    var c = this.c, pen = false, me = this;
    this.clip(function () {
      c.beginPath();
      for (var i = 0; i < xs.length; i++) {
        if (isNaN(xs[i]) || isNaN(ys[i]) || (keep && !keep(i))) { pen = false; continue; }
        var X = lim(me.X(xs[i])), Y = lim(me.Y(ys[i]));
        if (pen) c.lineTo(X, Y); else c.moveTo(X, Y);
        pen = true;
      }
      c.strokeStyle = color; c.lineWidth = width || 2; c.stroke();
    });
  };
  // Filled area between the curve and a base line: base on the y axis (vertical = false) or the x axis.
  Plot.prototype.area = function (xs, ys, color, vertical) {
    var c = this.c, me = this, first = -1, last = -1, i;
    for (i = 0; i < xs.length; i++) if (!isNaN(xs[i]) && !isNaN(ys[i])) { if (first < 0) first = i; last = i; }
    if (first < 0) return;
    this.clip(function () {
      c.beginPath();
      if (vertical) c.moveTo(me.X(0), me.Y(ys[first])); else c.moveTo(me.X(xs[first]), me.Y(0));
      for (i = first; i <= last; i++) if (!isNaN(xs[i]) && !isNaN(ys[i])) c.lineTo(lim(me.X(xs[i])), lim(me.Y(ys[i])));
      if (vertical) c.lineTo(me.X(0), me.Y(ys[last])); else c.lineTo(me.X(xs[last]), me.Y(0));
      c.closePath(); c.fillStyle = color; c.fill();
    });
  };
  Plot.prototype.arrow = function (x0, y0, x1, y1) {
    var c = this.c, a = Math.atan2(y1 - y0, x1 - x0), s = 7;
    var back = s * Math.cos(0.4) - 1;      // the line ends inside the head, so the tip stays pointed
    c.strokeStyle = AXIS; c.fillStyle = AXIS; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1 - back * Math.cos(a), y1 - back * Math.sin(a)); c.stroke();
    c.beginPath(); c.moveTo(x1, y1); c.lineTo(x1 - s * Math.cos(a - 0.4), y1 - s * Math.sin(a - 0.4));
    c.lineTo(x1 - s * Math.cos(a + 0.4), y1 - s * Math.sin(a + 0.4)); c.closePath(); c.fill();
  };
  // Text of a plot. What stands between dollar signs is mathematics and is drawn with the
  // fonts of KaTeX: letters in the italic of its math font, digits and signs in its roman
  // font, at the size KaTeX uses next to text. All parts stand on one baseline.
  Plot.prototype.text = function (s, x, y, align, base, color) {
    var c = this.c, runs = [], w = 0, m;
    String(s).split('$').forEach(function (part, i) {
      if (!part) return;
      if (i % 2 === 0) { runs.push([part, FONT]); return; }
      part.replace(/[A-Za-z\u0391-\u03C9]+|[^A-Za-z\u0391-\u03C9]+/g, function (t) {
        runs.push([t, /[A-Za-z\u0391-\u03C9]/.test(t) ? MATH_ITALIC : MATH_ROMAN]); return t;
      });
    });
    if (!runs.length) return;
    runs.forEach(function (r) { c.font = r[1]; r[2] = c.measureText(r[0]).width; w += r[2]; });
    c.font = runs[0][1]; m = c.measureText('x');
    var up = m.fontBoundingBoxAscent || 12, down = m.fontBoundingBoxDescent || 4;
    var yb = base === 'top' ? y + up : base === 'middle' ? y + (up - down) / 2 : base === 'bottom' ? y - down : y;
    var x0 = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
    c.fillStyle = color || '#222'; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    runs.forEach(function (r) { c.font = r[1]; c.fillText(r[0], x0, yb); x0 += r[2]; });
    c.font = FONT;
  };
  Plot.prototype.tick = function (x, y, dx, dy) {
    var c = this.c; c.strokeStyle = AXIS; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x - dx, y - dy); c.lineTo(x + dx, y + dy); c.stroke();
  };
  function nice(v) {                 // a round number just below v
    var e = Math.pow(10, Math.floor(Math.log(v) / Math.LN10)), f = v / e;
    return (f >= 5 ? 5 : f >= 2 ? 2 : 1) * e;
  }
  // Redraw when the container changes size.
  // A plot is drawn again when its box changes its size and when the fonts of KaTeX,
  // which the plots use for their labels, have arrived.
  var plots = [];
  function onResize(node, fn) {
    plots = plots.filter(function (p) { return document.contains(p[0]); });
    plots.push([node, fn]);
    if (window.ResizeObserver) new ResizeObserver(function () { fn(); }).observe(node);
  }
  if (document.fonts && document.fonts.load) {
    Promise.all([document.fonts.load(MATH_ROMAN), document.fonts.load(MATH_ITALIC)]).then(function () {
      plots.forEach(function (p) { if (document.contains(p[0])) p[1](); });
    });
  }

  // ---------------------------------------------------------------- sliders
  // One row "a_i = value  min ----o---- max" as on the slide. Returns {set(v)}.
  function coefRow(parent, index, range, value, onInput, cls, digits) {
    digits = digits || 2;
    var row = el('div', 'coef' + (cls ? ' ' + cls : ''));
    var name = el('span', 'cname'); name.innerHTML = piece('a', index);
    var val = el('span', 'cval katex', fmt(value, digits));
    var input = el('input'); input.type = 'range'; input.min = range[0]; input.max = range[1]; input.step = Math.pow(10, -digits); input.value = value;
    input.setAttribute('aria-label', 'coefficient a' + index);
    input.addEventListener('input', function () { val.textContent = fmt(+input.value, digits); onInput(+input.value); });
    row.appendChild(name); row.appendChild(val); row.appendChild(el('span', 'cmin katex', fmt(range[0], 0)));
    row.appendChild(input); row.appendChild(el('span', 'cmax katex', fmt(range[1], 0)));
    parent.appendChild(row);
    return { set: function (v) { input.value = v; val.textContent = fmt(v, digits); } };
  }
  function warn(node, valid) {
    node.innerHTML = valid ? '' : 'Not a valid distribution: the quantile function decreases for some ' + piece('y') + ' (drawn in red); the PDF is not defined there.';
    node.className = 'dwarn' + (valid ? '' : ' on');
  }
  function button(parent, text, fn) {
    var b = el('button', 'toggle', text); b.type = 'button'; b.addEventListener('click', fn); parent.appendChild(b); return b;
  }
  function press(buttons, k) { buttons.forEach(function (b, i) { b.setAttribute('aria-pressed', i === k ? 'true' : 'false'); }); }
  // Icons of the demo buttons on the 20 x 20 grid of the page's icons: filled shapes for
  // play and pause, a line for reset.
  var GLYPH = {
    play: '<path class="solid" d="M6.6 4.4v11.2L15.8 10z"/>',
    pause: '<path class="solid" d="M5.3 4.6h3.3v10.8H5.3zM11.4 4.6h3.3v10.8h-3.3z"/>',
    reset: '<path d="M4.6 10.3a5.4 5.4 0 1 0 1.6-4.1"/><path d="M4.4 3.3v3.5h3.5"/>'
  };
  function glyph(name) { return '<svg viewBox="0 0 20 20" aria-hidden="true">' + GLYPH[name] + '</svg>'; }
  // A button with an icon; with a text, the icon stands before it.
  function iconButton(parent, name, text, label, fn) {
    var b = el('button', 'toggle ' + (text ? 'it' : 'ib')), g = el('span', 'gl'); b.type = 'button';
    g.innerHTML = glyph(name); b.appendChild(g);
    if (text) b.appendChild(el('span', null, text));
    if (label) { b.setAttribute('aria-label', label); if (!text) b.title = label; }
    b.addEventListener('click', fn); parent.appendChild(b); return b;
  }
  // A button that starts an animation: the play triangle, and the pause sign while it
  // runs. run(true) starts, run(false) pauses. show(false) puts the triangle back when
  // the animation has reached its end or something else has stopped it. With a text
  // (the name of a path) the icon stands before it; "what" completes the spoken label.
  function playButton(parent, run, text, what) {
    var on = false, b = iconButton(parent, 'play', text, '', function () { set(!on); run(on); });
    function set(v) {
      on = v; b.firstChild.innerHTML = glyph(on ? 'pause' : 'play');
      var label = (on ? 'Pause' : 'Play') + (what ? ' ' + what : '');
      b.setAttribute('aria-label', label); b.title = label; b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    set(false);
    return { stop: function () { if (on) { set(false); run(false); } }, show: set, on: function () { return on; } };
  }

  // ---------------------------------------------------------------- animations
  // The easing of the author's talk (manim's "smooth"): slow at both ends.
  var SM0 = 1 / (1 + Math.exp(5));
  function smooth(t) { return t <= 0 ? 0 : t >= 1 ? 1 : (1 / (1 + Math.exp(-10 * (t - 0.5))) - SM0) / (1 - 2 * SM0); }
  // tick(milliseconds since the frame before) is called once per frame until it returns
  // false, the returned function is called, or the demo has left the page. While an
  // animation runs, the slideshow does not start (MMDemos.playing).
  var live = 0;
  function animate(root, tick) {
    var on = true, last = 0, raf = 0;
    function end() { if (on) { on = false; live--; cancelAnimationFrame(raf); } }
    live++;
    raf = requestAnimationFrame(function frame(now) {
      if (!on) return;
      if (!document.contains(root)) { end(); return; }
      var dt = last ? Math.min(250, Math.max(0, now - last)) : 0; last = now;
      if (tick(dt) === false) { end(); return; }
      raf = requestAnimationFrame(frame);
    });
    return end;
  }

  // ------------------------------------------------- 1. metalog distributions
  function metalog(root, cfg) {
    var a = cfg.presets[cfg.start].a.slice(), rows = [], buttons = [], samples = null, anim = 0;
    var top = el('div', 'dbar'); top.appendChild(el('span', 'dlabel', 'Presets:'));
    var grid = el('div', 'dgrid three');
    var c1 = el('div', 'dcol'), c2 = el('div', 'dcol'), c3 = el('div', 'dcol');
    c1.appendChild(el('h3', null, 'Coefficients'));
    var h2 = el('h3'); h2.innerHTML = 'Quantile function ' + piece('My'); c2.appendChild(h2);
    c3.appendChild(el('h3', null, 'PDF'));
    var list = el('div', 'coefs'); c1.appendChild(list);
    var cq = el('canvas', 'dplot'), cp = el('canvas', 'dplot'); c2.appendChild(cq); c3.appendChild(cp);
    grid.appendChild(c1); grid.appendChild(c2); grid.appendChild(c3);
    var note = el('p', 'dwarn');
    var sbar = el('div', 'dbar');
    root.appendChild(top); root.appendChild(grid); root.appendChild(note); root.appendChild(sbar);

    cfg.ranges.forEach(function (r, i) {
      rows.push(coefRow(list, i + 1, r, a[i], function (v) { a[i] = v; press(buttons, -1); draw(); }));
    });
    cfg.presets.forEach(function (p, k) {
      buttons.push(button(top, p.name, function () { press(buttons, k); glide(p.a); }));
    });
    press(buttons, cfg.start);
    var sb = button(sbar, 'Show samples', function () {
      samples = samples ? null : draws();
      sb.setAttribute('aria-pressed', samples ? 'true' : 'false'); nb.hidden = !samples; draw();
    });
    sb.setAttribute('aria-pressed', 'false');
    var nb = button(sbar, 'New samples', function () { samples = draws(); draw(); }); nb.hidden = true;
    var sinfo = el('span', 'dinfo'); sbar.appendChild(sinfo);

    function draws() { var u = []; for (var i = 0; i < 2000; i++) u.push(Math.random()); return u; }
    // Move the sliders to a preset in 0.35 s, so the change of shape can be followed.
    function glide(to, ms) {
      var from = a.slice(), t0 = performance.now(), me = ++anim;
      ms = ms || 350;
      (function step(now) {
        if (me !== anim) return;
        var t = Math.min(1, (now - t0) / ms), s = t * t * (3 - 2 * t);
        for (var i = 0; i < a.length; i++) { a[i] = t === 1 ? to[i] : from[i] + (to[i] - from[i]) * s; rows[i].set(a[i]); }
        draw();
        if (t < 1) requestAnimationFrame(step);
      })(t0);
    }

    var MR = [-4.2, 3.2];
    function draw() {
      var cv = curve(a), i;
      warn(note, cv.valid);
      if (!samples) sinfo.textContent = '';
      // quantile function: y to the right, M(y) upwards, axes through the origin as on the slide
      var q = new Plot(cq, { x: [-0.07, 1.12], y: MR, pad: [8, 6, 8, 6] });
      // each half of an axis is its own arrow from the origin: a line drawn through the
      // other half would run through its arrowhead
      q.arrow(q.X(0), q.Y(0), q.X(1.1), q.Y(0)); q.arrow(q.X(0), q.Y(0), q.X(0), q.Y(MR[1] - 0.1));
      q.arrow(q.X(0), q.Y(0), q.X(0), q.Y(MR[0] + 0.1));
      [0.25, 0.5, 0.75, 1].forEach(function (v) { q.tick(q.X(v), q.Y(0), 0, 4); });
      q.text('$0.5$', q.X(0.5), q.Y(0) + 8, 'center', 'top'); q.text('$1.0$', q.X(1), q.Y(0) + 8, 'center', 'top');
      q.text('$y$', q.X(1.1), q.Y(0) - 10, 'right', 'bottom');
      [-3, -2, -1, 1, 2].forEach(function (v) { q.tick(q.X(0), q.Y(v), 4, 0); q.text('$' + fmt(v, 0) + '$', q.X(0) - 8, q.Y(v), 'right', 'middle'); });
      if (samples) {
        var n = sampleCount();
        q.c.strokeStyle = ORANGE; q.c.lineWidth = 1; q.c.globalAlpha = 0.7; q.c.beginPath();
        for (i = 0; i < n; i++) { q.c.moveTo(q.X(samples[i]), q.Y(0) - 6); q.c.lineTo(q.X(samples[i]), q.Y(0) + 6); }
        q.c.stroke(); q.c.globalAlpha = 1;
      }
      q.line(cv.y, cv.x, BLUE, 2.2, function (k) { return !cv.bad[k]; });
      q.line(cv.y, cv.x, RED, 2.2, function (k) { return cv.bad[k] || cv.bad[Math.max(k - 1, 0)] || cv.bad[Math.min(k + 1, cv.bad.length - 1)]; });

      // PDF: the same vertical axis (values of the distribution), density to the right
      var pmax = 0;
      for (i = 0; i < cv.p.length; i++) if (cv.x[i] > MR[0] && cv.x[i] < MR[1] && cv.p[i] > pmax) pmax = cv.p[i];
      pmax = Math.min(Math.max(pmax, 0.05), 20);
      var p = new Plot(cp, { x: [-0.07 * pmax * 1.15, pmax * 1.15], y: MR, pad: [8, 6, 8, 6] });
      p.dmax = pmax;
      var tk = nice(pmax * 0.9);
      p.c.strokeStyle = GREY; p.c.lineWidth = 1; p.c.setLineDash([3, 4]);
      p.c.beginPath(); p.c.moveTo(p.X(tk), p.Y(MR[0] + 0.5)); p.c.lineTo(p.X(tk), p.Y(MR[1] - 0.3)); p.c.stroke(); p.c.setLineDash([]);
      p.text('density $' + tk + '$', p.X(tk) - 4, p.Y(MR[0] + 0.5), 'right', 'bottom', '#555');
      p.arrow(p.X(0), p.Y(0), p.X(0), p.Y(MR[1] - 0.1)); p.arrow(p.X(0), p.Y(0), p.X(0), p.Y(MR[0] + 0.1));
      [-3, -2, -1, 1, 2].forEach(function (v) { p.tick(p.X(0), p.Y(v), 4, 0); p.text('$' + fmt(v, 0) + '$', p.X(0) - 8, p.Y(v), 'right', 'middle'); });
      if (samples) dots(p);
      p.area(cv.p, cv.x, BLUE_FILL, true);
      p.line(cv.p, cv.x, BLUE, 2.2);
    }
    // Number of samples for which the columns of dots are as long as the PDF is high:
    // one dot of d px covers d px of the value axis and d px of the density axis.
    var DOT = 6, lastN = 200;
    function sampleCount() { return samples ? Math.min(samples.length, lastN) : 0; }
    function dots(p) {
      var pxPerDensity = p.X(1) - p.X(0), pxPerValue = Math.abs(p.Y(1) - p.Y(0));
      lastN = Math.max(20, Math.min(2000, Math.round(pxPerDensity * pxPerValue / (DOT * DOT))));
      var bins = {}, g = [], dg = [], c = p.c, i;
      c.fillStyle = ORANGE;
      p.clip(function () {
        for (i = 0; i < lastN; i++) {
          var x = at(a, Math.min(Math.max(samples[i], 1e-7), 1 - 1e-7), null, g, dg).x;
          var row = Math.round(p.Y(x) / DOT), k = bins[row] = (bins[row] || 0) + 1;
          c.beginPath(); c.arc(p.X(0) + (k - 0.5) * DOT, row * DOT, DOT / 2 - 0.6, 0, 2 * Math.PI); c.fill();
        }
      });
      sinfo.innerHTML = lastN + ' samples: uniform random numbers ' + piece('y') + ', mapped through ' + piece('My') + '. Each dot is one sample.';
    }
    onResize(grid, draw);
    draw();
    // For the slideshow: the sliders glide from preset to preset. Returns the function that stops it.
    return { play: function () {
      var k = cfg.start, timer = setTimeout(function step() {
        k = (k + 1) % cfg.presets.length; press(buttons, k); glide(cfg.presets[k].a, 1600);
        timer = setTimeout(step, 4500);
      }, 1500);
      return function () { clearTimeout(timer); anim++; };
    } };
  }

  // ------------------------------------------------- 2. metalog interpolation
  function interpolation(root, cfg) {
    var P = cfg.presets, t = cfg.t, rowsA = [], rowsB = [], out = [], btnA = [], btnB = [];
    // the presets the demo opens with and returns to ("Reset")
    function named(n) { for (var k = 0; k < P.length; k++) if (P[k].name === n) return k; return 0; }
    var ia = named((cfg.start || [])[0]), ib = named((cfg.start || [])[1]), A = P[ia].a.slice(), B = P[ib].b.slice();
    var run = { a: 0, b: 0 };        // number of the current glide of each side; a new number ends the old one
    var grid = el('div', 'dgrid sides');
    var ca = el('div', 'dcol'), cm = el('div', 'dcol'), cb = el('div', 'dcol');
    var ha = el('h3', 'ha'), hb = el('h3', 'hb');
    ha.textContent = 'Coefficients A'; hb.textContent = 'Coefficients B';
    ca.appendChild(ha); cb.appendChild(hb);
    var pa = el('div', 'dbar pre'), pb = el('div', 'dbar pre'); ca.appendChild(pa); cb.appendChild(pb);
    var la = el('div', 'coefs'), lb = el('div', 'coefs'); ca.appendChild(la); cb.appendChild(lb);
    var hm = el('h3'); hm.innerHTML = 'PDF of the interpolated metalog'; cm.appendChild(hm);
    var cv = el('canvas', 'dplot'); cm.appendChild(cv);
    var trow = el('div', 'ctl'), tl = el('span', 'tname'), ti = el('input');
    ti.type = 'range'; ti.min = 0; ti.max = 1; ti.step = 0.005; ti.value = t; ti.setAttribute('aria-label', 'interpolation parameter t');
    trow.appendChild(tl); trow.appendChild(el('span', 'cmin katex', '0')); trow.appendChild(ti); trow.appendChild(el('span', 'cmax katex', '1'));
    cm.appendChild(trow);
    var res = el('div', 'interp'); cm.appendChild(res);
    grid.appendChild(ca); grid.appendChild(cm); grid.appendChild(cb);
    var note = el('p', 'dwarn');
    var bar = el('div', 'dbar');
    root.appendChild(grid); root.appendChild(note); root.appendChild(bar);
    cfg.ranges.forEach(function (r, i) {
      rowsA.push(coefRow(la, i + 1, r, A[i], function (v) { run.a++; A[i] = v; press(btnA, -1); draw(); }, 'ca', 3));
      rowsB.push(coefRow(lb, i + 1, r, B[i], function (v) { run.b++; B[i] = v; press(btnB, -1); draw(); }, 'cb', 3));
      var cell = el('span', 'icoef'); res.appendChild(cell); out.push(cell);
    });
    ti.addEventListener('input', function () { t = +ti.value; draw(); });
    // Move the sliders of one side to a preset in 0.35 s, as in the first demo.
    function glide(side, cur, rows, to, ms) {
      var from = cur.slice(), t0 = performance.now(), me = ++run[side];
      ms = ms || 350;
      (function step(now) {
        if (me !== run[side]) return;
        var s = Math.min(1, Math.max(0, now - t0) / ms), e = s * s * (3 - 2 * s);
        for (var i = 0; i < cur.length; i++) { cur[i] = s === 1 ? to[i] : from[i] + (to[i] - from[i]) * e; rows[i].set(cur[i]); }
        draw();
        if (s < 1) requestAnimationFrame(step);
      })(t0);
    }
    P.forEach(function (p, k) {
      btnA.push(button(pa, p.name, function () { press(btnA, k); glide('a', A, rowsA, p.a); }));
      btnB.push(button(pb, p.name, function () { press(btnB, k); glide('b', B, rowsB, p.b); }));
    });
    press(btnA, ia); press(btnB, ib);
    iconButton(bar, 'reset', 'Reset', '', function () {
      run.a++; run.b++; t = cfg.t; ti.value = t;
      P[ia].a.forEach(function (v, i) { A[i] = v; rowsA[i].set(v); }); P[ib].b.forEach(function (v, i) { B[i] = v; rowsB[i].set(v); });
      press(btnA, ia); press(btnB, ib); draw();
    });

    function draw() {
      var C = A.map(function (v, i) { return (1 - t) * v + t * B[i]; });
      var a = curve(A, cfg.bounds), b = curve(B, cfg.bounds), c = curve(C, cfg.bounds), i, pmax = 0;
      tl.innerHTML = piece('t') + num(t.toFixed(2));
      C.forEach(function (v, k) { out[k].innerHTML = piece('a', k + 1) + num(fmt(v, 3), 'strong'); });
      warn(note, a.valid && b.valid && c.valid);
      [a, b, c].forEach(function (z) { for (i = 0; i < z.p.length; i++) if (z.p[i] > pmax && Math.abs(z.x[i]) < cfg.bounds[1] * 0.995) pmax = z.p[i]; });
      pmax = Math.min(Math.max(pmax, 0.05), 20);
      var lo = cfg.bounds[0], hi = cfg.bounds[1];
      var p = new Plot(cv, { x: [lo * 1.08, hi * 1.08], y: [-0.13 * pmax, pmax * 1.12], pad: [8, 8, 8, 8] });
      p.arrow(p.X(lo * 1.05), p.Y(0), p.X(hi * 1.07), p.Y(0)); p.arrow(p.X(0), p.Y(0), p.X(0), p.Y(pmax * 1.1));
      [[lo, '$−π$'], [lo / 2, '$−π/2$'], [hi / 2, '$π/2$'], [hi, '$π$']].forEach(function (s) {
        p.tick(p.X(s[0]), p.Y(0), 0, 4); p.text(s[1], p.X(s[0]), p.Y(0) + 8, 'center', 'top');
      });
      var tk = nice(pmax * 0.9);
      p.tick(p.X(0), p.Y(tk), 4, 0); p.text('$' + tk + '$', p.X(0) - 8, p.Y(tk), 'right', 'middle');
      p.area(c.x, c.p, PURPLE_FILL, false);
      p.line(a.x, a.p, BLUE, 1.6); p.line(b.x, b.p, TEAL, 1.6); p.line(c.x, c.p, PURPLE, 2.6);
      p.text('A', p.X(lo) + 4, p.Y(pmax * 1.08), 'left', 'top', BLUE); p.text('B', p.X(lo) + 22, p.Y(pmax * 1.08), 'left', 'top', TEAL);
      p.text('interpolated', p.X(lo) + 40, p.Y(pmax * 1.08), 'left', 'top', PURPLE);
    }
    onResize(grid, draw);
    draw();
    // For the slideshow: slide, switch, slide, switch, slide. t runs to the other side;
    // there the side it has left takes the next preset, and t runs back to it. So the
    // interpolated distribution passes through four presets, and the next time the scene
    // is shown it goes on from the last one. Made for a scene of 20 s. Returns the function
    // that stops it.
    return { play: function () {
      var chain = ['Skewed', 'Multimodal', 'Gaussian-like', 'Uniform', 'Slice'];
      var SLIDE = 5200, SWITCH = 1800, GLIDE = 1000;               // ms; three slides and two switches are 19.2 s
      var first = demoState.chainAt || 0, raf = 0, t0 = performance.now(), done = -1;
      demoState.chainAt = (first + 3) % chain.length;
      function preset(i) { var name = chain[(first + i) % chain.length]; for (var k = 0; k < P.length; k++) if (P[k].name === name) return k; return 0; }
      function put(side, k, ms) {
        if (side === 'a') { press(btnA, k); glide('a', A, rowsA, P[k].a, ms); } else { press(btnB, k); glide('b', B, rowsB, P[k].b, ms); }
      }
      put('a', preset(0), 1); put('b', preset(1), 1);
      (function step(now) {
        var e = Math.max(0, now - t0), n = Math.min(4, Math.floor(e / (SLIDE + SWITCH))), u = e - n * (SLIDE + SWITCH);
        if (n > 2 || (n === 2 && u > SLIDE)) { n = 2; u = SLIDE; }     // after the third slide: stay
        if (u <= SLIDE) {
          var x = u / SLIDE; x = x * x * (3 - 2 * x);                // slow at both ends
          t = n % 2 ? 1 - x : x;
        } else {
          t = n % 2 ? 0 : 1;
          if (done < n) { done = n; put(n % 2 ? 'b' : 'a', preset(n + 2), GLIDE); }   // the side t has left takes the next preset
        }
        ti.value = t; draw();
        raf = requestAnimationFrame(step);
      })(t0);
      return function () { cancelAnimationFrame(raf); run.a++; run.b++; };
    } };
  }

  // ------------------------------------------------------ 3. metalog fitting
  function fitting(root, cfg) {
    var target = 0, k = cfg.start, buttons = [];
    var top = el('div', 'dbar'); top.appendChild(el('span', 'dlabel', 'Target:'));
    cfg.targets.forEach(function (tg, i) { buttons.push(button(top, tg.name, function () { target = i; press(buttons, i); draw(); })); });
    press(buttons, 0);
    var trow = el('div', 'ctl'), tl = el('span', 'tname'), ti = el('input');
    ti.type = 'range'; ti.min = cfg.terms[0]; ti.max = cfg.terms[1]; ti.step = 1; ti.value = k; ti.setAttribute('aria-label', 'number of terms');
    trow.appendChild(tl); trow.appendChild(el('span', 'cmin', String(cfg.terms[0]))); trow.appendChild(ti); trow.appendChild(el('span', 'cmax', String(cfg.terms[1])));
    var cv = el('canvas', 'dplot tall'), info = el('p', 'dinfo keep'), note = el('p', 'dwarn');
    root.appendChild(top); root.appendChild(cv); root.appendChild(trow); root.appendChild(info); root.appendChild(note);
    ti.addEventListener('input', function () { k = +ti.value; draw(); });

    // Fit of a k-term metalog to the quantiles q_i at y_i = (i + 0.5) / n: linear least squares
    // (Keelin 2016). For a bounded target the quantiles are first mapped by z = ln((x - l) / (u - x)).
    // Near a bound the density of a bounded metalog behaves like distance^(1/s - 1), with s the
    // weight of the logarithm at that end: s0 = a2 - a3/2 + a6/4 - a8/8 ... at the lower bound,
    // s1 = a2 + a3/2 + a6/4 + a8/8 ... at the upper one. s > 1 lets the density grow without
    // limit, s < 1 lets it fall to zero. For a target whose density is finite and positive at
    // both bounds (tg.ends) the fit is made with s0 = s1 = 1: a2 = 1 - a6/4 - a10/16 ... and
    // a3 = -(a8/4 + a12/16 ...) are put into the other columns, and the rest is least squares.
    function share(l) {            // where column l goes: [2 or 3, factor]; null: nowhere
      if (l < 6 || l % 2) return null;
      var pw = l / 2 - 1;
      return pw % 2 ? [3, 2 * Math.pow(0.5, pw)] : [2, Math.pow(0.5, pw)];
    }
    function fit(tg, k) {
      var n = tg.q.length, rows = [], rhs = [], g = [], dg = [], i, l, fix = !!tg.ends && k >= 2, keep = [];
      for (l = 1; l <= k; l++) if (!fix || (l !== 2 && l !== 3)) keep.push(l);
      for (i = 0; i < n; i++) {
        terms((i + 0.5) / n, k, g, dg);
        var x = tg.q[i];
        if (tg.bounds) { var e = 1e-9 * (tg.bounds[1] - tg.bounds[0]); x = Math.min(Math.max(x, tg.bounds[0] + e), tg.bounds[1] - e); x = Math.log((x - tg.bounds[0]) / (tg.bounds[1] - x)); }
        if (!fix) { rows.push(g.slice(0, k)); rhs.push(x); continue; }
        rows.push(keep.map(function (c) { var sh = share(c); return g[c - 1] - (sh ? sh[1] * g[sh[0] - 1] : 0); }));
        rhs.push(x - g[1]);
      }
      var z = lstsq(rows, rhs);
      if (!fix) return z;
      var a = []; for (l = 0; l < k; l++) a.push(0);
      a[1] = 1;
      keep.forEach(function (c, j) { a[c - 1] = z[j]; var sh = share(c); if (sh) a[sh[0] - 1] -= sh[1] * z[j]; });
      return a;
    }
    function draw() {
      var tg = cfg.targets[target], a = fit(tg, k), c = curve(a, tg.bounds, 2400), i, pmax = 0, g = [], dg = [];
      demoState.fit = a;
      tl.innerHTML = 'Terms <b>' + k + '</b>';
      for (i = 0; i < tg.p.length; i++) if (tg.p[i] > pmax) pmax = tg.p[i];
      var lo = tg.range[0], hi = tg.range[1], span = hi - lo;
      var p = new Plot(cv, { x: [lo - 0.04 * span, hi + 0.04 * span], y: [-0.1 * pmax, pmax * 1.35], pad: [8, 8, 8, 8] });
      // target: bars for data, a filled curve for an analytic density
      p.clip(function () {
        var cx = p.c; cx.fillStyle = '#d5d5df';
        if (tg.bars) {
          var bw = tg.x[1] - tg.x[0];
          for (i = 0; i < tg.x.length; i++) cx.fillRect(p.X(tg.x[i] - bw / 2), p.Y(tg.p[i]), p.X(tg.x[i] + bw / 2) - p.X(tg.x[i] - bw / 2) + 0.5, p.Y(0) - p.Y(tg.p[i]));
        }
      });
      if (!tg.bars) p.area(tg.x, tg.p, '#d5d5df', false);
      p.arrow(p.X(lo - 0.03 * span), p.Y(0), p.X(hi + 0.035 * span), p.Y(0));
      tg.ticks.forEach(function (s) { p.tick(p.X(s[0]), p.Y(0), 0, 4); p.text('$' + s[1] + '$', p.X(s[0]), p.Y(0) + 8, 'center', 'top'); });
      var tk = nice(pmax * 0.9);
      p.c.strokeStyle = GREY; p.c.lineWidth = 1; p.c.setLineDash([3, 4]);
      p.c.beginPath(); p.c.moveTo(p.X(lo), p.Y(tk)); p.c.lineTo(p.X(hi), p.Y(tk)); p.c.stroke(); p.c.setLineDash([]);
      p.text('density $' + tk + '$', p.X(lo) + 2, p.Y(tk) - 4, 'left', 'bottom', '#555');
      p.line(c.x, c.p, BLUE, 2.4);
      p.text('target', p.X(hi), p.Y(pmax * 1.32), 'right', 'top', '#666'); p.text(k + '-term metalog', p.X(hi) - 52, p.Y(pmax * 1.32), 'right', 'top', BLUE);
      // Wasserstein-1 distance: mean distance between the quantiles of target and fit
      var w1 = 0, n = tg.q.length;
      for (i = 0; i < n; i++) w1 += Math.abs(at(a, (i + 0.5) / n, tg.bounds, g, dg).x - tg.q[i]);
      info.innerHTML = 'Wasserstein-1 distance between target and fit: ' + num((w1 / n).toFixed(4)) +
          ' (mean distance of ' + n + ' quantiles). ' + (tg.note || '');
      warn(note, c.valid);
    }
    onResize(cv, draw);
    draw();
    // For the slideshow: the number of terms grows from the smallest to the largest, with
    // another target each time the scene is shown. Returns the function that stops it.
    return { play: function () {
      var turn = demoState.fitTurn = (demoState.fitTurn || 0) + 1;
      target = (turn - 1) % cfg.targets.length; press(buttons, target);
      k = cfg.terms[0]; ti.value = k; draw();
      var timer = setInterval(function () { k = k < cfg.terms[1] ? k + 1 : cfg.terms[0]; ti.value = k; draw(); }, 1300);
      return function () { clearInterval(timer); };
    } };
  }

  // ---------------------------------------------------------------- images
  // Blending of renderings in linear light: 8-bit sRGB values are decoded, mixed and encoded.
  var LIN = new Float32Array(256), EN = 65535, ENC = new Uint8ClampedArray(EN + 1);
  (function () {
    for (var i = 0; i < 256; i++) { var u = i / 255; LIN[i] = u <= 0.04045 ? u / 12.92 : Math.pow((u + 0.055) / 1.055, 2.4); }
    for (var j = 0; j <= EN; j++) { var v = j / EN; ENC[j] = Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)); }
  })();
  // Decoded pixels are kept for the PIXEL_KEEP images used last (3.1 MB each at 512 x 512);
  // an image that was dropped is decoded again from the cache of the browser.
  var pixelCache = {}, pixelOrder = [], PIXEL_KEEP = 40;
  function used(src) {
    var k = pixelOrder.indexOf(src);
    if (k >= 0) pixelOrder.splice(k, 1);
    pixelOrder.push(src);
    trim();
  }
  function trim() {
    for (var k = 0; pixelOrder.length > PIXEL_KEEP && k < pixelOrder.length;) {
      var old = pixelCache[pixelOrder[k]];
      if (old && !old.lin) { k++; continue; }     // still loading: keep it
      delete pixelCache[pixelOrder[k]]; pixelOrder.splice(k, 1);
    }
  }
  // Pixels of an image as linear floats (cached by address). cb(err, {w, h, lin}).
  function pixels(src, cb) {
    var hit = pixelCache[src];
    used(src);
    if (hit) { if (hit.lin) cb(null, hit); else hit.wait.push(cb); return; }
    hit = pixelCache[src] = { wait: [cb] };
    // an image that the page holds in memory is drawn from there, without a request
    var have = window.MMLoad && window.MMLoad.image(src), img = have || new Image();
    function ready() {
      var c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      var x = c.getContext('2d'); x.drawImage(img, 0, 0);
      var d = x.getImageData(0, 0, c.width, c.height).data, lin = new Float32Array(c.width * c.height * 3);
      for (var i = 0, j = 0; i < d.length; i += 4) { lin[j++] = LIN[d[i]]; lin[j++] = LIN[d[i + 1]]; lin[j++] = LIN[d[i + 2]]; }
      hit.w = c.width; hit.h = c.height; hit.lin = lin;
      if (window.MMLoad) window.MMLoad.mark(src);
      hit.wait.forEach(function (f) { f(null, hit); }); hit.wait = null;
      trim();
    }
    if (have) { ready(); return; }
    img.onload = ready;
    img.onerror = function () { delete pixelCache[src]; if (window.MMLoad) window.MMLoad.mark(src, false); hit.wait.forEach(function (f) { f(new Error('image not loaded: ' + src)); }); };
    img.src = src;
  }
  // Draw the weighted mix of images into a canvas. parts: [[src, weight], ...]; token guards against stale draws.
  // While the images of the newest call have not arrived, the box of the canvas shows the
  // loading sign (canvas.__pill, set by imageBox); the picture of the call before stays.
  function imageBox(parent, cls) {
    var box = el('div', 'imgbox' + (cls ? ' ' + cls : '')), canvas = el('canvas');
    box.appendChild(canvas); parent.appendChild(box);
    if (window.MMLoad) canvas.__pill = window.MMLoad.pill(box);
    return canvas;
  }
  function mix(canvas, parts, done) {
    var pill = canvas.__pill;
    if (pill) pill.wait();
    parts = parts.filter(function (p) { return p[1] > 1e-6; });
    var token = canvas.__mix = (canvas.__mix || 0) + 1, got = [], left = parts.length;
    parts.forEach(function (p, k) {
      pixels(p[0], function (err, px) {
        if (err) { if (pill && token === canvas.__mix) pill.fail(); if (done) done(err); return; }
        got[k] = px;
        // not complete yet, or a newer picture is shown already. A picture that is newer than
        // the one shown is drawn even if it is no longer the newest asked for: while the
        // point moves on, the image follows it instead of standing still.
        if (--left > 0 || token < (canvas.__shown || 0)) return;
        canvas.__shown = token;
        var w = got[0].w, h = got[0].h;
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        var ctx = canvas.getContext('2d'), out = ctx.createImageData(w, h), o = out.data, n = w * h * 3, i, j, q;
        if (parts.length === 1) {
          var l0 = got[0].lin; for (i = 0, j = 0; i < n; i += 3, j += 4) { o[j] = ENC[(l0[i] * EN + 0.5) | 0]; o[j + 1] = ENC[(l0[i + 1] * EN + 0.5) | 0]; o[j + 2] = ENC[(l0[i + 2] * EN + 0.5) | 0]; o[j + 3] = 255; }
        } else {
          var acc = new Float32Array(n);
          for (q = 0; q < parts.length; q++) { var lq = got[q].lin, wq = parts[q][1]; for (i = 0; i < n; i++) acc[i] += wq * lq[i]; }
          for (i = 0, j = 0; i < n; i += 3, j += 4) { o[j] = ENC[(acc[i] * EN + 0.5) | 0]; o[j + 1] = ENC[(acc[i + 1] * EN + 0.5) | 0]; o[j + 2] = ENC[(acc[i + 2] * EN + 0.5) | 0]; o[j + 3] = 255; }
        }
        ctx.putImageData(out, 0, 0);
        if (pill) { if (token === canvas.__mix) pill.done(); else pill.again(); canvas.parentNode.classList.add('got'); }
        if (done) done(null);
      });
    });
  }

  // A box for the frames of a sequence. show(url) draws the frame as soon as the page holds
  // it (the frames are fetched ahead; one that is asked for early is fetched at once);
  // until then the frame before stays, under the loading sign.
  function frameBox(parent, cls) {
    var canvas = imageBox(parent, cls), want = null, pill = canvas.__pill;
    function paint(im) {
      if (canvas.width !== im.naturalWidth || canvas.height !== im.naturalHeight) { canvas.width = im.naturalWidth; canvas.height = im.naturalHeight; }
      canvas.getContext('2d').drawImage(im, 0, 0);
      canvas.parentNode.classList.add('got');
      if (pill) pill.done();
    }
    function show(url) {
      if (url === want) return;
      want = url;
      var L = window.MMLoad, im = L && L.image(url);
      if (im) { paint(im); return; }
      if (!L) return;
      if (pill) pill.wait();
      L.need(url, function (got) { if (want !== url) return; if (got) paint(got); else if (pill) pill.fail(); });
    }
    // Two neighbouring frames laid over each other, the second with the share f (0..1): a
    // position between two frames, as in the talk. If one of them is not there yet, the
    // nearer one alone.
    function blend(a, b, f) {
      var L = window.MMLoad, ia = L && L.image(a), ib = L && L.image(b);
      if (a === b || f < 0.002 || f > 0.998 || !ia || !ib) { show(f < 0.5 || a === b ? a : b); return; }
      want = a + ' ' + b + ' ' + f.toFixed(3);
      paint(ia);
      var c = canvas.getContext('2d'); c.globalAlpha = f; c.drawImage(ib, 0, 0); c.globalAlpha = 1;
    }
    return { canvas: canvas, show: show, blend: blend };
  }
  function pad3(i) { return (i < 10 ? '00' : i < 100 ? '0' : '') + i; }
  // The frames 0..n of a sequence in the order of fetching: first a few spread over the
  // whole range, then twice as many, and so on, so that every position soon has a frame
  // near it; "at" maps a position 0..1 to a frame (where the frames change fastest, more
  // of them come early).
  function spread(n, at) {
    var seen = {}, out = [], L, k, i;
    for (L = 8; L <= 2 * n; L *= 2) for (k = 0; k <= L; k++) { i = at(k / L); if (!seen[i]) { seen[i] = 1; out.push(i); } }
    for (i = 0; i <= n; i++) if (!seen[i]) out.push(i);
    return out;
  }
  // ------------------------------------------- 7. a sequence of frames (continuous edit)
  // One row under the image, as wide as the image: the play button, then the slider
  // between the names of its two ends.
  function sequence(root, cfg) {
    var n = cfg.n - 1, k = 0, stop = null, MS = cfg.ms || 6000;
    function url(i) { return cfg.dir + 'f_' + pad3(i) + '.webp'; }
    var block = el('div', 'dfit one'), box = frameBox(block);
    var row = el('div', 'ctl'), ti = el('input');
    ti.type = 'range'; ti.min = 0; ti.max = n; ti.step = 'any'; ti.value = k; ti.setAttribute('aria-label', 'position in the edit');
    block.appendChild(row); root.appendChild(block);
    // The position is a number that may lie between two frames: the knob moves evenly
    // also where the edit runs slowly (with whole frames it went in steps there).
    function set(x) {
      k = Math.max(0, Math.min(n, x)); ti.value = k;
      var a = Math.floor(k);
      box.blend(url(a), url(Math.min(n, a + 1)), k - a);
    }
    function halt() { if (stop) { stop(); stop = null; } }
    // From frame a to frame b on the easing of the talk; the whole edit takes MS (the
    // time of the talk), a part of it its share.
    function sweep(a, b, done) {
      var T = Math.max(500, MS * Math.abs(b - a) / n), e = 0;
      halt();
      stop = animate(root, function (dt) {
        e += dt; set(a + (b - a) * smooth(e / T));
        if (e >= T) { stop = null; if (done) done(); return false; }
      });
    }
    var player = playButton(row, function (go) { if (go) sweep(k >= n ? 0 : k, n, function () { player.show(false); }); else halt(); }, null, 'the edit');
    row.appendChild(el('span', 'cmin', cfg.ends[0])); row.appendChild(ti); row.appendChild(el('span', 'cmax', cfg.ends[1]));
    ti.addEventListener('input', function () { player.stop(); set(+ti.value); });
    if (window.MMLoad) window.MMLoad.note(box.canvas.parentNode, sequence.files({ cfg: cfg }), 'frames');
    if (window.MMPreload) window.MMPreload(sequence.files({ cfg: cfg }), true);
    set(0);
    // For the slideshow: the edit runs to its end, rests, runs back and rests. The scene
    // takes one such round (ms of the returned function).
    return { play: function () {
      var HOLD = 1000, round = 2 * (MS + HOLD), e = 0;
      var end = animate(root, function (dt) {
        e += dt;
        var u = e % round;
        set(n * (u < MS ? smooth(u / MS) : u < MS + HOLD ? 1 : u < 2 * MS + HOLD ? 1 - smooth((u - MS - HOLD) / MS) : 0));
      });
      end.ms = round;
      return end;
    } };
  }

  sequence.files = function (v) {
    var n = v.cfg.n - 1;
    return spread(n, function (u) { return Math.round(u * n); }).map(function (i) { return v.cfg.dir + 'f_' + pad3(i) + '.webp'; });
  };

  // ------------------------------------------- 8. differentiable rendering
  // The error of every optimizer step as a curve; the place on the curve chooses the step
  // whose rendering is shown next to the photograph. The steps are spread along the axis
  // by log(1 + step): most of the change happens in the first steps.
  function diffrend(root, cfg) {
    var T = cfg.targets, sel = cfg.sel || 0, me = T[sel], N = me.n - 1, stop = null;
    var PLAY = cfg.play || { ms: 5200, power: 4, hold: 1000 };
    var LN = Math.log(1 + N);
    function pos(i) { return Math.log(1 + i) / LN; }
    function stepAt(u) { return Math.max(0, Math.min(N, Math.round(Math.exp(Math.max(0, Math.min(1, u)) * LN) - 1))); }
    function url(t, i) { return t.dir + 'f_' + pad3(i) + '.webp'; }
    function order(t) { return spread(t.n - 1, stepAt).map(function (i) { return url(t, i); }); }
    var fresh = demoState.diffStep == null, step = fresh ? 0 : Math.min(N, demoState.diffStep);
    var block = el('div', 'dfit two diff'), pair = el('div', 'dpair'), f1 = el('figure'), f2 = el('figure');
    var cap1 = el('figcaption', null, 'Real-world reference'), cap2 = el('figcaption');
    f1.appendChild(cap1); f2.appendChild(cap2); pair.appendChild(f1); pair.appendChild(f2);
    var ref = frameBox(f1), ours = frameBox(f2);
    var cv = el('canvas', 'dplot curve'), info = el('p', 'dinfo');
    cv.tabIndex = 0; cv.setAttribute('role', 'slider'); cv.setAttribute('aria-label', 'optimizer step'); cv.setAttribute('aria-valuemin', 0); cv.setAttribute('aria-valuemax', N);
    var wrap = el('div', 'diffwrap'), side = el('div', 'dcurve');
    // one row under the curve: the play button, then the numbers of the chosen step
    var row = el('div', 'ctl read');
    block.appendChild(pair); side.appendChild(cv); side.appendChild(row); wrap.appendChild(block); wrap.appendChild(side); root.appendChild(wrap);
    var ymax = 0;
    me.mae.forEach(function (v) { if (v > ymax) ymax = v; });
    ymax = Math.ceil(ymax * 20 + 0.2) / 20;
    var plot = null;
    function draw() {
      var p = plot = new Plot(cv, { x: [0, 1], y: [0, ymax], pad: [12, 18, 46, 52] }), c = p.c, x0 = p.X(0), y0 = p.Y(0);
      p.arrow(x0, y0, p.X(1) + 12, y0); p.arrow(x0, y0, x0, p.Y(ymax) - 6);
      p.text('optimizer steps', (x0 + p.X(1)) / 2, y0 + 27, 'center', 'top'); p.text('MAE', x0 + 8, p.Y(ymax) - 6, 'left', 'top');
      (p.r - p.l < 330 ? [0, 3, 30, N] : [0, 1, 3, 10, 30, 100, 300, N]).forEach(function (i) {     // (fewer marks on a narrow plot)
        if (i > N) return;
        p.tick(p.X(pos(i)), y0, 0, 4); p.text('$' + i + '$', p.X(pos(i)), y0 + 8, 'center', 'top');
      });
      for (var y = 0.05; y < ymax - 1e-9; y += 0.05) { p.tick(x0, p.Y(y), 4, 0); p.text('$' + y.toFixed(2) + '$', x0 - 8, p.Y(y), 'right', 'middle'); }
      var xs = []; for (var i = 0; i <= N; i++) xs.push(pos(i));
      p.line(xs, me.mae, BLUE, 2.2);
      if (me.best != null) {                  // the step the optimization kept as its best
        c.strokeStyle = BLUE; c.lineWidth = 1.5; c.beginPath(); c.arc(p.X(pos(me.best)), p.Y(me.mae[me.best]), 5.5, 0, 2 * Math.PI); c.stroke();
        p.text('best', p.X(pos(me.best)) - 10, p.Y(me.mae[me.best]) - 8, 'right', 'bottom', BLUE);
      }
      var cx = p.X(pos(step)), cy = p.Y(me.mae[step]);
      c.strokeStyle = ORANGE; c.lineWidth = 1.5; c.setLineDash([4, 4]); c.beginPath(); c.moveTo(cx, p.Y(ymax)); c.lineTo(cx, y0); c.stroke(); c.setLineDash([]);
      c.fillStyle = ORANGE; c.beginPath(); c.arc(cx, cy, 6.5, 0, 2 * Math.PI); c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
    }
    function set(i) {
      step = Math.max(0, Math.min(N, Math.round(i))); demoState.diffStep = step;
      ours.show(url(me, step));
      cap2.innerHTML = 'Ours, step ' + num(String(step));
      info.innerHTML = 'Step ' + num(String(step)) + ' of ' + num(String(N)) + ' (epoch ' + num(String(Math.floor(step / me.batches))) + '): MAE ' + num(me.mae[step].toFixed(4)) +
        ' on linear radiance at ' + num(String(me.spp)) + ' samples per pixel.' + (me.best != null ? ' Best step: ' + num(String(me.best)) + ', MAE ' + num(me.mae[me.best].toFixed(4)) + '.' : '');
      cv.setAttribute('aria-valuenow', step);
      draw();
    }
    function halt() { if (stop) { stop(); stop = null; } }
    // As in the talk: all steps in PLAY.ms, the step by time as N (t / T) ^ PLAY.power, slow
    // through the first steps, where most of the change happens. From the current step.
    function run(done) {
      var e = step >= N ? 0 : Math.pow(step / N, 1 / PLAY.power) * PLAY.ms;
      halt();
      stop = animate(root, function (dt) {
        e += dt; set(N * Math.pow(Math.min(1, e / PLAY.ms), PLAY.power));
        if (e >= PLAY.ms) { stop = null; if (done) done(); return false; }
      });
    }
    var player = playButton(row, function (go) { if (go) run(function () { player.show(false); }); else halt(); }, null, 'the optimization');
    row.appendChild(info);
    // the curve is the control: a press or drag along it, or the arrow keys
    var down = false, from = null;
    function at(e) { var r = cv.getBoundingClientRect(); return plot ? stepAt((e.clientX - r.left - plot.l) / (plot.r - plot.l)) : step; }
    cv.addEventListener('pointerdown', function (e) {
      down = true; cv.setPointerCapture(e.pointerId); player.stop();
      if (e.pointerType === 'touch') from = e.clientX; else { from = null; set(at(e)); }
    });
    cv.addEventListener('pointermove', function (e) { if (!down) return; if (from != null) { if (Math.abs(e.clientX - from) < 6) return; from = null; } set(at(e)); });
    cv.addEventListener('pointerup', function (e) { if (down && from != null) set(at(e)); down = false; from = null; });
    cv.addEventListener('pointercancel', function () { down = false; from = null; });
    cv.addEventListener('keydown', function (e) {
      var d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : e.key === 'PageUp' ? 10 : e.key === 'PageDown' ? -10 : 0;
      if (e.key === 'Home') { e.preventDefault(); player.stop(); set(0); return; }
      if (e.key === 'End') { e.preventDefault(); player.stop(); set(N); return; }
      if (d) { e.preventDefault(); player.stop(); set(step + d); }
    });
    onResize(cv, draw);
    ref.show(me.ref);
    var all = order(me); T.forEach(function (t, k) { if (k !== sel) all = all.concat(order(t)); });
    if (window.MMLoad) window.MMLoad.note(ours.canvas.parentNode, order(me), 'frames');
    if (window.MMPreload) window.MMPreload([me.ref].concat(all), true);
    set(step);
    // For the slideshow: the optimization runs from the first step to the last in the time
    // of the talk, rests and starts again; the scene takes three such rounds.
    return { play: function () {
      var round = PLAY.ms + PLAY.hold, e = 0;
      var end = animate(root, function (dt) { e += dt; set(N * Math.pow(Math.min(1, (e % round) / PLAY.ms), PLAY.power)); });
      end.ms = 3 * round;
      return end;
    } };
  }
  diffrend.files = function (v) {
    var T = v.cfg.targets, sel = v.cfg.sel || 0, out = [T[sel].ref];
    [T[sel]].concat(T.filter(function (t, k) { return k !== sel; })).forEach(function (t) {
      var N = t.n - 1, LN = Math.log(1 + N);
      spread(N, function (u) { return Math.max(0, Math.min(N, Math.round(Math.exp(u * LN) - 1))); }).forEach(function (i) { out.push(t.dir + 'f_' + pad3(i) + '.webp'); });
    });
    return out;
  };

  // ------------------------------------------- 4. roughness interpolation
  function roughness(root, cfg) {
    var lam = 0.5;
    var pair = el('div', 'dpair'), f1 = el('figure'), f2 = el('figure');
    var cap1 = el('figcaption'), cap2 = el('figcaption');
    f1.appendChild(cap1); f2.appendChild(cap2); pair.appendChild(f1); pair.appendChild(f2);
    var c1 = imageBox(f1), c2 = imageBox(f2);
    if (window.MMLoad) window.MMLoad.note(c1.parentNode, cfg.ours.concat(cfg.tr), 'renderings');
    var trow = el('div', 'ctl'), tl = el('span', 'tname'), ti = el('input');
    ti.type = 'range'; ti.min = 0; ti.max = 1; ti.step = 0.005; ti.value = lam; ti.setAttribute('aria-label', 'interpolation parameter lambda');
    trow.appendChild(tl); trow.appendChild(el('span', 'cmin katex', '0')); trow.appendChild(ti); trow.appendChild(el('span', 'cmax katex', '1'));
    var block = el('div', 'dfit two'); block.appendChild(pair); block.appendChild(trow); root.appendChild(block);
    // As in the material interpolation demo, the mix is not shown (decision of the author).
    function parts(list, x) {       // the two neighbouring renderings and their weights
      var n = list.length - 1, s = Math.min(Math.floor(x * n), n - 1), f = x * n - s;
      return [[list[s], 1 - f], [list[s + 1], f]];
    }
    function draw() {
      var n = cfg.lambda.length - 1;
      var alpha = cfg.alpha[0] + lam * (cfg.alpha[n] - cfg.alpha[0]);
      tl.innerHTML = piece('lambda') + num(lam.toFixed(2));
      cap1.innerHTML = 'Ours, ' + piece('lambda') + num(lam.toFixed(2)); cap2.innerHTML = 'TR, ' + piece('alpha') + num(alpha.toFixed(3));
      mix(c1, parts(cfg.ours, lam)); mix(c2, parts(cfg.tr, lam));
    }
    ti.addEventListener('input', function () { lam = +ti.value; draw(); });
    draw();
    // For the slideshow: lambda runs from 0 to 1 and back in 10 s. Returns the function that stops it.
    return { play: function () {
      var raf = 0, t0 = performance.now();
      (function step(now) {
        lam = 0.5 - 0.5 * Math.cos(2 * Math.PI * (now - t0) / 10000);
        ti.value = lam; draw();
        raf = requestAnimationFrame(step);
      })(t0);
      return function () { cancelAnimationFrame(raf); };
    } };
  }

  // ---------------------------------------------- 5. fitted and edited
  function editing(root, cfg) {
    var pos = 0.5;
    var box = el('div', 'wipe'), a = el('img'), b = el('img'), bar = el('div', 'wipebar');
    a.src = cfg.fitted; a.alt = 'Fitted'; b.src = cfg.edited; b.alt = 'Edited'; b.className = 'over'; a.draggable = false; b.draggable = false;
    var la = el('span', 'wl left', 'Fitted'), lb = el('span', 'wl right', 'Edited');
    box.appendChild(a); box.appendChild(b); box.appendChild(bar); box.appendChild(la); box.appendChild(lb);
    if (window.MMLoad) (function () {          // the loading sign until both images are there
      var pill = window.MMLoad.pill(box), left = 2;
      function one(i) { window.MMLoad.mark(i.getAttribute('src')); if (--left === 0) { pill.done(); box.classList.add('got'); } }
      pill.wait();
      [a, b].forEach(function (i) {
        if (i.complete && i.naturalWidth) { one(i); return; }
        i.addEventListener('load', function () { one(i); }); i.addEventListener('error', function () { pill.fail(); });
      });
    })();
    var trow = el('div', 'ctl line'), ti = el('input');
    ti.type = 'range'; ti.min = 0; ti.max = 1; ti.step = 0.002; ti.value = pos; ti.setAttribute('aria-label', 'position of the dividing line');
    trow.appendChild(ti);
    var block = el('div', 'dfit one'); block.appendChild(box); block.appendChild(trow); root.appendChild(block);
    function draw() {
      b.style.clipPath = 'inset(0 0 0 ' + (pos * 100) + '%)'; bar.style.left = (pos * 100) + '%';
    }
    function move(e) { var r = box.getBoundingClientRect(); pos = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); ti.value = pos; draw(); }
    var down = false;
    // mouse: the line jumps to the pointer at once. Touch: it follows a sideways movement or a
    // tap; a swipe up or down scrolls the page (touch-action: pan-y) and leaves the line alone.
    var from = null;
    box.addEventListener('pointerdown', function (e) {
      down = true; box.setPointerCapture(e.pointerId);
      if (e.pointerType === 'touch') from = [e.clientX, e.clientY]; else { from = null; move(e); }
    });
    box.addEventListener('pointermove', function (e) {
      if (!down) return;
      if (from) { if (Math.abs(e.clientX - from[0]) < 6) return; from = null; }
      move(e);
    });
    box.addEventListener('pointerup', function (e) { if (down && from) move(e); down = false; from = null; });
    box.addEventListener('pointercancel', function () { down = false; from = null; });
    ti.addEventListener('input', function () { pos = +ti.value; draw(); });
    draw();
    // For the slideshow: the dividing line swings across the image, once in 6 s. Returns the function that stops it.
    return { play: function () {
      var raf = 0, t0 = performance.now();
      (function step(now) {
        pos = 0.5 + 0.38 * Math.sin(2 * Math.PI * (now - t0) / 6000);
        ti.value = pos; draw();
        raf = requestAnimationFrame(step);
      })(t0);
      return function () { cancelAnimationFrame(raf); };
    } };
  }

  // ------------------------------------------- 6. material interpolation
  // Renderings on a triangular grid of weights (i, j, k) / n. A point of the triangle lies
  // in one grid cell; the image is the mix of the three renderings at the corners of that
  // cell, weighted by the position inside the cell (linear in the weights, exact at the nodes).
  function triangle(root, cfg) {
    var n = cfg.n, w = [1 / 3, 1 / 3, 1 / 3];
    var grid = el('div', 'dgrid tri'), left = el('div', 'dcol'), right = el('div', 'dcol');
    var cv = el('canvas', 'dplot tri');
    // the row of the paths stands under the triangle it belongs to
    // (if label and buttons do not fit on one line, the buttons go under the label together)
    var pbar = el('div', 'dbar paths'), pset = el('span', 'pset'); pbar.appendChild(el('span', 'dlabel', 'Path:')); pbar.appendChild(pset);
    left.appendChild(cv); left.appendChild(pbar);
    var img = imageBox(right, 'trimg');
    grid.appendChild(left); grid.appendChild(right); root.appendChild(grid);
    var V = [];                       // screen positions of the three corners
    function layout() {
      // room above for the upper label and below for the lower two, each a name with its
      // weight under it; less of it on a small canvas (phone)
      var W = cv.clientWidth, H = cv.clientHeight, small = H < 300, top = small ? 51 : 68, rest = small ? 97 : 126;
      var side = Math.min(W - 60, (H - rest) / 0.866), cx = W / 2;
      V = [[cx, top], [cx - side / 2, top + side * 0.866], [cx + side / 2, top + side * 0.866]];
    }
    function toXY(u) { return [u[0] * V[0][0] + u[1] * V[1][0] + u[2] * V[2][0], u[0] * V[0][1] + u[1] * V[1][1] + u[2] * V[2][1]]; }
    function fromXY(x, y) {
      var d = (V[1][1] - V[2][1]) * (V[0][0] - V[2][0]) + (V[2][0] - V[1][0]) * (V[0][1] - V[2][1]);
      var a = ((V[1][1] - V[2][1]) * (x - V[2][0]) + (V[2][0] - V[1][0]) * (y - V[2][1])) / d;
      var b = ((V[2][1] - V[0][1]) * (x - V[2][0]) + (V[0][0] - V[2][0]) * (y - V[2][1])) / d;
      var u = [a, b, 1 - a - b], i;
      if (u[0] >= 0 && u[1] >= 0 && u[2] >= 0) return u;
      // a point outside goes to the nearest point of the border
      var best = null;
      for (i = 0; i < 3; i++) {
        var P = V[i], Q = V[(i + 1) % 3], ex = Q[0] - P[0], ey = Q[1] - P[1];
        var t = Math.min(1, Math.max(0, ((x - P[0]) * ex + (y - P[1]) * ey) / (ex * ex + ey * ey)));
        var dx = P[0] + t * ex - x, dy = P[1] + t * ey - y, dist = dx * dx + dy * dy;
        if (!best || dist < best.d) { best = { d: dist, u: [0, 0, 0] }; best.u[i] = 1 - t; best.u[(i + 1) % 3] = t; }
      }
      return best.u;
    }
    // corners of the grid cell that contains the weights, with the weights inside the cell
    function cell(u) {
      var a = u[0] * n, b = u[1] * n, i = Math.min(Math.floor(a + 1e-9), n), j = Math.min(Math.floor(b + 1e-9), n - i);
      var fa = a - i, fb = b - j, k = n - i - j;
      if (k === 0) return [[[i, j, 0], 1]];
      if (fa + fb <= 1 || k < 2) {
        return [[[i, j, k], 1 - fa - fb], [[i + 1, j, k - 1], fa], [[i, j + 1, k - 1], fb]];
      }
      return [[[i + 1, j + 1, k - 2], fa + fb - 1], [[i + 1, j, k - 1], 1 - fb], [[i, j + 1, k - 1], 1 - fa]];
    }
    function name(t) { function p(v) { return (v < 10 ? '0' : '') + v; } return cfg.dir + 'tri_' + p(t[0]) + '_' + p(t[1]) + '_' + p(t[2]) + cfg.ext; }
    function draw() {
      layout();
      var p = new Plot(cv, { x: [0, 1], y: [0, 1], pad: [0, 0, 0, 0] }), c = p.c;
      // The grid and the mix are not shown: the page presents every point as one image
      // (decision of the author). The triangle is drawn plain.
      c.fillStyle = '#f2f2ff'; c.strokeStyle = AXIS; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(V[0][0], V[0][1]); c.lineTo(V[1][0], V[1][1]); c.lineTo(V[2][0], V[2][1]); c.closePath(); c.fill(); c.stroke();
      c.fillStyle = '#777';
      V.forEach(function (v) { c.beginPath(); c.arc(v[0], v[1], 4.5, 0, 2 * Math.PI); c.fill(); });
      if (route) {                           // the path being travelled, and in orange the part behind the point
        c.lineJoin = 'round'; c.lineCap = 'round';
        c.strokeStyle = 'rgba(0, 0, 0, 0.18)'; c.lineWidth = 1.5; stroke(route.legs.length - 1, 1e9, 1);
        c.strokeStyle = ORANGE; c.lineWidth = 2.5; stroke(route.leg, route.seg, route.f);
      }
      var xy = toXY(w);
      c.fillStyle = ORANGE; c.beginPath(); c.arc(xy[0], xy[1], 8, 0, 2 * Math.PI); c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
      // At each corner the name of its material and, under the name, its weight.
      function wt(k) { return 'weight: $' + w[k].toFixed(2) + '$'; }
      p.text(cfg.materials[0], V[0][0], V[0][1] - 31, 'center', 'bottom'); p.text(wt(0), V[0][0], V[0][1] - 12, 'center', 'bottom');
      // the two lower labels start 24 px outside their corners; on a small triangle (phone)
      // they would run into each other and start at the edges of the plot instead
      c.font = FONT;
      var x1 = Math.max(4, V[1][0] - 24), x2 = Math.min(p.w - 4, V[2][0] + 24), y = V[1][1] + 12;
      if (x1 + c.measureText(cfg.materials[1]).width > x2 - c.measureText(cfg.materials[2]).width - 12) { x1 = 4; x2 = p.w - 4; }
      p.text(cfg.materials[1], x1, y, 'left', 'top'); p.text(wt(1), x1, y + 18, 'left', 'top');
      p.text(cfg.materials[2], x2, y, 'right', 'top'); p.text(wt(2), x2, y + 18, 'right', 'top');
      cv.setAttribute('aria-label', 'Weights: ' + cfg.materials.map(function (m, k) { return m.replace(/\$/g, '') + ' ' + w[k].toFixed(2); }).join(', '));
      mix(img, cell(w).map(function (q) { return [name(q[0]), q[1]]; }));
      // (not while the point travels a path: the order of fetching would change with every
      // cell and give up downloads that have just begun)
      if (!route || !route.stop) fetchAround();
    }
    // The whole set is fetched in the background, the renderings nearest to the chosen
    // point first; the order is renewed when the point enters another cell. Only the
    // files are fetched here: they are decoded when they are needed.
    var nodes = [], lastCell = '';
    (function () { for (var i = 0; i <= n; i++) for (var j = 0; j <= n - i; j++) nodes.push([i, j, n - i - j]); })();
    if (window.MMLoad) window.MMLoad.note(img.parentNode, nodes.map(name), 'renderings');
    function fetchAround() {
      if (!window.MMPreload) return;
      var key = cell(w).map(function (q) { return q[0].join('.'); }).join('|');
      if (key === lastCell) return;
      lastCell = key;
      function far(t) { var a = t[0] - w[0] * n, b = t[1] - w[1] * n, c = t[2] - w[2] * n; return a * a + b * b + c * c; }
      window.MMPreload(nodes.slice().sort(function (p, q) { return far(p) - far(q); }).map(name), true);
    }
    var down = false;
    // A press does not put the point at the new place at once: the point travels there in
    // 350 ms on the curve of the preset glides of the other demos, and the image changes
    // with it. If the pointer moves meanwhile (a drag), the goal moves with it; once the
    // point has arrived, it follows the pointer directly.
    var goal = null, trip = null, trips = 0;
    // ---- Paths: the point travels by itself along a closed way through the triangle.
    // "Teapot" is the way of the author's talk, from its own file of weights:
    // along two edges from corner to corner, then along the third with the outline of a
    // teapot on it. The others are drawn here: a spiral out of the middle and back, and a
    // three-leaved loop that comes near each corner. A way is a list of legs and a leg a
    // list of weights. Each leg is travelled on the easing of the talk, slow at its two
    // ends, in the time of the talk: EDGE for a leg as long as one edge, a longer one in
    // proportion.
    var H3 = Math.sqrt(3) / 2, EDGE = cfg.edge || 3200, LEAD = 350, route = null;
    function unit(u) { return [u[2] + u[0] / 2, u[0] * H3]; }             // weights -> a triangle of side 1
    function weights(x, y) {                                               // and back, kept inside the triangle
      var a = y / H3, c3 = x - a / 2, u = [Math.max(0, a), Math.max(0, 1 - a - c3), Math.max(0, c3)], t = u[0] + u[1] + u[2];
      return [u[0] / t, u[1] / t, u[2] / t];
    }
    function round(fn, turns, m) {                                         // a curve around the middle of the triangle
      var out = [], i, th, r;
      for (i = 0; i <= m; i++) { th = Math.PI / 2 + 2 * Math.PI * turns * i / m; r = fn(i / m, th); out.push(weights(0.5 + r * Math.cos(th), H3 / 3 + r * Math.sin(th))); }
      return out;
    }
    var PATHS = [
      ['Teapot', function () {
        var A = [0, 1, 0], B = [1, 0, 0], C = [0, 0, 1];
        var pot = (cfg.teapot || [[0, 0], [0, 1]]).map(function (q) { return [q[0], q[1], Math.max(0, 1 - q[0] - q[1])]; });
        pot.frames = true;       // one point per frame of the talk: travelled by frames, as there
        return [[A, B], [B, C], pot];
      }],
      ['Spiral', function () {
        var out = round(function (u) { return 0.27 * u; }, 3, 240);
        return [out, out.slice().reverse()];
      }],
      ['Trefoil', function () {       // a leg from the tip of one leaf to the next: slow near the corners
        var all = round(function (u, th) { return (0.07 + 0.42 * Math.pow((1 + Math.cos(3 * (th - Math.PI / 2))) / 2, 1.6)); }, 1, 240);
        return [all.slice(0, 81), all.slice(80, 161), all.slice(160)];
      }]
    ];
    var players = PATHS.map(function (q, k) {
      return playButton(pset, function (go) { if (go) startRoute(k); else pauseRoute(); }, q[0], 'the path "' + q[0] + '"');
    });
    // the legs up to leg number "leg", of the last one only up to segment seg and its part f
    function stroke(leg, seg, f) {
      var c = cv.getContext('2d'), j, i, P, a, b, last;
      c.beginPath();
      for (j = 0; j <= leg; j++) {
        P = route.legs[j].pts; last = j < leg ? P.length - 1 : Math.min(seg, P.length - 1);
        a = toXY(P[0]); if (j === 0) c.moveTo(a[0], a[1]); else c.lineTo(a[0], a[1]);
        for (i = 1; i <= last; i++) { b = toXY(P[i]); c.lineTo(b[0], b[1]); }
        if (j === leg && f > 0 && last + 1 < P.length) { a = toXY(P[last]); b = toXY(P[last + 1]); c.lineTo(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f); }
      }
      c.stroke();
    }
    function haltRoute() { if (route && route.stop) { route.stop(); route.stop = null; } }
    function stopRoute() { haltRoute(); route = null; players.forEach(function (p) { p.show(false); }); draw(); }
    function pauseRoute() { haltRoute(); draw(); }           // the point and its trace stay; play goes on from here
    // once: the way is travelled one time and the point rests at its end (slideshow)
    function startRoute(k, once) {
      trips++; trip = null;
      players.forEach(function (p, j) { p.show(j === k); });
      if (!route || route.k !== k) {
        haltRoute();
        route = { k: k, leg: 0, seg: 0, f: 0, e: 0, lead: 0, from: w.slice(), stop: null, total: 0,
          legs: PATHS[k][1]().map(function (pts) {
            var len = [0], i, a, b;
            for (i = 1; i < pts.length; i++) { a = unit(pts[i - 1]); b = unit(pts[i]); len.push(len[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
            var total = len[len.length - 1];
            return { pts: pts, ms: EDGE * Math.max(0.5, total),
                     at: len.map(function (v, i) { return pts.frames ? i / (pts.length - 1) : v / total; }) };
          }) };
        route.legs.forEach(function (L) { route.total += L.ms; });
      }
      var r = route;
      if (r.stop) return;
      r.stop = animate(root, function (dt) {
        if (r.lead < LEAD) {               // first to the start of the way, as after a press
          r.lead += dt;
          var q = Math.min(1, r.lead / LEAD), s2 = q * q * (3 - 2 * q), P0 = r.legs[0].pts[0];
          w = r.from.map(function (v, j) { return v + (P0[j] - v) * s2; });
          draw(); return;
        }
        r.e += dt;
        while (r.e >= r.legs[r.leg].ms) {
          if (once && r.leg === r.legs.length - 1) { r.e = r.legs[r.leg].ms; break; }
          r.e -= r.legs[r.leg].ms; r.leg = (r.leg + 1) % r.legs.length;
        }
        var L = r.legs[r.leg], u = smooth(r.e / L.ms), lo = 0, hi = L.at.length - 1;
        while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (L.at[mid] <= u) lo = mid; else hi = mid; }
        var f = L.at[hi] > L.at[lo] ? Math.min(1, (u - L.at[lo]) / (L.at[hi] - L.at[lo])) : 0;
        r.seg = lo; r.f = f;
        w = L.pts[lo].map(function (v, j) { return v + (L.pts[hi][j] - v) * f; });
        draw();
      });
    }
    function pick(e, press) {
      var r = cv.getBoundingClientRect(), to = fromXY(e.clientX - r.left, e.clientY - r.top);
      if (press && route) stopRoute();
      if (!press && !trip) { w = to; draw(); return; }
      goal = to;
      if (!press) return;
      var me = ++trips; trip = { from: w.slice(), t0: performance.now() };
      (function step(now) {
        if (me !== trips || !trip) return;
        var t = Math.min(1, Math.max(0, now - trip.t0) / 350), k = t * t * (3 - 2 * t);
        w = t === 1 ? goal : trip.from.map(function (v, i) { return v + (goal[i] - v) * k; });
        if (t === 1) trip = null;
        draw();
        if (trip) requestAnimationFrame(step);
      })(trip.t0);
    }
    cv.addEventListener('pointerdown', function (e) { if (e.pointerType === 'touch') return; down = true; cv.setPointerCapture(e.pointerId); pick(e, true); });
    cv.addEventListener('pointermove', function (e) { if (down) pick(e); });
    // Touch: a finger that starts on the triangle (or within 28 px of it) picks the point
    // and the page stays; a finger that starts beside it scrolls the page as usual.
    var finger = false;
    function onTriangle(t) {
      var r = cv.getBoundingClientRect(), x = t.clientX - r.left, y = t.clientY - r.top, q = toXY(fromXY(x, y));
      return Math.hypot(q[0] - x, q[1] - y) <= 28;
    }
    cv.addEventListener('touchstart', function (e) {
      finger = e.touches.length === 1 && onTriangle(e.touches[0]);
      if (finger) { if (e.cancelable) e.preventDefault(); pick(e.touches[0], true); }
    }, { passive: false });
    cv.addEventListener('touchmove', function (e) { if (finger && e.touches.length === 1) { if (e.cancelable) e.preventDefault(); pick(e.touches[0]); } }, { passive: false });
    cv.addEventListener('touchend', function () { finger = false; }); cv.addEventListener('touchcancel', function () { finger = false; });
    cv.addEventListener('pointerup', function () { down = false; }); cv.addEventListener('pointercancel', function () { down = false; });
    onResize(cv, draw);
    draw();
    demoState.cell = cell;
    // For the slideshow: the point travels the way of the talk (edges and teapot) once, in
    // the times of the talk, and rests at its end; the scene takes that long (ms of the
    // returned function).
    return { play: function () {
      startRoute(0, true);
      var end = function () { haltRoute(); route = null; };
      end.ms = LEAD + route.total + 1200;
      return end;
    } };
  }
  triangle.files = function (v) {                 // all renderings, those around the middle first
    var n = v.cfg.n, out = [], i, j;
    function p(x) { return (x < 10 ? '0' : '') + x; }
    for (i = 0; i <= n; i++) for (j = 0; j <= n - i; j++) out.push([i, j, n - i - j]);
    function far(t) { var a = t[0] - n / 3, b = t[1] - n / 3, c = t[2] - n / 3; return a * a + b * b + c * c; }
    return out.sort(function (a, b) { return far(a) - far(b); }).map(function (t) { return v.cfg.dir + 'tri_' + p(t[0]) + '_' + p(t[1]) + '_' + p(t[2]) + v.cfg.ext; });
  };

  var demoState = {};
  window.MMDemos = { metalog: metalog, interpolation: interpolation, fitting: fitting, roughness: roughness, editing: editing, triangle: triangle,
                     sequence: sequence, diffrend: diffrend,
                     // what a demo wants fetched ahead, in its order; null: the page takes all images of the entry
                     files: function (v) { var f = { triangle: triangle.files, sequence: sequence.files, diffrend: diffrend.files }[v.demo]; return f ? f(v) : null; },
                     math: { curve: curve, at: at, lstsq: lstsq, terms: terms, smooth: smooth }, state: demoState,
                     // true while an animation of a demo runs: the slideshow waits
                     playing: function () { return live > 0; },
                     decoded: function () { return Object.keys(pixelCache).length; } };
})();
