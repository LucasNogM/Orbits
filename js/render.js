(function (global) {
  'use strict';

  const P = global.OrbitalPhysics;
  const TAU = Math.PI * 2;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function niceStep(raw) {
    if (!isFinite(raw) || raw <= 0) return 1;
    const exp = Math.floor(Math.log10(raw));
    const base = Math.pow(10, exp);
    const f = raw / base;
    let m = 1;
    if (f >= 5) m = 5;
    else if (f >= 2) m = 2;
    return m * base;
  }

  function hexToRgba(hex, alpha) {
    let h = String(hex || '#9aa7bd').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return 'rgba(' + (r || 0) + ',' + (g || 0) + ',' + (b || 0) + ',' + alpha + ')';
  }

  const Renderer = {
    canvas: null,
    ctx: null,
    side: null,
    sctx: null,
    w: 0,
    h: 0,
    sw: 0,
    sh: 0,
    dpr: 1,
    // 1 draws at full density, 0.5 draws at half density. A drag uses
    // half: four times fewer pixels to paint, and the style scales the
    // canvas up so the view still fills the stage.
    quality: 1,
    stars: null,
    exag: 1,
    userZoomed: false,
    lastBodies: null,
    cam: { cx: 0, cy: 0, scale: 90 },
    offset: { x: 0, y: 0 },
    // Id of the body the camera follows, if any. Kept by id, not by place:
    // bodies are removed and replaced, so the place alone goes stale.
    followId: null,
    followOffset: { x: 0, y: 0 },

    init: function (viewCanvas, sideCanvas) {
      this.canvas = viewCanvas;
      // Low-latency canvas: the browser shows the frame as soon as it is
      // ready instead of holding it for an extra compositor step. This is
      // what keeps the view under the pointer, not seconds behind it.
      this.ctx = viewCanvas.getContext('2d', { desynchronized: true });
      this.side = sideCanvas;
      this.sctx = sideCanvas.getContext('2d');
      this.resize();
      const self = this;
      window.addEventListener('resize', function () { self.resize(); });
    },

    resize: function () {
      if (!this.canvas) return;
      this.dpr = Math.min(2, window.devicePixelRatio || 1);

      this.w = this.canvas.clientWidth;
      this.h = this.canvas.clientHeight;
      this.applyBacking();

      this.sw = this.side.clientWidth;
      this.sh = this.side.clientHeight;
      this.side.width = Math.max(1, Math.round(this.sw * this.dpr));
      this.side.height = Math.max(1, Math.round(this.sh * this.dpr));
      this.sctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      this.makeStars();

      if (!this.userZoomed && this.lastBodies) this.fit(this.lastBodies);
    },

    // Size the backing store of the main canvas for the current quality.
    applyBacking: function () {
      if (!this.canvas) return;
      const s = this.dpr * (this.quality || 1);
      this.canvas.width = Math.max(1, Math.round(this.w * s));
      this.canvas.height = Math.max(1, Math.round(this.h * s));
      this.ctx.setTransform(s, 0, 0, s, 0, 0);
    },

    setQuality: function (q) {
      const next = q > 0 ? q : 1;
      if (next === this.quality) return;
      this.quality = next;
      if (!this.canvas || !this.w) return;
      this.applyBacking();
    },

    makeStars: function () {
      const off = document.createElement('canvas');
      off.width = Math.max(1, this.w);
      off.height = Math.max(1, this.h);
      const g = off.getContext('2d');
      let seed = 987654321;
      const rnd = function () {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      const count = Math.round((this.w * this.h) / 2200);
      for (let i = 0; i < count; i++) {
        const x = rnd() * off.width;
        const y = rnd() * off.height;
        const r = rnd() * 1.1 + 0.2;
        const a = rnd() * 0.5 + 0.08;
        g.fillStyle = 'rgba(200,220,255,' + a.toFixed(3) + ')';
        g.beginPath();
        g.arc(x, y, r, 0, TAU);
        g.fill();
      }
      this.stars = off;
      // The star field is a background layer of the stage, painted
      // once by the browser. The canvas itself stays transparent,
      // so a drag never copies the background image again: clearing
      // the canvas only erases the bodies drawn on it.
      const stage = this.canvas && this.canvas.parentElement;
      // Its own box below the canvas, so painting the canvas never
      // repaints the scaled star image.
      const layer = stage ? stage.querySelector('.stars') : null;
      const target = layer || stage;
      if (target) {
        try {
          target.style.backgroundImage = 'url(' + off.toDataURL('image/png') + ')';
        } catch (err) {
          target.style.backgroundImage = 'none';
        }
        target.style.backgroundColor = '#05070d';
        target.style.backgroundSize = '100% 100%';
        target.style.backgroundRepeat = 'no-repeat';
      }
    },

    toScreen: function (wx, wy) {
      return {
        x: (wx - this.cam.cx) * this.cam.scale + this.w / 2,
        y: (wy - this.cam.cy) * this.cam.scale + this.h / 2
      };
    },

    screenToWorld: function (sx, sy) {
      return {
        x: (sx - this.w / 2) / this.cam.scale + this.cam.cx,
        y: (sy - this.h / 2) / this.cam.scale + this.cam.cy
      };
    },

    // Fit the circle of the orbits (radius maxR around the center of mass)
    // into the main canvas only. The side view is a separate section below
    // the stage, so it never overlaps the canvas and needs no allowance.
    fit: function (bodies) {
      const com = P.comOf(bodies);
      let maxR = 0.3;
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        const r = Math.hypot(b.x - com.x, b.y - com.y);
        if (r > maxR) maxR = r;
      }
      const margin = 28;
      const radiusPx = ((Math.min(this.w, this.h) - margin * 2) / 2) * 0.88;
      this.cam.scale = clamp(radiusPx / maxR, 0.15, 200000);
      this.offset.x = 0;
      this.offset.y = 0;
      this.cam.cx = com.x;
      this.cam.cy = com.y;
      this.followId = null;
      this.followOffset.x = 0;
      this.followOffset.y = 0;
      this.userZoomed = false;
    },

    centerOn:
 function (bodies, snap) {
      // While following, the camera sticks to the body itself, with no lag:
      // a lagging camera would smear the small orbit of a moon.
      if (this.followId !== null) {
        const b = this.bodyById(bodies, this.followId);
        if (b) {
          this.cam.cx = b.x + this.followOffset.x;
          this.cam.cy = b.y + this.followOffset.y;
          return;
        }
        // The followed body is gone (merged or removed): back to the center.
        this.clearFollow();
      }
      const com = P.comOf(bodies);
      const tx = com.x + this.offset.x;
      const ty = com.y + this.offset.y;
      if (snap) {
        this.cam.cx = tx;
        this.cam.cy = ty;
      } else {
        this.cam.cx += (tx - this.cam.cx) * 0.14;
        this.cam.cy += (ty - this.cam.cy) * 0.14;
      }
    },

    focusOn: function (bodies, b) {
      const com = P.comOf(bodies);
      let nearest = Infinity;
      for (let i = 0; i < bodies.length; i++) {
        const o = bodies[i];
        if (o === b || o.mass <= 0) continue;
        const d = Math.hypot(o.x - b.x, o.y - b.y, o.z - b.z);
        if (d > 1e-9 && d < nearest) nearest = d;
      }
      if (!isFinite(nearest)) nearest = 0.01;

      this.followId = b.id;
      this.followOffset.x = 0;
      this.followOffset.y = 0;
      this.offset.x = b.x - com.x;
      this.offset.y = b.y - com.y;
      this.cam.cx = b.x;
      this.cam.cy = b.y;
      this.cam.scale = clamp((Math.min(this.w, this.h) * 0.32) / nearest, 0.05, 300000);
      this.userZoomed = true;
    },

    bodyById: function (bodies, id) {
      for (let i = 0; i < bodies.length; i++) {
        if (bodies[i].id === id) return bodies[i];
      }
      return null;
    },

    // Stop following and return to the center of mass.
    clearFollow: function () {
      this.followId = null;
      this.followOffset.x = 0;
      this.followOffset.y = 0;
      this.offset.x = 0;
      this.offset.y = 0;
    },

    // Dashed guide: the orbit of a satellite, from its orbit right now.
    // It is redrawn each frame around the parent's current place, so it
    // travels with the parent without bending. Its shape only changes
    // when the real orbit changes. Trails stay absolute; this is only a guide.
    // Radius inside which this body holds its own moons. Outside it a
    // small body only looks bound because it travels near the same path
    // as the planet. The Hill radius is the real limit.
    hillRadius: function (bodies, f) {
      let host = null;
      let best = Infinity;
      for (let i = 0; i < bodies.length; i++) {
        const o = bodies[i];
        if (o === f || o.mass <= f.mass * 10) continue;
        const d = Math.hypot(o.x - f.x, o.y - f.y, o.z - f.z);
        if (d > 0 && d < best) { best = d; host = o; }
      }
      if (!host) return Infinity;
      return best * Math.cbrt(f.mass / (3 * host.mass));
    },

    // The guide of a satellite must pass through the drawn dot of that
    // satellite. Satellites are pushed out of large drawn discs on
    // screen, so the real orbit is drawn around the parent's drawn place
    // and scaled by the ratio between the drawn distance and the real
    // one. With no push the ratio is 1 and nothing changes.
    guideFrame: function (bodies, sat, parent) {
      const center = this.screenPos(bodies, parent);
      const real = Math.hypot(sat.x - parent.x, sat.y - parent.y);
      const point = this.screenPos(bodies, sat);
      const drawn = Math.hypot(point.x - center.x, point.y - center.y);
      const realPx = real * this.cam.scale;
      // Follow the drawn dot at every zoom. A moon pushed out of a large
      // drawn ring needs its orbit at the drawn distance, or the orbit
      // hides under the ring and does not touch the moon.
      const k = real > 1e-12 ? drawn / realPx : 1;
      return { center: center, k: isFinite(k) && k > 0 ? k : 1 };
    },

    drawOrbitGuide: function (ctx, sat, parent, center, k) {
      const rx = sat.x - parent.x, ry = sat.y - parent.y, rz = sat.z - parent.z;
      const vx = sat.vx - parent.vx, vy = sat.vy - parent.vy, vz = sat.vz - parent.vz;
      const r = Math.sqrt(rx * rx + ry * ry + rz * rz);
      if (!(r > 1e-12)) return;
      const mu = P.G * (parent.mass + sat.mass);
      const v2 = vx * vx + vy * vy + vz * vz;
      const eps = 0.5 * v2 - mu / r;
      if (!(eps < 0)) return;
      const aOrb = -mu / (2 * eps);
      if (!(aOrb > 0) || !isFinite(aOrb)) return;

      const hx = ry * vz - rz * vy;
      const hy = rz * vx - rx * vz;
      const hz = rx * vy - ry * vx;
      const hLen = Math.sqrt(hx * hx + hy * hy + hz * hz);
      if (!(hLen > 1e-15)) return;
      const ux = hx / hLen, uy = hy / hLen, uz = hz / hLen;

      // Eccentricity vector: (v x h) / mu - r / |r|.
      const cx = vy * hz - vz * hy;
      const cy = vz * hx - vx * hz;
      const cz = vx * hy - vy * hx;
      const ex = cx / mu - rx / r;
      const ey = cy / mu - ry / r;
      const ez = cz / mu - rz / r;
      const e = Math.sqrt(ex * ex + ey * ey + ez * ez);
      // A nearly open orbit only draws a huge wandering arc across the
      // screen. It is not a moon orbit; leave it out.
      if (!(e < 0.98)) return;

      let px, py, pz;
      if (e > 1e-6) {
        px = ex / e; py = ey / e; pz = ez / e;
      } else {
        px = rx / r; py = ry / r; pz = rz / r;
      }
      // Second axis of the orbital plane: h x periapsis direction.
      const qx = uy * pz - uz * py;
      const qy = uz * px - ux * pz;
      const qz = ux * py - uy * px;
      const flat = Math.sqrt(Math.max(0, 1 - e * e));

      // A guide far bigger than the view is only a stray arc across the
      // screen. Leave it out; it says nothing at this zoom.
      if (aOrb * this.cam.scale * k > 3 * Math.max(this.w, this.h)) return;

      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = hexToRgba(sat.color, 0.5);
      ctx.lineWidth = 1;
      ctx.beginPath();
      const steps = 72;
      // The loop counter is not named k: k is the frame scale, and a
      // shared name turned the ellipse into a spiral.
      for (let step = 0; step <= steps; step++) {
        const ang = (TAU * step) / steps;
        const cA = Math.cos(ang), sA = Math.sin(ang);
        const rxr = aOrb * ((cA - e) * px + flat * sA * qx);
        const ryr = aOrb * ((cA - e) * py + flat * sA * qy);
        const p = {
          x: center.x + rxr * this.cam.scale * k,
          y: center.y + ryr * this.cam.scale * k
        };
        if (step === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      ctx.restore();
    },

    drawOrbitGuides: function (ctx, bodies) {
      if (this.followId === null) return;
      const f = this.bodyById(bodies, this.followId);
      if (!f) return;
      // Orbits of the bodies bound to the followed one (its moons).
      const hill = this.hillRadius(bodies, f);
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        if (b === f || b.mass <= 0) continue;
        // Only a body this one clearly holds gets a guide. Without this
        // test the Sun and whole planets counted as "bound" to Saturn,
        // and their relative orbits drew huge arcs across the view.
        if (b.mass * 10 > f.mass) continue;
        // And it must sit inside the sphere where this body's gravity
        // wins. Outside it, a passing comet or asteroid is not a moon,
        // even when its relative orbit is closed.
        if (Math.hypot(b.x - f.x, b.y - f.y, b.z - f.z) >= hill) continue;
        const frame = this.guideFrame(bodies, b, f);
        this.drawOrbitGuide(ctx, b, f, frame.center, frame.k);
      }
      // And the followed body's own orbit around its heavier neighbor.
      let parent = null;
      let best = Infinity;
      for (let i = 0; i < bodies.length; i++) {
        const o = bodies[i];
        if (o === f || o.mass <= f.mass * 10) continue;
        const d = Math.hypot(o.x - f.x, o.y - f.y, o.z - f.z);
        if (d < best) { best = d; parent = o; }
      }
      if (parent) {
        const frame = this.guideFrame(bodies, f, parent);
        this.drawOrbitGuide(ctx, f, parent, frame.center, frame.k);
      }
    },

    pan: function (dxPx, dyPx) {
      if (this.followId !== null) {
        // Dragging while following only shifts the view; it does not
        // stop the follow. Clicking empty space stops it.
        this.followOffset.x -= dxPx / this.cam.scale;
        this.followOffset.y -= dyPx / this.cam.scale;
        return;
      }
      this.offset.x -= dxPx / this.cam.scale;
      this.offset.y -= dyPx / this.cam.scale;
    },

    zoomAt: function (sx, sy, factor) {
      this.userZoomed = true;
      const before = this.screenToWorld(sx, sy);
      this.cam.scale = clamp(this.cam.scale * factor, 0.05, 300000);
      const after = this.screenToWorld(sx, sy);
      const dx = before.x - after.x;
      const dy = before.y - after.y;
      if (this.followId !== null) {
        this.followOffset.x += dx;
        this.followOffset.y += dy;
      } else {
        this.offset.x += dx;
        this.offset.y += dy;
      }
      this.cam.cx += dx;
      this.cam.cy += dy;
    },

    // Drawn size follows the square root of the real radius and
    // grows with the zoom. The square root keeps the real order
    // (Sun largest, then Jupiter and Saturn) while compressing
    // ratios no screen could show at true scale. Still not to
    // scale, as the footer says; collisions use the real shape.
    // screenLayout then keeps discs apart on screen by moving the
    // drawn position of the smaller body, never by shrinking it.
    visualRadius: function (b) {
      const mean = P.meanRadiusKm(b);
      const zoom = Math.pow(Math.max(0.02, this.cam.scale / 90), 0.35);
      const cap = clamp(22 + 14 * zoom, 28, 110);
      return clamp(0.042 * Math.sqrt(Math.max(mean, 0)) * zoom, 1.8, cap);
    },

    // Generic pushed-apart layout for the top view. Drawn sizes stay
    // at visualRadius, so the Sun keeps a large drawn disc and no
    // body ever shrinks to fit a neighbor. A ring also counts as an
    // obstacle: a smaller body stays out to the ring outer edge, not
    // only out of the disc. When two discs (or a disc and a ring) would
    // overlap on screen, the smaller one moves outward along the
    // center line until the discs clear by a small gap. Only the
    // drawn position changes; physics keeps the real position. This
    // is the same rule for every pair, at every zoom. screenPos is
    // the single source for the top view: bodies, rings, glows, hit
    // tests, trails and orbit guides all use it.
    // Semi-major axis (AU) of b around host, from the relative state.
    // The drawn orbit of a moon uses it instead of the current distance:
    // the axis hardly changes, so the drawn moon and its trail do not
    // breathe as the moon runs along an eccentric orbit.
    orbitAxis: function (b, host) {
      const rx = b.x - host.x, ry = b.y - host.y, rz = b.z - host.z;
      const vx = b.vx - host.vx, vy = b.vy - host.vy, vz = b.vz - host.vz;
      const r = Math.sqrt(rx * rx + ry * ry + rz * rz);
      if (!(r > 1e-12)) return 0;
      const mu = P.G * (host.mass + b.mass);
      const eps = 0.5 * (vx * vx + vy * vy + vz * vz) - mu / r;
      if (eps < -1e-12) return -mu / (2 * eps);
      return r;
    },

    screenLayout: function (bodies) {
      const items = [];
      this._layoutKey = bodies;
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        if (b.particle) continue;
        const p = this.toScreen(b.x, b.y);
        items.push({ body: b, x: p.x, y: p.y, r: this.visualRadius(b), ringRx: 0, ringRy: 0, dx: 0, dy: 0 });
      }
      // Outer ring radius on screen, for bodies that draw a ring. The
      // ring ellipse has axes rx by ry; ry flattens with the ring tilt.
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const ring = it.body.ring;
        if (!ring || !(ring.outer > 0)) continue;
        const mean = P.meanRadiusKm(it.body);
        if (!(mean > 0)) continue;
        it.ringRx = (ring.outer / mean) * it.r;
        const flat = Math.abs(Math.cos(((ring.tilt || 0) * Math.PI) / 180));
        it.ringRy = Math.max(it.ringRx * flat, 0.6);
      }
      // A moon system is drawn on its own radial scale. Each moon keeps
      // its real direction and gets a drawn distance from its semi-major
      // axis, compressed by a square root, so the moons stay apart and
      // the innermost one clears the drawn planet and its ring. The pair
      // pass below never moves a moon, so its drawn distance cannot jump
      // from one frame to the next: the moon and its trail stay still.
      let heaviest = null;
      const byBody = new Map();
      for (let i = 0; i < items.length; i++) {
        if (!heaviest || items[i].body.mass > heaviest.body.mass) heaviest = items[i];
        byBody.set(items[i].body, items[i]);
      }
      const heaviestBody = heaviest ? heaviest.body : null;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        // Same host rule as the trail: the body whose Hill sphere holds
        // this one. The heaviest body is the centre of the world, not a
        // host of moons: its planets keep the plain pair layout.
        const hb = P.trailHostOf(bodies, it.body);
        it.host = hb && hb !== heaviestBody ? (byBody.get(hb) || null) : null;
      }
      const groups = new Map();
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (!it.host) continue;
        const list = groups.get(it.host);
        if (list) list.push(it);
        else groups.set(it.host, [it]);
      }
      Renderer._satMem = Renderer._satMem || {};
      groups.forEach(function (list, host) {
        let obs = Math.max(host.r, host.ringRx, host.ringRy) + 3;
        let aMin = Infinity;
        let rMax = 1;
        for (let i = 0; i < list.length; i++) {
          if (list[i].r > rMax) rMax = list[i].r;
          const a = Renderer.orbitAxis(list[i].body, host.body) * Renderer.cam.scale;
          if (a > 0 && a < aMin) aMin = a;
        }
        obs += rMax;
        if (!(aMin > 0) || !isFinite(aMin)) aMin = obs;
        // The drawn size of a moon system is remembered. A small drift of
        // the inner orbit would otherwise rescale every moon of the host
        // on every frame, and the drawn moons and their trails would
        // breathe. Only a real change (a zoom, an edit) updates it.
        const mem = Renderer._satMem[host.body.id];
        if (mem && Math.abs(aMin / mem.aMin - 1) < 0.15 && Math.abs(obs / mem.obs - 1) < 0.1) {
          obs = mem.obs;
          aMin = mem.aMin;
        } else {
          Renderer._satMem[host.body.id] = { obs: obs, aMin: aMin };
        }
        for (let i = 0; i < list.length; i++) {
          const a = Renderer.orbitAxis(list[i].body, host.body) * Renderer.cam.scale;
          const ratio = a > 0 ? a / aMin : 1;
          list[i].satD = obs * Math.sqrt(Math.max(1, ratio));
        }
      });

      items.sort(function (a, c) { return c.r - a.r; });
      const placed = [];
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        // A moon is placed after its host (see below), not pushed here.
        if (it.satD) continue;
        let guard = 0;
        let moved = true;
        while (moved && guard < 64) {
          guard++;
          moved = false;
          for (let j = 0; j < placed.length; j++) {
            const o = placed[j];
            if (o.satD) continue;
            let ux = it.x - o.x;
            let uy = it.y - o.y;
            let d = Math.hypot(ux, uy);
            // Obstacle radius of the placed body in this direction:
            // the ring outer edge when it has a ring, else its disc.
            // Ellipse radius at angle theta: 1 / sqrt((cos/rx)^2 + (sin/ry)^2).
            let obsR = o.r;
            if (o.ringRx > 0 && d > 1e-9) {
              const cth = ux / d;
              const sth = uy / d;
              const denom = Math.sqrt((cth * cth) / (o.ringRx * o.ringRx) + (sth * sth) / (o.ringRy * o.ringRy));
              if (denom > 0) obsR = Math.max(o.r, 1 / denom);
            }
            const need = it.r + obsR + 2;
            if (d >= need) continue;
            if (d < 1e-9) { ux = 1; uy = 0; d = 1; }
            const push = need - d;
            it.x += (ux / d) * push;
            it.y += (uy / d) * push;
            moved = true;
          }
        }
        it.dx = it.x - this.toScreen(it.body.x, it.body.y).x;
        it.dy = it.y - this.toScreen(it.body.x, it.body.y).y;
        placed.push(it);
      }

      // Place every moon around its host's drawn place, in its own real
      // direction, at the drawn distance worked out above.
      const placedByBody = new Map();
      for (let i = 0; i < placed.length; i++) placedByBody.set(placed[i].body, placed[i]);
      groups.forEach(function (list, host) {
        const h = placedByBody.get(host.body) || host;
        for (let i = 0; i < list.length; i++) {
          const it = list[i];
          let ux = it.x - host.x;
          let uy = it.y - host.y;
          const d = Math.hypot(ux, uy);
          if (d < 1e-9) { ux = 1; uy = 0; } else { ux /= d; uy /= d; }
          // The drawn distance keeps the real ratio between the current
          // distance and the axis, so the drawn orbit is a scaled copy of
          // the real one. The scale is then the same at every moment, and
          // the moon trail stays exactly where the moon went.
          const relR = Math.hypot(it.body.x - host.body.x, it.body.y - host.body.y, it.body.z - host.body.z);
          const a = Renderer.orbitAxis(it.body, host.body);
          const scale = a > 0 && relR > 0 ? relR / a : 1;
          const dist = it.satD * scale;
          it.x = h.x + ux * dist;
          it.y = h.y + uy * dist;
          it.dx = it.x - Renderer.toScreen(it.body.x, it.body.y).x;
          it.dy = it.y - Renderer.toScreen(it.body.x, it.body.y).y;
          placed.push(it);
        }
      });
      this._layout = {};
      for (let i = 0; i < placed.length; i++) {
        this._layout[placed[i].body.id] = placed[i];
      }
      return this._layout;
    },

    screenPos: function (bodies, b) {
      if (!bodies || this._layoutKey !== bodies) this.screenLayout(bodies || []);
      const it = this._layout && this._layout[b.id];
      if (it) return { x: it.x, y: it.y };
      return this.toScreen(b.x, b.y);
    },

    // Silhouette of the ellipsoid in the top-down view.
    projectedAxes: function (b) {
      const R = P.quatToMatrix(b.quat || [1, 0, 0, 0]);
      const m00 = R[0] * b.a, m01 = R[1] * b.b, m02 = R[2] * b.c;
      const m10 = R[3] * b.a, m11 = R[4] * b.b, m12 = R[5] * b.c;

      const c11 = m00 * m00 + m01 * m01 + m02 * m02;
      const c22 = m10 * m10 + m11 * m11 + m12 * m12;
      const c12 = m00 * m10 + m01 * m11 + m02 * m12;

      const tr = c11 + c22;
      const det = c11 * c22 - c12 * c12;
      const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));

      return {
        r1: Math.sqrt(tr / 2 + disc),
        r2: Math.sqrt(Math.max(0, tr / 2 - disc)),
        angle: 0.5 * Math.atan2(2 * c12, c11 - c22)
      };
    },

    // Ring drawn in the top-down view: an annulus flattened by the axis tilt.
    drawRing: function (ctx, b, p, bodies) {
      const ring = b.ring;
      const mean = P.meanRadiusKm(b);
      if (!ring || !(ring.outer > 0) || !(ring.inner > 0)) return;

      const vr = this.visualRadius(b);
      const rx = (ring.outer / mean) * vr;
      const ri = (ring.inner / mean) * vr;
      const flat = Math.abs(Math.cos(((ring.tilt || 0) * Math.PI) / 180));
      const ry = Math.max(rx * flat, 0.6);
      const riy = Math.max(ri * flat, 0.25);
      const color = ring.color || '#d9c9a3';
      const alpha = ring.alpha == null ? 0.35 : ring.alpha;

      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rx, ry, 0, 0, TAU);
      ctx.ellipse(p.x, p.y, ri, riy, 0, 0, TAU);
      ctx.fillStyle = hexToRgba(color, alpha);
      ctx.fill('evenodd');

      ctx.strokeStyle = hexToRgba(color, Math.min(0.8, alpha + 0.3));
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rx, ry, 0, 0, TAU);
      ctx.stroke();
    },

    hitTest: function (bodies, sx, sy) {
      let best = null;
      let bestD = Infinity;
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        if (b.particle) continue;
        const p = this.screenPos(bodies, b);
        const ell = this.projectedAxes(b);
        const k = this.visualRadius(b) / P.meanRadiusKm(b);
        const reach = Math.max(11, Math.max(ell.r1, ell.r2) * k + 6);
        const d = Math.hypot(p.x - sx, p.y - sy);
        if (d < reach && d < bestD) {
          best = b;
          bestD = d;
        }
      }
      return best;
    },

    draw: function (bodies, opts) {
      const ctx = this.ctx;
      if (!ctx) return;

      // The star background lives on the stage layer behind this
      // canvas (see makeStars). Clearing here only erases the
      // bodies and trails drawn on the canvas; the background is
      // never copied per frame, dragging included.
      ctx.clearRect(0, 0, this.w, this.h);

      this.lastBodies = bodies;
      // While dragging, snap the camera to the follow target with
      // no easing lag, so the view sticks to the pointer. The
      // eased path elsewhere keeps the smooth center return.
      this.centerOn(bodies, true);
      this.screenLayout(bodies);
      const scale = this.cam.scale;

      // grade
      const step = niceStep(110 / scale);
      const left = this.screenToWorld(0, 0).x;
      const right = this.screenToWorld(this.w, 0).x;
      const top = this.screenToWorld(0, 0).y;
      const bottom = this.screenToWorld(0, this.h).y;

      ctx.strokeStyle = 'rgba(110,150,210,0.09)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const x0 = Math.ceil(left / step) * step;
      for (let x = x0; x <= right; x += step) {
        const sx = (x - this.cam.cx) * scale + this.w / 2;
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, this.h);
      }
      const y0 = Math.ceil(top / step) * step;
      for (let y = y0; y <= bottom; y += step) {
        const sy = (y - this.cam.cy) * scale + this.h / 2;
        ctx.moveTo(0, sy);
        ctx.lineTo(this.w, sy);
      }
      ctx.stroke();

      // rastros (absolute trails). Points are computed inline (no
      // per-point object) and only drawn inside the viewport, at
      // least 2 px from the previous drawn point. At high zoom a
      // trail can hold thousands of points; stroking all of them
      // cost a full frame and made pan, zoom and panel scroll lag.
      // The first and last visible points always draw.
      // A drag shows only what the pointer needs: bodies, rings and
      // the grid. Trails, guides and labels come back on release, and
      // the frame that brings them is a single extra draw.
      if (opts && opts.trails && !(opts && opts.fast)) {
        const cx = this.cam.cx, cy = this.cam.cy, sc = scale;
        const hw = this.w / 2, hh = this.h / 2;
        const vx0 = -60, vx1 = this.w + 60, vy0 = -60, vy1 = this.h + 60;
        const ox = -cx * sc + hw;
        const oy = -cy * sc + hh;
        for (let i = 0; i < bodies.length; i++) {
          const b = bodies[i];
          const t = b.trail;
          if (!t || t.length < 2) continue;
          const endPt = t[t.length - 1];
          // A moon point keeps the parent place of its moment. The
          // drawn moon dot sits further out than the real one when the
          // planet disc pushes it (see guideFrame), so the moon's own
          // orbit in the trail takes the same factor kf. Without it the
          // line stops at the planet, not at the moon. kf is 1 for a
          // body with no push, and the trail is then plain world path.
          const ref = b.trailRef;
          let kf = 1, pdx = 0, pdy = 0;
          const isRef = !!(ref && endPt.length >= 4);
          if (isRef) {
            const pp = this.screenPos(bodies, ref);
            pdx = pp.x - (ref.x * sc + ox);
            pdy = pp.y - (ref.y * sc + oy);
            const real = Math.hypot(b.x - ref.x, b.y - ref.y);
            const realPx = real * sc;
            if (realPx > 1e-9) {
              const point = this.screenPos(bodies, b);
              const drawn = Math.hypot(point.x - pp.x, point.y - pp.y);
              const v = drawn / realPx;
              if (isFinite(v) && v > 0) kf = v;
            }
            b._trailK = kf;
          }
          // Only a widened moon trail needs special care. With no push
          // the mapping is the plain world path, and the usual cull and
          // stride still apply.
          const scaled = isRef && kf > 1.05;
          const tb = b._tb;
          // The box covers the real path, which is smaller than the
          // drawn one for a moon; skip the cull there.
          if (tb && !scaled) {
            if (tb[2] * sc + ox < vx0 || tb[0] * sc + ox > vx1 ||
                tb[3] * sc + oy < vy0 || tb[1] * sc + oy > vy1) continue;
          }
          // Long trails are drawn coarser, but only when they are
          // big on screen. A trail that spans thousands of pixels
          // needs at most about 512 segments; a small moon orbit
          // keeps every point, so it stays round. Size comes from
          // the bounding box maintained on push; without one, fall
          // back to capping the segment count.
          let kStart = 0;
          let kStride = 1;
          let trailPx = 0;
          if (tb) {
            trailPx = Math.max((tb[2] - tb[0]) * sc, (tb[3] - tb[1]) * sc);
          }
          // A moon trail is left whole: its box covers the planet travel,
          // not the small orbit, so the box size says nothing about the
          // drawn loop. A stride there turned each ring into a polygon.
          if (!scaled && t.length > 512 && (trailPx > 600 || !tb)) {
            kStart = 1;
            kStride = Math.max(1, Math.ceil(t.length / 512));
          }
          ctx.beginPath();
          let pen = false;
          let lx = 0, ly = 0;
          for (let k = kStart; k < t.length; k += kStride) {
            const pt = t[k];
            let sx, sy;
            if (isRef && pt.length >= 4) {
              sx = pt[2] * sc + ox + pdx + (pt[0] - pt[2]) * sc * kf;
              sy = pt[3] * sc + oy + pdy + (pt[1] - pt[3]) * sc * kf;
            } else {
              sx = pt[0] * sc + ox;
              sy = pt[1] * sc + oy;
            }
            if (sx < vx0 || sx > vx1 || sy < vy0 || sy > vy1) { pen = false; continue; }
            const lastPt = k === t.length - 1;
            if (pen && !lastPt) {
              const dx = sx - lx, dy = sy - ly;
              if (dx * dx + dy * dy < 4) continue;
            }
            if (!pen) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
            lx = sx; ly = sy; pen = true;
          }
          if (!pen) continue;
          ctx.strokeStyle = hexToRgba(b.color, 0.36);
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      }

      // belt particles
      if ((!opts || opts.showBelts !== false) && !(opts && opts.fast)) {
        for (let i = 0; i < bodies.length; i++) {
          const b = bodies[i];
          if (!b.particle) continue;
          const p = this.toScreen(b.x, b.y);
          if (p.x < 0 || p.x > this.w || p.y < 0 || p.y > this.h) continue;
          ctx.fillStyle = hexToRgba(b.color, 0.55);
          ctx.fillRect(p.x - 0.6, p.y - 0.6, 1.2, 1.2);
        }
      }

      // corpos
      ctx.font = '11px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';

      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        if (b.particle) continue;
        const p = this.screenPos(bodies, b);
        const ell = this.projectedAxes(b);
        const k = this.visualRadius(b) / P.meanRadiusKm(b);
        const rx = clamp(ell.r1 * k, 0.7, 120);
        const ry = clamp(ell.r2 * k, 0.7, 120);
        const reach = Math.max(rx, ry);
        if (p.x < -80 || p.x > this.w + 80 || p.y < -80 || p.y > this.h + 80) continue;


        if (b.ring && (!opts || opts.showRings !== false)) {
          this.drawRing(ctx, b, p, bodies);
        }

        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, rx, ry, ell.angle, 0, TAU);
        ctx.fill();

        ctx.strokeStyle = 'rgba(0,0,0,0.35)';
        ctx.lineWidth = 1;
        ctx.stroke();

        if (opts && opts.selectedId === b.id) {
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = '#5ee1ff';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, rx + 6, ry + 6, ell.angle, 0, TAU);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        const wantLabel = b.label !== false || (opts && opts.selectedId === b.id) || this.cam.scale > 3000;
        if (wantLabel && !(opts && opts.fast)) {
          ctx.fillStyle = 'rgba(230,238,252,0.62)';
          ctx.fillText(b.name, p.x + reach + 6, p.y);
        }
      }

      if (!opts || !opts.fast) {
      // Glows after the bodies: the glow fades over empty space,
      // but bodies and rings draw opaque first, so a planet inside
      // the glow range of another body stays visible.
      for (let i = 0; i < bodies.length; i++) {
        const gb = bodies[i];
        if (gb.particle) continue;
        const gp = this.screenPos(bodies, gb);
        const gell = this.projectedAxes(gb);
        const gk = this.visualRadius(gb) / P.meanRadiusKm(gb);
        const greach = clamp(Math.max(gell.r1, gell.r2) * gk, 1.0, 120);
        if (gp.x < -80 || gp.x > this.w + 80 || gp.y < -80 || gp.y > this.h + 80) continue;
        const glow = ctx.createRadialGradient(gp.x, gp.y, greach * 0.3, gp.x, gp.y, greach * 1.5);
        glow.addColorStop(0, hexToRgba(gb.color, 0.25));
        glow.addColorStop(1, hexToRgba(gb.color, 0));
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(gp.x, gp.y, greach * 1.5, 0, TAU);
        ctx.fill();
      }
      }

      // barra de escala
      const barValue = niceStep(120 / scale);
      const barPx = barValue * scale;
      const bx = this.w / 2 - barPx / 2;
      const by = this.h - 26;
      ctx.strokeStyle = 'rgba(125,139,163,0.7)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + barPx, by);
      ctx.moveTo(bx, by - 4);
      ctx.lineTo(bx, by + 4);
      ctx.moveTo(bx + barPx, by - 4);
      ctx.lineTo(bx + barPx, by + 4);
      ctx.stroke();
      ctx.fillStyle = 'rgba(125,139,163,0.85)';
      ctx.textAlign = 'center';
      ctx.fillText(barValue + ' UA', bx + barPx / 2, by - 10);
      ctx.textAlign = 'left';

      // Orbit guides (dashed) go last, on top of the rings and the
      // planet. Drawn before them, a moon orbit hid under the ring.
      if (!opts || !opts.fast) this.drawOrbitGuides(ctx, bodies);

      if (!opts || !opts.fast) this.drawSide(bodies, opts);
    },

        // Shared mapping for the side view, so drawing and hit-testing agree.
    // The exaggerated height must not follow the current heights. A body
    // crosses the plane at its farthest point with a small z near zero.
    // A live fit then sends the height scale to its cap, and a slow drift
    // in z looks like a jump from above the plane to below it. The scale
    // instead comes from the orbit each body is on now: its semi-major
    // axis around its host, times the sine of its inclination. That
    // estimate changes only when the orbit itself changes. Remember it
    // per body, keep the largest, and let it grow at once but shrink
    // only slowly, so a close plane crossing never pumps the scale.
    sideTransform: function (bodies) {
      const com = P.comOf(bodies);
      this._sideMem = this._sideMem || {};
      let maxZ = 0.02;
      let maxSeen = maxZ;
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        if (b.particle) continue;
        const dz = Math.abs(b.z - com.z);
        if (dz > maxSeen) maxSeen = dz;
        // Orbit height estimate for this body around its host.
        let est = 0;
        const host = P.trailHostOf(bodies, b);
        if (host && host.mass > b.mass * 10) {
          const rx = b.x - host.x, ry = b.y - host.y, rz = b.z - host.z;
          const vx = b.vx - host.vx, vy = b.vy - host.vy, vz = b.vz - host.vz;
          const r = Math.sqrt(rx * rx + ry * ry + rz * rz);
          const mu = P.G * (host.mass + b.mass);
          const v2 = vx * vx + vy * vy + vz * vz;
          const eps = 0.5 * v2 - mu / r;
          if (r > 1e-12 && eps < -1e-12) {
            const aOrb = -mu / (2 * eps);
            const hx = ry * vz - rz * vy;
            const hy = rz * vx - rx * vz;
            const hz = rx * vy - ry * vx;
            const hLen = Math.sqrt(hx * hx + hy * hy + hz * hz);
            if (hLen > 1e-15 && aOrb > 0) {
              const sinI = Math.sqrt(hx * hx + hy * hy) / hLen;
              est = aOrb * sinI;
            }
          }
        }
        if (!(est > 0)) continue;
        const mem = this._sideMem[b.id];
        if (!mem || est > mem.est) {
          this._sideMem[b.id] = { est: est, com: com.z };
        } else {
          // Decay slowly toward the live estimate, never in one frame.
          mem.est += (est - mem.est) * 0.002;
        }
        const use = Math.max(est, this._sideMem[b.id].est);
        if (use > maxZ) maxZ = use;
      }
      // The felt height is the orbit estimate; the live height covers a
      // sudden edit, and the remembered peak stops a jump at crossing.
      if (maxSeen > maxZ) maxZ = maxSeen;
      const scale = this.cam.scale;
      const exag = clamp((this.sh * 0.36) / (maxZ * scale), 1, 40);
      this.exag = exag;
      const dx = {};
      if (this._layout) {
        for (const id in this._layout) dx[id] = this._layout[id].dx || 0;
      }
      return { com: com, scale: scale, exag: exag, zScale: scale * exag, midY: this.sh / 2, dx: dx };
    },

    sidePoint: function (b, tr, bodies) {
      const off = tr.dx && tr.dx[b.id] ? tr.dx[b.id] : 0;
      return {
        x: (b.x - this.cam.cx) * tr.scale + this.w / 2 + off,
        y: tr.midY - (b.z - tr.com.z) * tr.zScale
      };
    },

    sideHitTest: function (bodies, sx, sy) {
      if (!bodies.length) return null;
      const tr = this.sideTransform(bodies);
      let best = null;
      let bestD = Infinity;
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        if (b.particle) continue;
        const p = this.sidePoint(b, tr, bodies);
        const d = Math.hypot(p.x - sx, p.y - sy);
        if (d < 16 && d < bestD) { best = b; bestD = d; }
      }
      return best;
    },

    drawSide: function (bodies, opts) {
      const ctx = this.sctx;
      if (!ctx) return;

      ctx.clearRect(0, 0, this.sw, this.sh);
      if (!bodies.length) return;

      const tr = this.sideTransform(bodies);
      const com = tr.com;
      const midY = tr.midY;

      ctx.strokeStyle = 'rgba(110,150,210,0.2)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(this.sw, midY);
      ctx.stroke();

      const hoverId = (opts && opts.sideHoverId != null) ? opts.sideHoverId : null;
      const labelIds = [];
      if (opts && opts.selectedId != null) labelIds.push(opts.selectedId);
      if (this.followId !== null && labelIds.indexOf(this.followId) === -1) labelIds.push(this.followId);
      if (hoverId !== null && labelIds.indexOf(hoverId) === -1) labelIds.push(hoverId);
      const labels = [];

      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        if (b.particle) continue;
        const p = this.sidePoint(b, tr);
        const sx = p.x;
        const sy = p.y;
        if (sx < -8 || sx > this.sw + 8) continue;
        if (b.ring && (!opts || opts.showRings !== false)) {
          const halfW = 4.5 * (b.ring.outer / P.meanRadiusKm(b));
          ctx.strokeStyle = hexToRgba(b.ring.color || '#d9c9a3', 0.55);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(sx - halfW, sy);
          ctx.lineTo(sx + halfW, sy);
          ctx.stroke();
        }
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.arc(sx, sy, 2.6, 0, TAU);
        ctx.fill();
        if (labelIds.indexOf(b.id) !== -1) {
          ctx.strokeStyle = '#5ee1ff';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(sx, sy, 6, 0, TAU);
          ctx.stroke();
        }
        if (labelIds.indexOf(b.id) !== -1) labels.push({ body: b, point: p });
      }

      // Names of the selected, followed and hovered bodies only. Naming
      // every body would overlap here, where many bodies share almost
      // the same line. Drawn on the canvas, so they cannot be hidden by
      // the small tooltip box.
      ctx.font = '11px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      for (let li = 0; li < labels.length; li++) {
        const item = labels[li];
        const tw = ctx.measureText(item.body.name).width;
        let lx = clamp(item.point.x + 9, 4, Math.max(4, this.sw - tw - 8));
        let ly = item.point.y - 12;
        if (ly < 12) ly = item.point.y + 14;
        ly = clamp(ly, 12, Math.max(12, this.sh - 10));
        ctx.fillStyle = 'rgba(8, 13, 22, 0.88)';
        ctx.fillRect(lx - 4, ly - 9, tw + 8, 18);
        ctx.strokeStyle = 'rgba(94,225,255,0.35)';
        ctx.lineWidth = 1;
        ctx.strokeRect(lx - 4, ly - 9, tw + 8, 18);
        ctx.fillStyle = 'rgba(230,238,252,0.95)';
        ctx.fillText(item.body.name, lx, ly);
      }
    }
  };

  global.OrbitalRenderer = Renderer;
})(window);
