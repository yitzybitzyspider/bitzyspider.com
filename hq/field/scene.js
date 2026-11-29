// HQ field scene: everything that moves over the painting. Figures are drawn in ink strokes,
// one per agent, and act out that agent's state. Mist drifts, needles blow, cards sit on the table.
// No data access here: app.js hands in agents and stack counts. Coordinates are in painting units.
(function (root) {
  "use strict";
  var W = 1178, H = 664, INK = "31,29,26", FOG = "233,227,215", CARD = "246,240,226", SEAL = "181,57,42";

  function rng(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function hash(s) { var h = 2166136261; s = String(s); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function ease(k) { k = Math.max(0, Math.min(1, k)); return k * k * (3 - 2 * k); }

  // Where each group stands. Watchers keep the ridge on the right, workers dig in the middle of the
  // field, builders raise a frame beside them. Any number of agents fits: rows step toward the viewer.
  var SLOT = {
    watch: function (i) { var row = Math.floor(i / 5), k = i % 5; return { x: 884 + k * 23 - row * 10, y: 331 + row * 17, h: 33 + row * 2 }; },
    work: function (i) { var row = Math.floor(i / 5), k = i % 5; return { x: 372 + k * 38 + row * 19, y: 426 + row * 30 + (k % 2) * 5, h: 32 + row * 3 }; },
    build: function (i) { var row = Math.floor(i / 4), k = i % 4; return { x: 632 + k * 40 + row * 20, y: 400 + row * 30 + (k % 2) * 6, h: 32 + row * 3 }; }
  };
  var ACTS = { watch: ["watch"], work: ["dig", "carry", "gather"], build: ["hammer", "saw", "haul"] };

  // agents: [{ id, group, state: work|rest|help|hurt|off, tempo, ignored }]
  function layout(agents) {
    var n = { watch: 0, work: 0, build: 0 };
    return (agents || []).map(function (a) {
      var g = SLOT[a.group] ? a.group : "work", i = n[g]++, s = SLOT[g](i), acts = ACTS[g];
      var act = acts[i % acts.length], seed = hash(a.id);
      return { id: a.id, group: g, state: a.state, ignored: !!a.ignored, tempo: a.tempo || 1, act: act, x: s.x, y: s.y, h: s.h,
        ph: (seed % 1000) / 1000 * 12, tone: .8 + (seed % 7) * .03, flip: g === "watch" ? (i % 2 === 0) : act === "hammer" ? false : (seed % 3 === 0),
        range: act === "carry" || act === "haul" ? 15 : 0 };
    });
  }
  function mode(f) {
    if (f.ignored || f.state === "off") return "sit";
    if (f.state === "hurt") return "fall";
    if (f.state === "help") return "wave";
    if (f.state === "rest") return "sit";
    return f.act;
  }

  function Scene(canvas, opts) {
    opts = opts || {};
    this.canvas = canvas; this.ctx = canvas.getContext("2d"); this.reduce = !!opts.reduce;
    this.figs = []; this.stacks = []; this.raf = 0; this.running = false; this.start0 = 0;
    var r = rng(17), i;
    this.mist = []; for (i = 0; i < 16; i++) this.mist.push({ x: r() * (W + 600) - 300, y: 250 + r() * 330, rx: 170 + r() * 240, ry: 46 + r() * 70, v: 5 + r() * 12, a: .2 + r() * .34, p: r() * 9, front: i % 2 === 0 });
    this.wisps = []; for (i = 0; i < 6; i++) this.wisps.push({ x: r() * W, y: 300 + r() * 250, rx: 150 + r() * 200, ry: 26 + r() * 30, v: 3 + r() * 6, a: .05 + r() * .05, p: r() * 9 });
    this.flecks = []; for (i = 0; i < 26; i++) this.flecks.push({ x: r() * W, y: 120 + r() * 330, v: 26 + r() * 40, l: 3 + r() * 5, p: r() * 20, a: .14 + r() * .2 });
    this.birds = []; for (i = 0; i < 3; i++) this.birds.push({ x: r() * W, y: 60 + r() * 90, v: 7 + r() * 6, p: r() * 9 });
    this.sprite = this.makeSprite(FOG); this.dark = this.makeSprite("96,92,84");
    var self = this; this.tick = function (now) { self.frame(now); if (self.running) self.raf = requestAnimationFrame(self.tick); };
  }
  Scene.prototype.makeSprite = function (rgb) {
    var c = document.createElement("canvas"); c.width = c.height = 128; var g = c.getContext("2d");
    var grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, "rgba(" + rgb + ",1)"); grad.addColorStop(.5, "rgba(" + rgb + ",.55)"); grad.addColorStop(1, "rgba(" + rgb + ",0)");
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128); return c;
  };
  Scene.prototype.setAgents = function (agents) { this.figs = layout(agents); if (!this.running) this.frame(performance.now()); };
  // stacks: [{ count, urgent }] one per section on the table
  Scene.prototype.setStacks = function (stacks) { this.stacks = stacks || []; if (!this.running) this.frame(performance.now()); };
  // Where to put the clickable spot for each figure, as shares of the painting.
  Scene.prototype.spots = function () {
    return this.figs.map(function (f) { var lying = mode(f) === "fall";
      return { id: f.id, x: f.x / W * 100, y: (f.y - f.h * .5) / H * 100, w: (f.h * .75 + f.range * 2 + (lying ? f.h : 0)) / W * 100, h: f.h * 1.25 / H * 100 }; });
  };
  Scene.prototype.resize = function () {
    var c = this.canvas, w = c.clientWidth, dpr = Math.min(2, root.devicePixelRatio || 1);
    if (!w) return; var pw = Math.round(w * dpr), ph = Math.round(w * H / W * dpr);
    if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }
    this.k = pw / W;
  };
  Scene.prototype.start = function () {
    this.resize(); this.start0 = performance.now();
    if (this.reduce) { this.frame(this.start0 + 4000); return; }
    if (!this.running) { this.running = true; this.raf = requestAnimationFrame(this.tick); }
  };
  Scene.prototype.stop = function () { this.running = false; cancelAnimationFrame(this.raf); };

  // ----- drawing -----
  function blob(x, sprite, cx, cy, rx, ry, a) { if (a <= 0) return; x.globalAlpha = a; x.drawImage(sprite, cx - rx, cy - ry, rx * 2, ry * 2); x.globalAlpha = 1; }
  function seg(x, ax, ay, bx, by, w) { x.lineWidth = w; x.beginPath(); x.moveTo(ax, ay); x.lineTo(bx, by); x.stroke(); }

  // The pose of one figure at time t (seconds).
  function pose(f, t) {
    var m = mode(f), tt = t * (m === f.act ? f.tempo : 1) + f.ph;
    var P = { lean: 0, crouch: 0, spread: 2.2, aR: .25, bR: .2, aL: -.15, bL: .2, rot: 0, dx: 0, dy: 0, flip: f.flip, alpha: .92, tool: null, ta: 0, hat: false, sit: false, walk: null, puff: 0 };
    var u, p, k, s;
    if (m === "sit") {
      P.sit = true; P.lean = -.06 + .02 * Math.sin(tt * .9); P.aR = .95; P.bR = -.7; P.aL = .8; P.bL = -.7;
      P.alpha = f.ignored || f.state === "off" ? .34 : .86; P.hat = f.group === "watch";
    } else if (m === "wave") {
      s = Math.sin(tt * 7.2);
      P.crouch = .1; P.lean = -.05; P.aR = 2.75 + .42 * s; P.bR = .3 * Math.sin(tt * 7.2 + 1); P.aL = .5; P.bL = .3;
      P.dy = -Math.max(0, Math.sin(tt * 3.6)) * 1.6; P.hat = f.group === "watch";
    } else if (m === "fall") {
      var R = 1.5; u = tt % 11;
      if (u < 3.2) { P.rot = R; P.aR = 2.5 + .08 * Math.sin(tt * 2); P.aL = .4; }
      else if (u < 5.6) { k = ease((u - 3.2) / 2.4); P.rot = R * Math.pow(1 - k, 1.4); P.crouch = .75 * (1 - k) + .2; P.aR = 2.4 - 1.6 * k; P.aL = .6; }
      else if (u < 7) { P.rot = .06 + .11 * Math.sin(u * 10); P.crouch = .22; P.lean = .12; P.aR = .9; P.bR = -1.2; P.aL = .2; }
      else if (u < 7.7) { k = Math.pow((u - 7) / .7, 2); P.rot = R * k; P.crouch = .2 * (1 - k); P.aR = .9 + 1.6 * k; P.aL = .3 + k; }
      else if (u < 8) { P.rot = R - .11 * Math.sin((u - 7.7) / .3 * Math.PI); P.aR = 2.5; P.aL = .4; }
      else { P.rot = R; P.aR = 2.5; P.aL = .4; }
      if (u >= 7.7 && u < 9) P.puff = (u - 7.7) / 1.3;
      P.flip = false;
    } else if (m === "watch") {
      P.hat = true; P.lean = .03 * Math.sin(tt * .9); P.spread = 1.7; P.aL = .5; P.bL = .45; P.tool = "staff";
      p = (tt * .11) % 1; if (p > .7) { k = ease((p - .7) / .06) * ease((1 - p) / .06); P.aR = .25 + 2.1 * k; P.bR = .2 + 1.3 * k; P.lean += .05 * k; }
      if (Math.floor(tt * .11 / 2) % 2) P.flip = !P.flip;
    } else if (m === "dig") {
      u = Math.sin(tt * 3.1);
      P.lean = .76 + .06 * u; P.crouch = .28; P.spread = 3.6; P.aR = 1.0 + .72 * u; P.bR = -.25; P.aL = P.aR - .28; P.bL = -.2; P.tool = "hoe"; P.ta = .55 + .3 * u;
    } else if (m === "gather") {
      p = (tt * .13) % 1; k = p > .8 ? ease((p - .8) / .05) * ease((1 - p) / .05) : 0;
      P.crouch = .85 - .65 * k; P.lean = .74 - .6 * k; P.spread = 3;
      P.aR = (.9 + .32 * Math.sin(tt * 4.2)) * (1 - k) + 2.3 * k; P.bR = -.2 + 1.5 * k; P.aL = .7 + .3 * Math.sin(tt * 4.2 + 1.5);
    } else if (m === "carry" || m === "haul") {
      P.dx = f.range * Math.sin(tt * .42); P.flip = Math.cos(tt * .42) < 0; P.walk = Math.sin(tt * 6.4); P.lean = .16;
      P.tool = m === "carry" ? "basket" : "beam"; P.aR = m === "carry" ? .3 + .25 * P.walk : 2.2; P.bR = m === "carry" ? .3 : 1.2; P.aL = .2 - .25 * P.walk; P.dy = -Math.abs(P.walk) * .7;
    } else if (m === "hammer") {
      p = (tt * .95) % 1;
      P.aR = p < .68 ? 1.25 + 1.65 * ease(p / .68) : 2.9 - 1.9 * Math.pow((p - .68) / .32, 2); P.bR = -.5;
      P.lean = .2 + (p > .68 ? .14 * (p - .68) / .32 : 0); P.aL = .95; P.bL = -.2; P.tool = "mallet"; P.ta = -.35; P.spread = 3; P.strike = p > .96 || p < .05;
    } else if (m === "saw") {
      P.crouch = .5; P.lean = .6; P.spread = 3.4; P.aR = 1.1 + .36 * Math.sin(tt * 6); P.bR = -.6; P.aL = .8; P.bL = -.3; P.tool = "saw";
    }
    return P;
  }

  function drawFigure(x, f, P, k) {
    var s = f.h / 32, w = Math.max(1, 2.1 * s), al = P.alpha * f.tone, ink = "rgba(" + INK + "," + al + ")";
    x.save(); x.translate(f.x + P.dx, f.y + P.dy); if (P.flip) x.scale(-1, 1); x.rotate(P.rot);
    x.lineCap = "round"; x.lineJoin = "round"; x.strokeStyle = ink; x.fillStyle = ink;
    x.shadowColor = "rgba(" + INK + "," + (.45 * al) + ")"; x.shadowBlur = 1.5 * s * (k || 1);   // wet ink bleeds a little at the edges
    var hipY, hx0 = 0;
    if (P.sit) {
      hipY = -3 * s;
      seg(x, 0, hipY, 6 * s, -5 * s, w); seg(x, 6 * s, -5 * s, 10.5 * s, 0, w);
      seg(x, 0, hipY, 5 * s, -3.2 * s, w); seg(x, 5 * s, -3.2 * s, 9 * s, 0, w);
    } else {
      var leg = 13.5 * s * (1 - .45 * P.crouch), kx = P.crouch * 5 * s; hipY = -leg;
      var fa = P.walk === null ? P.spread * s : 4.2 * s * P.walk, fb = P.walk === null ? -P.spread * s : -4.2 * s * P.walk;
      var la = P.walk !== null && P.walk > 0 ? -1.2 * s * P.walk : 0, lb = P.walk !== null && P.walk < 0 ? 1.2 * s * P.walk : 0;
      seg(x, 0, hipY, kx + fb * .4, hipY * .5, w); seg(x, kx + fb * .4, hipY * .5, fb, lb, w);
      seg(x, 0, hipY, kx + fa * .5, hipY * .5, w); seg(x, kx + fa * .5, hipY * .5, fa, la, w);
    }
    var tl = 11 * s, sx = hx0 + Math.sin(P.lean) * tl, sy = hipY - Math.cos(P.lean) * tl;
    // robe
    var nx = Math.cos(P.lean), ny = Math.sin(P.lean), skirt = P.sit ? 0 : hipY * (P.walk === null ? .2 : .34), hem = P.sit ? 4.6 : 5.4;
    x.beginPath(); x.moveTo(sx - 3 * s * nx, sy - 3 * s * ny); x.lineTo(sx + 3 * s * nx, sy + 3 * s * ny);
    x.quadraticCurveTo(4.6 * s, hipY, hem * s, skirt); x.lineTo(-hem * s, skirt); x.quadraticCurveTo(-4.4 * s, hipY, sx - 3 * s * nx, sy - 3 * s * ny); x.closePath(); x.fill();
    x.strokeStyle = "rgba(" + FOG + "," + (.5 * al) + ")"; seg(x, -3.6 * s, hipY + .5 * s, 3.6 * s, hipY + .5 * s, .8 * s); x.strokeStyle = ink;   // the sash
    if (P.tool === "basket") { x.fillRect(sx - 7.6 * s, sy - 2 * s, 4.6 * s, 8 * s); seg(x, sx - 7.4 * s, sy - 3.4 * s, sx - 3.4 * s, sy - 3.4 * s, 1.1 * s); }
    // head
    var hx = sx + Math.sin(P.lean) * 4.3 * s, hy = sy - Math.cos(P.lean) * 4.3 * s;
    x.beginPath(); x.arc(hx, hy, 2.5 * s, 0, 6.2832); x.fill();
    if (!P.hat) { x.beginPath(); x.arc(hx - Math.sin(P.lean) * .4 * s, hy - 2.9 * s, 1.15 * s, 0, 6.2832); x.fill(); }
    if (P.hat) { x.beginPath(); x.moveTo(hx - 5.8 * s, hy - .6 * s); x.lineTo(hx, hy - 5 * s); x.lineTo(hx + 5.8 * s, hy - .6 * s); x.closePath(); x.fill(); }
    // arms: angle 0 hangs down, growing angles swing forward and up
    function arm(a, b) {
      var ex = sx + Math.sin(a) * 5.4 * s, ey = sy + Math.cos(a) * 5.4 * s, hx2 = ex + Math.sin(a + b) * 5.2 * s, hy2 = ey + Math.cos(a + b) * 5.2 * s;
      seg(x, sx, sy + .6 * s, ex, ey, w * .82); seg(x, ex, ey, hx2, hy2, w * .82); return [hx2, hy2, a + b];
    }
    var L = arm(P.aL, P.bL), Rr = arm(P.aR, P.bR), ta, ex, ey;
    if (P.tool === "staff") { seg(x, L[0], L[1] - 9 * s, L[0] + .6 * s, -hipY * 0 + 0, 1.3 * s); }
    if (P.tool === "hoe") { ta = Rr[2] + P.ta; ex = Rr[0] + Math.sin(ta) * 13 * s; ey = Rr[1] + Math.cos(ta) * 13 * s;
      seg(x, Rr[0] - Math.sin(ta) * 4 * s, Rr[1] - Math.cos(ta) * 4 * s, ex, ey, 1.3 * s); seg(x, ex, ey, ex - Math.cos(ta) * 3.8 * s, ey + Math.sin(ta) * 3.8 * s, 2.3 * s); }
    if (P.tool === "mallet") { ta = Rr[2] + P.ta; ex = Rr[0] + Math.sin(ta) * 8 * s; ey = Rr[1] + Math.cos(ta) * 8 * s;
      seg(x, Rr[0], Rr[1], ex, ey, 1.3 * s); seg(x, ex - Math.cos(ta) * 2.4 * s, ey + Math.sin(ta) * 2.4 * s, ex + Math.cos(ta) * 2.4 * s, ey - Math.sin(ta) * 2.4 * s, 3.4 * s);
      if (P.strike) { x.lineWidth = .9 * s; for (var q = 0; q < 3; q++) { var an = -1 + q * .9; seg(x, ex + 3 * s, ey, ex + (5 + q) * s * Math.cos(an) + 3 * s, ey + (5 + q) * s * Math.sin(an), .9 * s); } } }
    if (P.tool === "saw") { seg(x, Rr[0], Rr[1], Rr[0] + 9 * s, Rr[1] + 2.5 * s, 1.5 * s); }
    if (P.tool === "beam") { seg(x, sx - 13 * s, sy - 1.5 * s, sx + 12 * s, sy - 4 * s, 2.6 * s); }
    x.restore();
  }

  Scene.prototype.props = function (x, t) {
    var has = { work: 0, build: 0 }; this.figs.forEach(function (f) { if (has[f.group] !== undefined) has[f.group]++; });
    x.lineCap = "round"; x.strokeStyle = "rgba(" + INK + ",.62)"; x.fillStyle = "rgba(" + INK + ",.5)";
    if (has.build) { // the frame the builders are raising
      seg(x, 656, 402, 655, 352, 2.4); seg(x, 722, 406, 722, 356, 2.4); seg(x, 650, 354, 728, 357, 2.6);
      seg(x, 656, 372, 678, 355, 1.6); seg(x, 690, 404, 690, 382, 2); seg(x, 652, 388, 692, 390, 1.6);
      x.strokeStyle = "rgba(" + INK + ",.4)"; seg(x, 735, 408, 772, 404, 2.4); seg(x, 738, 404, 770, 400, 2.2);
    }
    if (has.work) { // a heap and two baskets by the diggers
      x.beginPath(); x.moveTo(332, 432); x.quadraticCurveTo(346, 414, 362, 432); x.closePath(); x.fill();
      x.strokeStyle = "rgba(" + INK + ",.55)"; x.lineWidth = 1.3;
      [[438, 434], [512, 438]].forEach(function (b) { x.beginPath(); x.moveTo(b[0] - 5, b[1] - 7); x.lineTo(b[0] - 3.5, b[1]); x.lineTo(b[0] + 3.5, b[1]); x.lineTo(b[0] + 5, b[1] - 7); x.closePath(); x.stroke(); });
    }
  };

  // Card stacks on the bare table. Table space: O is the far-left corner of the top, U runs along the far edge, V toward the viewer.
  var TO = [128, 515], TU = [247, 37], TV = [-113, 46];
  function tp(u, v, lift) { return [TO[0] + TU[0] * u + TV[0] * v, TO[1] + TU[1] * u + TV[1] * v - (lift || 0)]; }
  var STACK_AT = [[.2, .2], [.52, .16], [.8, .3], [.34, .62], [.68, .68], [.08, .62]];
  Scene.prototype.table = function (x) {
    var self = this;
    this.stacks.slice(0, STACK_AT.length).forEach(function (st, i) {
      if (!st.count) return;
      var at = STACK_AT[i], du = .17, dv = .3, n = Math.min(st.count, 9), k, q;
      function quad(lift, inset) { var a = inset || 0;
        return [tp(at[0] + a * du, at[1] + a * dv, lift), tp(at[0] + du - a * du, at[1] + a * dv, lift), tp(at[0] + du - a * du, at[1] + dv - a * dv, lift), tp(at[0] + a * du, at[1] + dv - a * dv, lift)]; }
      function path(pts) { x.beginPath(); x.moveTo(pts[0][0], pts[0][1]); for (var j = 1; j < 4; j++) x.lineTo(pts[j][0], pts[j][1]); x.closePath(); }
      q = quad(-2.5); path(q); x.fillStyle = "rgba(" + INK + ",.22)"; x.fill();
      x.lineJoin = "round"; x.lineWidth = .7;
      for (k = 0; k < n; k++) { q = quad(k * 1.9); path(q); x.fillStyle = "rgb(" + CARD + ")"; x.fill(); x.strokeStyle = "rgba(" + INK + ",.55)"; x.stroke(); }
      q = quad((n - 1) * 1.9, .14); path(q); x.strokeStyle = "rgba(" + INK + ",.45)"; x.lineWidth = .6; x.stroke();
      var c = tp(at[0] + du / 2, at[1] + dv / 2, (n - 1) * 1.9);
      if (st.urgent) { x.fillStyle = "rgb(" + SEAL + ")"; x.fillRect(c[0] - 4.5, c[1] - 3.2, 9, 6.4); }
      else { x.fillStyle = "rgba(" + INK + ",.5)"; x.beginPath(); x.moveTo(c[0], c[1] - 3.2); x.lineTo(c[0] + 5, c[1]); x.lineTo(c[0], c[1] + 3.2); x.lineTo(c[0] - 5, c[1]); x.closePath(); x.fill(); }
    });
    void self;
  };

  Scene.prototype.frame = function (now) {
    var x = this.ctx, t = (now - this.start0) / 1000, self = this, i, b;
    if (!this.k) this.resize(); if (!this.k) return;
    x.setTransform(this.k, 0, 0, this.k, 0, 0); x.clearRect(0, 0, W, H);
    var gust = .65 + .35 * Math.sin(t * .21) + .2 * Math.sin(t * .067 + 2);
    function drift(m) { var span = W + m.rx * 2 + 200; return ((m.x + t * m.v * gust) % span + span) % span - m.rx - 100; }

    // far birds, back mist
    x.strokeStyle = "rgba(" + INK + ",.5)"; x.lineCap = "round";
    for (i = 0; i < this.birds.length; i++) { b = this.birds[i]; var bx = W - ((b.x + t * b.v) % (W + 60)), by = b.y + Math.sin(t * .5 + b.p) * 6, fl = Math.sin(t * 7 + b.p) * 2.2;
      seg(x, bx - 4, by - fl, bx, by, .9); seg(x, bx, by, bx + 4, by - fl, .9); }
    for (i = 0; i < this.wisps.length; i++) { b = this.wisps[i]; blob(x, this.dark, drift(b), b.y + Math.sin(t * .2 + b.p) * 6, b.rx, b.ry, b.a); }
    for (i = 0; i < this.mist.length; i++) { b = this.mist[i]; if (!b.front) blob(x, this.sprite, drift(b), b.y + Math.sin(t * .17 + b.p) * 9, b.rx, b.ry, b.a * (.75 + .25 * Math.sin(t * .3 + b.p))); }

    this.props(x, t);
    this.figs.slice().sort(function (a, c) { return a.y - c.y; }).forEach(function (f) {
      var P = pose(f, t);
      blob(x, self.dark, f.x + P.dx, f.y + 1, f.h * .5, f.h * .12, .16 * P.alpha);
      drawFigure(x, f, P, self.k);
      blob(x, self.sprite, f.x + P.dx, f.y + 3, f.h * .9, f.h * .26, .5);
      if (P.puff) blob(x, self.sprite, f.x + f.h * .7, f.y - 2, f.h * (.5 + P.puff * 1.1), f.h * (.25 + P.puff * .4), .75 * (1 - P.puff));
    });

    // needles on the breeze, then the mist that passes in front of everyone
    x.strokeStyle = "rgba(" + INK + ",1)";
    for (i = 0; i < this.flecks.length; i++) { b = this.flecks[i]; var fx = ((b.x + t * b.v * gust) % (W + 40)) - 20, fy = b.y + Math.sin(t * 1.3 + b.p) * 12 + ((t * 6 + b.p * 30) % 90), an = .35 + .5 * Math.sin(t * 2 + b.p);
      x.globalAlpha = b.a * gust; seg(x, fx, fy, fx + Math.cos(an) * b.l, fy + Math.sin(an) * b.l, .8); }
    x.globalAlpha = 1;
    for (i = 0; i < this.mist.length; i++) { b = this.mist[i]; if (b.front) blob(x, this.sprite, drift(b), b.y + Math.sin(t * .17 + b.p) * 9, b.rx, b.ry, b.a * (.7 + .3 * Math.sin(t * .26 + b.p))); }
    this.table(x);
  };

  var api = { Scene: Scene, layout: layout, mode: mode, pose: pose, W: W, H: H };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.HQScene = api;
})(typeof window !== "undefined" ? window : globalThis);
