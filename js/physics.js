(function (global) {
  'use strict';

  const G = 4 * Math.PI * Math.PI;               // UA³ / (M☉ · ano²)
  const KM_PER_AU = 149597870.7;
  const SECONDS_PER_YEAR = 365.25 * 86400;
  const KM_S_TO_AU_YR = SECONDS_PER_YEAR / KM_PER_AU;
  const AU_YR_TO_KM_S = KM_PER_AU / SECONDS_PER_YEAR;
  const MSUN_TO_MEARTH = 332946.05;
  const MSUN_TO_MJUP = 1047.3486;
  const MSUN_G = 1.989e33;                       // Sun mass in grams
  const MSUN_KG = MSUN_G / 1000;                 // Sun mass in kilograms

  // ---------- shape and rotation ----------

  function meanRadiusKm(b) {
    return Math.cbrt(Math.max(b.a, 1e-6) * Math.max(b.b, 1e-6) * Math.max(b.c, 1e-6));
  }

  function volumeKm3(b) {
    return (4 / 3) * Math.PI * b.a * b.b * b.c;
  }

  function qMul(a, b) {
    return [
      a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
      a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
      a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
      a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]
    ];
  }

  function qNormalize(q) {
    const len = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]) || 1;
    return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
  }

  function qConj(q) {
    return [q[0], -q[1], -q[2], -q[3]];
  }

  function rotateVec(q, v) {
    const w = q[0], x = q[1], y = q[2], z = q[3];
    const tx = 2 * (y * v[2] - z * v[1]);
    const ty = 2 * (z * v[0] - x * v[2]);
    const tz = 2 * (x * v[1] - y * v[0]);
    return [
      v[0] + w * tx + (y * tz - z * ty),
      v[1] + w * ty + (z * tx - x * tz),
      v[2] + w * tz + (x * ty - y * tx)
    ];
  }

  function quatToMatrix(q) {
    const w = q[0], x = q[1], y = q[2], z = q[3];
    return [
      1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
      2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
      2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)
    ];
  }

  // Distance from the center to the surface along a world direction (AU).
  function supportRadiusAU(b, dx, dy, dz) {
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    const v = rotateVec(qConj(b.quat || [1, 0, 0, 0]), [dx / len, dy / len, dz / len]);
    const r = 1 / Math.sqrt(
      Math.pow(v[0] / Math.max(b.a, 1e-6), 2) +
      Math.pow(v[1] / Math.max(b.b, 1e-6), 2) +
      Math.pow(v[2] / Math.max(b.c, 1e-6), 2)
    );
    return r / KM_PER_AU;
  }

  function radiusAU(b) {
    return Math.max(meanRadiusKm(b), 0.001) / KM_PER_AU;
  }

  function distance(a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  function comOf(bodies) {
    let m = 0, x = 0, y = 0, z = 0, vx = 0, vy = 0, vz = 0;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      m += b.mass;
      x += b.mass * b.x;
      y += b.mass * b.y;
      z += b.mass * b.z;
      vx += b.mass * b.vx;
      vy += b.mass * b.vy;
      vz += b.mass * b.vz;
    }
    if (m <= 0) return { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 0 };
    return { x: x / m, y: y / m, z: z / m, vx: vx / m, vy: vy / m, vz: vz / m, mass: m };
  }

  function accelerations(bodies, massiveOnly) {
    const n = bodies.length;
    const ax = new Float64Array(n);
    const ay = new Float64Array(n);
    const az = new Float64Array(n);

    const massive = [];
    const particles = [];
    const soft = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      // Satellites move on their own short step, in the frame of their planet.
      if (b.mass > 0 && !b.satellite) {
        massive.push(i);
        soft[i] = radiusAU(b);
      } else if (b.mass <= 0 && !massiveOnly) {
        particles.push(i);
      }
    }

    // massive bodies pull each other
    for (let p = 0; p < massive.length; p++) {
      const i = massive[p];
      const a = bodies[i];
      for (let q = p + 1; q < massive.length; q++) {
        const j = massive[q];
        const b = bodies[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        let r2 = dx * dx + dy * dy + dz * dz;
        const soft2 = (soft[i] + soft[j]) * 0.5;
        if (r2 < soft2 * soft2) r2 = soft2 * soft2;
        const inv = 1 / (r2 * Math.sqrt(r2));
        const s = G * inv;
        ax[i] += s * b.mass * dx;
        ay[i] += s * b.mass * dy;
        az[i] += s * b.mass * dz;
        ax[j] -= s * a.mass * dx;
        ay[j] -= s * a.mass * dy;
        az[j] -= s * a.mass * dz;
      }
    }

    // massless particles feel the massive bodies only
    if (!massiveOnly && particles.length > 0 && massive.length > 0) {
      const mn = massive.length;
      const mx = new Float64Array(mn), my = new Float64Array(mn), mz = new Float64Array(mn);
      const mm = new Float64Array(mn), ms = new Float64Array(mn);

      for (let q = 0; q < mn; q++) {
        const b = bodies[massive[q]];
        mx[q] = b.x; my[q] = b.y; mz[q] = b.z;
        mm[q] = b.mass; ms[q] = soft[massive[q]];
      }

      for (let p = 0; p < particles.length; p++) {
        const i = particles[p];
        const a = bodies[i];
        for (let q = 0; q < mn; q++) {
          const dx = mx[q] - a.x;
          const dy = my[q] - a.y;
          const dz = mz[q] - a.z;
          let r2 = dx * dx + dy * dy + dz * dz;
          const s2 = ms[q];
          if (r2 < s2 * s2) r2 = s2 * s2;
          const inv = 1 / (r2 * Math.sqrt(r2));
          const s = G * inv * mm[q];
          ax[i] += s * dx;
          ay[i] += s * dy;
          az[i] += s * dz;
        }
      }
    }

    return { ax: ax, ay: ay, az: az };
  }

  function mergeInto(big, small) {
    const d = Math.max(distance(big, small), 1e-12);
    const dvx = big.vx - small.vx;
    const dvy = big.vy - small.vy;
    const dvz = big.vz - small.vz;
    const mu = (big.mass * small.mass) / (big.mass + small.mass);
    const lost = 0.5 * mu * (dvx * dvx + dvy * dvy + dvz * dvz) -
      (G * big.mass * small.mass) / d;

    const m = big.mass + small.mass;
    const x = (big.mass * big.x + small.mass * small.x) / m;
    const y = (big.mass * big.y + small.mass * small.y) / m;
    const z = (big.mass * big.z + small.mass * small.z) / m;
    const vx = (big.mass * big.vx + small.mass * small.vx) / m;
    const vy = (big.mass * big.vy + small.mass * small.vy) / m;
    const vz = (big.mass * big.vz + small.mass * small.vz) / m;

    big.x = x; big.y = y; big.z = z;
    big.vx = vx; big.vy = vy; big.vz = vz;
    big.mass = m;
    big.internal = (big.internal || 0) + lost;

    const scale = Math.cbrt((volumeKm3(big) + volumeKm3(small)) / volumeKm3(big));
    big.a *= scale;
    big.b *= scale;
    big.c *= scale;
    big.trail = [];

    return {
      message: big.name + ' absorveu ' + small.name,
      survivor: big.id,
      absorbed: small.id
    };
  }

  function resolveCollisions(bodies) {
    const events = [];
    let changed = true;

    while (changed && bodies.length > 1) {
      changed = false;
      const massive = [];
      const bound = [];
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        if (b.mass <= 0) continue;
        massive.push(b);
        // A sphere around the ellipsoid: a quick reject before the exact test.
        bound.push(Math.max(b.a, b.b, b.c) / KM_PER_AU);
      }
      for (let i = 0; i < massive.length && !changed; i++) {
        for (let j = i + 1; j < massive.length; j++) {
          const a = massive[i];
          const b = massive[j];
          const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (dist > bound[i] + bound[j]) continue;
          const ra = supportRadiusAU(a, dx, dy, dz);
          const rb = supportRadiusAU(b, -dx, -dy, -dz);
          if (dist <= ra + rb) {
            const big = a.mass >= b.mass ? a : b;
            const small = big === a ? b : a;
            events.push(mergeInto(big, small));
            bodies.splice(bodies.indexOf(small), 1);
            changed = true;
            break;
          }
        }
      }
    }
    return events;
  }

  function step(bodies, dt) {
    const n = bodies.length;
    if (n === 0) return [];

    const a0 = accelerations(bodies);
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      b.x += b.vx * dt + 0.5 * a0.ax[i] * dt * dt;
      b.y += b.vy * dt + 0.5 * a0.ay[i] * dt * dt;
      b.z += b.vz * dt + 0.5 * a0.az[i] * dt * dt;
    }

    const a1 = accelerations(bodies);
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      b.vx += 0.5 * (a0.ax[i] + a1.ax[i]) * dt;
      b.vy += 0.5 * (a0.ay[i] + a1.ay[i]) * dt;
      b.vz += 0.5 * (a0.az[i] + a1.az[i]) * dt;
    }

    // spin around the local c axis
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      if (!b.quat) b.quat = [1, 0, 0, 0];
      if (!(b.spinPeriodHours > 0)) continue;
      const omega = (2 * Math.PI * 8766) / b.spinPeriodHours;
      const wq = qMul(b.quat, [0, 0, 0, omega]);
      b.quat = qNormalize([
        b.quat[0] + 0.5 * wq[0] * dt,
        b.quat[1] + 0.5 * wq[1] * dt,
        b.quat[2] + 0.5 * wq[2] * dt,
        b.quat[3] + 0.5 * wq[3] * dt
      ]);
    }

    return resolveCollisions(bodies);
  }

  // Particles move on their own, larger step: they do not affect the massive bodies.
  function particleAccel(bodies, parts) {
    const n = parts.length;
    const ax = new Float64Array(n), ay = new Float64Array(n), az = new Float64Array(n);
    const massive = [];
    const soft = [];
    for (let i = 0; i < bodies.length; i++) {
      if (bodies[i].mass <= 0) continue;
      massive.push(bodies[i]);
      soft.push(radiusAU(bodies[i]));
    }

    for (let p = 0; p < n; p++) {
      const a = parts[p];
      for (let q = 0; q < massive.length; q++) {
        const b = massive[q];
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        let r2 = dx * dx + dy * dy + dz * dz;
        const s2 = soft[q];
        if (r2 < s2 * s2) r2 = s2 * s2;
        const inv = 1 / (r2 * Math.sqrt(r2));
        const s = G * inv * b.mass;
        ax[p] += s * dx;
        ay[p] += s * dy;
        az[p] += s * dz;
      }
    }
    return { ax: ax, ay: ay, az: az };
  }

  function stepParticles(bodies, dt) {
    const parts = [];
    for (let i = 0; i < bodies.length; i++) {
      if (bodies[i].mass <= 0) parts.push(bodies[i]);
    }
    if (!parts.length) return;

    const a0 = particleAccel(bodies, parts);
    for (let p = 0; p < parts.length; p++) {
      const b = parts[p];
      b.x += b.vx * dt + 0.5 * a0.ax[p] * dt * dt;
      b.y += b.vy * dt + 0.5 * a0.ay[p] * dt * dt;
      b.z += b.vz * dt + 0.5 * a0.az[p] * dt * dt;
    }

    const a1 = particleAccel(bodies, parts);
    for (let p = 0; p < parts.length; p++) {
      const b = parts[p];
      b.vx += 0.5 * (a0.ax[p] + a1.ax[p]) * dt;
      b.vy += 0.5 * (a0.ay[p] + a1.ay[p]) * dt;
      b.vz += 0.5 * (a0.az[p] + a1.az[p]) * dt;
    }
  }

  // Velocity Verlet for the massive bodies only.
  function stepMassive(bodies, dt) {
    const n = bodies.length;
    if (n === 0) return [];

    const a0 = accelerations(bodies, true);
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      if (b.mass <= 0 || b.satellite) continue;
      b.x += b.vx * dt + 0.5 * a0.ax[i] * dt * dt;
      b.y += b.vy * dt + 0.5 * a0.ay[i] * dt * dt;
      b.z += b.vz * dt + 0.5 * a0.az[i] * dt * dt;
    }

    const a1 = accelerations(bodies, true);
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      if (b.mass <= 0 || b.satellite) continue;
      b.vx += 0.5 * (a0.ax[i] + a1.ax[i]) * dt;
      b.vy += 0.5 * (a0.ay[i] + a1.ay[i]) * dt;
      b.vz += 0.5 * (a0.az[i] + a1.az[i]) * dt;
    }

    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      if (b.mass <= 0 || b.satellite) continue;
      spinBody(b, dt);
    }
    return [];
  }

  // ---------- satellites ----------
  // A moon with a short period gets its own small step, measured in the frame
  // of its planet. The frame step then only has to resolve the slower bodies,
  // so a moon is never thrown out by a coarse frame step.

  function assignSatellites(bodies, frameStep) {
    const massive = [];
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      b.satellite = false;
      b.satParent = null;
      b.satPeriod = 0;
      if (b.mass > 0) massive.push(b);
    }
    for (let i = 0; i < massive.length; i++) {
      const b = massive[i];
      let parent = null;
      let best = Infinity;
      for (let j = 0; j < massive.length; j++) {
        const o = massive[j];
        if (o === b || o.mass <= b.mass * 10) continue;
        const d = distance(b, o);
        if (d < best) { best = d; parent = o; }
      }
      if (!parent || !(best > 0)) continue;
      const dvx = b.vx - parent.vx, dvy = b.vy - parent.vy, dvz = b.vz - parent.vz;
      const v2 = dvx * dvx + dvy * dvy + dvz * dvz;
      const mu = G * (parent.mass + b.mass);
      // Osculating semi-major axis: it does not swing with the eccentric orbit,
      // so a moon does not flip between two integrators every orbit.
      const aOrb = 1 / (2 / best - v2 / mu);
      if (!(aOrb > 0) || !isFinite(aOrb)) continue;
      const period = 2 * Math.PI * Math.sqrt((aOrb * aOrb * aOrb) / mu);
      if (period / 48 < frameStep) {
        b.satellite = true;
        b.satParent = parent;
        b.satPeriod = period;
      }
    }
    // One level is enough: a moon of a moon stays in the coarse pass.
    for (let i = 0; i < massive.length; i++) {
      const b = massive[i];
      if (b.satellite && b.satParent.satellite) { b.satellite = false; b.satParent = null; }
    }
  }

  function captureSatellites(bodies) {
    const groups = [];
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (!b.satellite || !b.satParent) continue;
      const p = b.satParent;
      let g = null;
      for (let k = 0; k < groups.length; k++) if (groups[k].parent === p) { g = groups[k]; break; }
      if (!g) {
        g = { parent: p, list: [], r: [], v: [], px0: p.x, py0: p.y, pz0: p.z };
        groups.push(g);
      }
      g.list.push(b);
      g.r.push([b.x - p.x, b.y - p.y, b.z - p.z]);
      g.v.push([b.vx - p.vx, b.vy - p.vy, b.vz - p.vz]);
    }
    return groups;
  }

  // Coarse bodies and their radii, built once per step.
  function coarseSet(bodies) {
    const list = [];
    const soft = [];
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (b.mass <= 0 || b.satellite) continue;
      list.push(b);
      soft.push(radiusAU(b));
    }
    return { list: list, soft: soft };
  }

  function satelliteAccel(coarse, g, softM, t, dt, out) {
    const p = g.parent;
    const f = t / dt;
    const px = g.px0 + (p.x - g.px0) * f;
    const py = g.py0 + (p.y - g.py0) * f;
    const pz = g.pz0 + (p.z - g.pz0) * f;
    const list = g.list;
    const bodies = coarse.list;
    const soft = coarse.soft;

    for (let m = 0; m < list.length; m++) {
      const b = list[m];
      const softB = softM[m];
      const qx = px + g.r[m][0], qy = py + g.r[m][1], qz = pz + g.r[m][2];
      let ax = 0, ay = 0, az = 0;
      for (let i = 0; i < bodies.length; i++) {
        const o = bodies[i];
        const ox = o === p ? px : o.x;
        const oy = o === p ? py : o.y;
        const oz = o === p ? pz : o.z;
        const dx = ox - qx, dy = oy - qy, dz = oz - qz;
        let r2 = dx * dx + dy * dy + dz * dz;
        const s = (soft[i] + softB) * 0.5;
        if (r2 < s * s) r2 = s * s;
        const inv = 1 / (r2 * Math.sqrt(r2));
        ax += G * inv * o.mass * dx;
        ay += G * inv * o.mass * dy;
        az += G * inv * o.mass * dz;
      }
      for (let j = 0; j < list.length; j++) {
        if (j === m) continue;
        const ox = px + g.r[j][0], oy = py + g.r[j][1], oz = pz + g.r[j][2];
        const dx = ox - qx, dy = oy - qy, dz = oz - qz;
        let r2 = dx * dx + dy * dy + dz * dz;
        const s = (softM[j] + softB) * 0.5;
        if (r2 < s * s) r2 = s * s;
        const inv = 1 / (r2 * Math.sqrt(r2));
        ax += G * inv * list[j].mass * dx;
        ay += G * inv * list[j].mass * dy;
        az += G * inv * list[j].mass * dz;
      }
      // The parent frame is not inertial: remove its own acceleration.
      out[m][0] = ax - g.ax;
      out[m][1] = ay - g.ay;
      out[m][2] = az - g.az;
    }
  }

  function integrateSatellites(bodies, groups, dt, trailStep, coarse) {
    if (!groups.length) return;
    const coarseList = coarse.list;
    const coarseSoft = coarse.soft;

    for (let k = 0; k < groups.length; k++) {
      const g = groups[k];
      const p = g.parent;
      if (bodies.indexOf(p) < 0) continue;
      const list = g.list;

      let h = Infinity;
      for (let m = 0; m < list.length; m++) h = Math.min(h, list[m].satPeriod / 32);
      if (!(h > 0) || !isFinite(h)) h = dt;
      let n = Math.max(1, Math.ceil(dt / h));
      // A moon trail is drawn at a widened orbit, so the point spacing
      // must be finer in the world than the plain two pixels. The step
      // alone cannot deliver that: the moon loop takes the smaller
      // substeps it needs, or the drawn loop comes out as a polygon.
      if (trailStep > 0) {
        let need = 0;
        for (let m = 0; m < list.length; m++) {
          const mb = list[m];
          const sp = Math.hypot(p.vx + g.v[m][0], p.vy + g.v[m][1]);
          // The drawn moon loop is a copy of the real orbit at the drawn
          // size, so its spacing must follow the orbit too, not only the
          // pixels. At a wide view the pixel step covers a big slice of
          // the orbit, and the drawn loop comes out as a polygon.
          let st = trailStepFor(mb, trailStep);
          const per = mb.satPeriod;
          if (per > 0 && sp > 0) {
            const orbitStep = (sp * per) / 720;
            if (orbitStep < st) st = orbitStep;
          }
          mb._trailStep = st;
          if (!(st > 0) || sp <= 0) continue;
          need = Math.max(need, (dt * sp) / st);
        }
        if (need > n) n = Math.min(96, Math.ceil(need));
      }
      const hh = dt / n;

      const softM = [];
      for (let m = 0; m < list.length; m++) softM.push(radiusAU(list[m]));

      // Acceleration of the parent itself, taken once per step.
      let ax = 0, ay = 0, az = 0;
      const softP = radiusAU(p);
      for (let i = 0; i < coarseList.length; i++) {
        const o = coarseList[i];
        if (o === p) continue;
        const dx = o.x - p.x, dy = o.y - p.y, dz = o.z - p.z;
        let r2 = dx * dx + dy * dy + dz * dz;
        const s = (coarseSoft[i] + softP) * 0.5;
        if (r2 < s * s) r2 = s * s;
        const inv = 1 / (r2 * Math.sqrt(r2));
        ax += G * inv * o.mass * dx;
        ay += G * inv * o.mass * dy;
        az += G * inv * o.mass * dz;
      }
      g.ax = ax; g.ay = ay; g.az = az;

      const acc = [];
      const nxt = [];
      for (let m = 0; m < list.length; m++) { acc.push([0, 0, 0]); nxt.push([0, 0, 0]); }

      satelliteAccel(coarse, g, softM, 0, dt, acc);
      for (let s = 0; s < n; s++) {
        for (let m = 0; m < list.length; m++) {
          const r = g.r[m], v = g.v[m], a = acc[m];
          r[0] += v[0] * hh + 0.5 * a[0] * hh * hh;
          r[1] += v[1] * hh + 0.5 * a[1] * hh * hh;
          r[2] += v[2] * hh + 0.5 * a[2] * hh * hh;
        }
        satelliteAccel(coarse, g, softM, (s + 1) * hh, dt, nxt);
        freezePosition(g, p, (s + 1) * hh, dt, list);
        for (let m = 0; m < list.length; m++) {
          const v = g.v[m], a0 = acc[m], a1 = nxt[m];
          v[0] += 0.5 * (a0[0] + a1[0]) * hh;
          v[1] += 0.5 * (a0[1] + a1[1]) * hh;
          v[2] += 0.5 * (a0[2] + a1[2]) * hh;
          a0[0] = a1[0]; a0[1] = a1[1]; a0[2] = a1[2];
        }
        if (trailStep > 0) {
          // Trails are world paths, and each moon point also keeps the
          // parent place of that moment. The draw pass needs it: the
          // planet disc pushes the drawn moon dot outward, so the trail
          // must widen the moon's own orbit by the same factor or the
          // line ends at the planet instead of the moon.
          for (let m = 0; m < list.length; m++) {
            const mb = list[m];
            mb.trailRef = p;
            pushTrailAt(mb, mb.x, mb.y, mb._trailStep, mb.x - g.r[m][0], mb.y - g.r[m][1]);
          }
        }
      }

      for (let m = 0; m < list.length; m++) {
        const b = list[m];
        b.x = p.x + g.r[m][0];
        b.y = p.y + g.r[m][1];
        b.z = p.z + g.r[m][2];
        b.vx = p.vx + g.v[m][0];
        b.vy = p.vy + g.v[m][1];
        b.vz = p.vz + g.v[m][2];
        spinBody(b, dt);
      }
    }
  }

  // Place the group at the parent position of the moment, for trail points.
  function freezePosition(g, p, t, dt, list) {
    const f = t / dt;
    const px = g.px0 + (p.x - g.px0) * f;
    const py = g.py0 + (p.y - g.py0) * f;
    const pz = g.pz0 + (p.z - g.pz0) * f;
    for (let m = 0; m < list.length; m++) {
      list[m].x = px + g.r[m][0];
      list[m].y = py + g.r[m][1];
      list[m].z = pz + g.r[m][2];
    }
  }

  function spinBody(b, dt) {
    if (!b.quat) b.quat = [1, 0, 0, 0];
    if (!(b.spinPeriodHours > 0)) return;
    const omega = (2 * Math.PI * 8766) / b.spinPeriodHours;
    const wq = qMul(b.quat, [0, 0, 0, omega]);
    b.quat = qNormalize([
      b.quat[0] + 0.5 * wq[0] * dt,
      b.quat[1] + 0.5 * wq[1] * dt,
      b.quat[2] + 0.5 * wq[2] * dt,
      b.quat[3] + 0.5 * wq[3] * dt
    ]);
  }

  function totalEnergy(bodies) {
    let e = 0;
    const massive = [];
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (b.mass <= 0) continue;
      massive.push(b);
      e += 0.5 * b.mass * (b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
      e += b.internal || 0;
    }
    for (let i = 0; i < massive.length; i++) {
      for (let j = i + 1; j < massive.length; j++) {
        const r = Math.max(distance(massive[i], massive[j]), 1e-12);
        e -= G * massive[i].mass * massive[j].mass / r;
      }
    }
    return e;
  }

  function analyze(bodies) {
    const n = bodies.length;
    const com = comOf(bodies);
    const energy = totalEnergy(bodies);

    if (n === 0) {
      return { status: 'empty', label: 'No bodies', escaped: 0, energy: 0, com: com, count: 0 };
    }

    let escaped = 0;
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      if (b.mass <= 0) continue;

      // A body bound to a heavier neighbor is not escaping.
      let primary = null;
      let bestD = Infinity;
      for (let j = 0; j < n; j++) {
        const o = bodies[j];
        // Only a clearly heavier neighbor counts as the parent body.
        if (o === b || o.mass <= b.mass * 10) continue;
        const d = distance(b, o);
        if (d < bestD) { bestD = d; primary = o; }
      }
      if (primary) {
        const dvx = b.vx - primary.vx, dvy = b.vy - primary.vy, dvz = b.vz - primary.vz;
        const kin2 = 0.5 * (dvx * dvx + dvy * dvy + dvz * dvz);
        const eps2 = kin2 - G * (primary.mass + b.mass) / Math.max(bestD, 1e-9);
        // Bound, or too close to the edge to call it escaping.
        if (eps2 < 0.02 * kin2) continue;
      }

      const restM = com.mass - b.mass;
      if (restM <= 0) continue;

      const dx = b.x - com.x, dy = b.y - com.y, dz = b.z - com.z;
      const r = Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz), 1e-9);
      const dvx = b.vx - com.vx, dvy = b.vy - com.vy, dvz = b.vz - com.vz;
      const kinetic = 0.5 * (dvx * dvx + dvy * dvy + dvz * dvz);
      const eps = kinetic - G * restM / r;

      if (eps > 0.02 * kinetic && r > 0.05) escaped++;
    }

    let status = 'bound';
    let label = 'Bound system (stable)';

    if (n === 1) {
      status = 'single';
      label = 'Single body';
    } else if (escaped > 0) {
      status = 'escape';
      label = escaped + (escaped === 1 ? ' body escaped' : ' bodies escaped');
    } else if (energy >= 0) {
      status = 'unbound';
      label = 'Unbound system';
    }

    return { status: status, label: label, escaped: escaped, energy: energy, com: com, count: n };
  }

  function chooseDt(bodies, baseDt) {
    let dt = baseDt;
    const massive = [];
    const soft = [];
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      // Satellites use their own step; they do not limit the frame step.
      if (b.mass <= 0 || b.satellite) continue;
      massive.push(b);
      soft.push(radiusAU(b));
    }
    for (let i = 0; i < massive.length; i++) {
      const a = massive[i];
      for (let j = i + 1; j < massive.length; j++) {
        const b = massive[j];
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        // Far pairs cannot limit the step: skip them.
        if (Math.abs(dx) > 0.1 || Math.abs(dy) > 0.1 || Math.abs(dz) > 0.1) continue;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const clear = dist - soft[i] - soft[j];
        const dvx = a.vx - b.vx, dvy = a.vy - b.vy, dvz = a.vz - b.vz;
        const speed = Math.sqrt(dvx * dvx + dvy * dvy + dvz * dvz) + 1e-9;
        const t = Math.max(clear, 1e-8) * 0.2 / speed;
        if (t < dt) dt = t;

        // A light body around a heavy one also needs its orbit resolved.
        if (a.mass * 10 <= b.mass || b.mass * 10 <= a.mass) {
          const mu = G * (a.mass + b.mass);
          const rel = (dvx * dvx + dvy * dvy + dvz * dvz) * 0.5 - mu / Math.max(dist, 1e-9);
          if (rel < 0) {
            const aOrb = -mu / (2 * rel);
            const period = 2 * Math.PI * Math.sqrt((aOrb * aOrb * aOrb) / mu);
            const tp = period / 50;
            if (tp < dt) dt = tp;
          }
        }
      }
    }
    // Fixed floor: the step must not follow the frame time, or a slow frame
    // changes the result. Fast moons do not need it: they have their own step.
    return Math.max(dt, MIN_STEP);
  }

  const MIN_STEP = 1e-5;
  const PARTICLE_DT = 0.2 / 365.25;
  let particleAcc = 0;

  // Trail points are spaced by the caller in AU (about 2 px apart on
  // screen). When the trail passes the cap, drop a batch of old
  // points at once instead of shifting the whole array on every push.
  // px and py, when given, are the parent place at that moment. They
  // stay with the point, so the draw pass can rebuild the moon orbit
  // at the drawn size of the pushed-apart layout.
  function pushTrailAt(b, x, y, step, px, py) {
    const t = b.trail;
    if (!t) return;
    const last = t[t.length - 1];
    if (last) {
      const dx = x - last[0], dy = y - last[1];
      if (dx * dx + dy * dy < step * step) return;
    }
    if (px === undefined) t.push([x, y]);
    else t.push([x, y, px, py]);
    if (t.length > 3000) t.splice(0, 512);
    // Bounding box of the trail, for the draw pass: a trail whose box
    // is off screen is skipped whole, without walking its points.
    // The box only grows; dropping old points leaves it a bit wide,
    // which can only lose a skip, never draw a wrong point. It is
    // rebuilt from the first point after the trail is cleared.
    let tb = b._tb;
    if (!last || !tb) {
      b._tb = [x, y, x, y];
    } else {
      if (x < tb[0]) tb[0] = x;
      if (y < tb[1]) tb[1] = y;
      if (x > tb[2]) tb[2] = x;
      if (y > tb[3]) tb[3] = y;
    }
  }

  function pushTrail(b, step) {
    pushTrailAt(b, b.x, b.y, step);
  }

  // Nearest body heavier than this one by ten times or more. A moon
  // gets its planet, a planet gets the Sun, and the heaviest body gets
  // none. The trail uses it to reload the orbit at the drawn size.
  // Nearest body heavier by ten times or more, in one level only. It
  // sizes the Hill sphere of a candidate host.
  function heavierNear(list, b) {
    let host = null;
    let best = Infinity;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (o === b || !(o.mass > b.mass * 10)) continue;
      const d = Math.hypot(o.x - b.x, o.y - b.y, o.z - b.z);
      if (d > 0 && d < best) { best = d; host = o; }
    }
    return { host: host, d: best };
  }

  // The body a smaller one belongs to: the one whose Hill sphere holds
  // it, not simply the nearest heavy body. Near Saturn, Titan is twice
  // closer to Iapetus than Saturn is, but Iapetus sits far outside the
  // tiny Hill sphere of Titan. Picking Titan would tie a moon of Saturn
  // to another moon, and its drawn place would jump as Titan moved.
  //
  // No nearest-body fallback: a far dwarf planet must not become a
  // "moon" of whichever planet passes nearest. Without a real host the
  // answer is null, and the body stays on the plain world layout.
  //
  // Hysteresis: when two hosts compete (a moon between planets, a comet
  // passing Earth and the Moon), the score hovers near 1 and the winner
  // would flip frame to frame, and the drawn place would jump with it.
  // Accept a challenger only when it beats the incumbent host by a wide
  // margin (score at most half) and stays better for several calls.
  // A first assignment needs the same sustained margin unless the
  // winning score is clearly inside (at most half).
  const hostMem = new Map(); // body -> {host, cand, candN}
  function trailHostOf(list, b) {
    let best = null;
    let bestScore = Infinity;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (o === b || !(o.mass > b.mass * 10)) continue;
      const d = Math.hypot(o.x - b.x, o.y - b.y, o.z - b.z);
      if (!(d > 0)) continue;
      const up = heavierNear(list, o);
      // A body with nothing heavier than itself gets no Hill limit.
      if (!up.host) continue;
      const hill = up.d * Math.cbrt(o.mass / (3 * up.host.mass));
      if (!(hill > 0)) continue;
      const score = d / hill;
      if (score < bestScore) { bestScore = score; best = o; }
    }
    const clear = best && bestScore <= 1;
    const mem = hostMem.get(b);
    if (mem && mem.host && list.indexOf(mem.host) < 0) hostMem.delete(b);
    const cur = hostMem.get(b);
    if (!clear) {
      // No host now. Drop a stale incumbent at once only if it is gone
      // or no longer a candidate at all; otherwise forget it, so a
      // later contest starts clean instead of resurrecting an old host.
      if (cur) hostMem.delete(b);
      return null;
    }
    if (!cur || !cur.host) {
      if (bestScore <= 0.5) { hostMem.set(b, { host: best, cand: null, candN: 0 }); return best; }
      // Weak first winner: require it to persist for several calls.
      const cand = cur ? cur.cand : null;
      const n = cand === best ? (cur ? cur.candN + 1 : 1) : 1;
      if (n >= 4) { hostMem.set(b, { host: best, cand: null, candN: 0 }); return best; }
      hostMem.set(b, { host: null, cand: best, candN: n });
      return null;
    }
    if (cur.host === best) {
      cur.cand = null; cur.candN = 0;
      return cur.host;
    }
    // Challenger against the incumbent: needs a wide, sustained win.
    if (bestScore <= 0.5) {
      const n = cur.cand === best ? cur.candN + 1 : 1;
      if (n >= 4) { hostMem.set(b, { host: best, cand: null, candN: 0 }); return best; }
      cur.cand = best; cur.candN = n;
      // Keep the incumbent drawn while the challenger proves itself.
      // But if the incumbent vanished from the list, fall through next call.
      return cur.host;
    }
    cur.cand = null; cur.candN = 0;
    return cur.host;
  }

  // Host of each body, worked out once per step instead of once per
  // trail point: the choice does not change inside one step.
  function trailHosts(bodies) {
    const out = new Map();
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (!(b.mass > 0) || !b.trail) continue;
      out.set(b, trailHostOf(bodies, b));
    }
    return out;
  }

  // Point spacing for a trail, in AU. The moon orbit is drawn wider
  // than real when the planet pushes the dot out, so the step shrinks
  // by the same factor to keep the same gap on screen.
  function trailStepFor(b, step) {
    const kf = b._trailK;
    // No upper limit on kf: a moon drawn far wider than real needs its
    // spacing shrunk by the same factor at every zoom. A cap there made
    // the outer moons record a few points per orbit, and their drawn
    // loop came out as a polygon.
    if (kf > 1 && isFinite(kf)) return step / kf;
    return step;
  }

  function simulate(bodies, targetYears, baseDtYears, maxSteps, maxMs, trailStep) {
    let simulated = 0;
    let stepsDone = 0;
    const events = [];
    const t0 = performance.now();

    const particleDt = Math.min(Math.max(PARTICLE_DT, targetYears), 30 / 365.25);
    let dt = baseDtYears;

    assignSatellites(bodies, baseDtYears);
    let coarse = coarseSet(bodies);
    let hosts = trailHosts(bodies);

    while (simulated < targetYears && stepsDone < maxSteps && bodies.length > 0) {
      if (stepsDone % 4 === 0) dt = chooseDt(bodies, baseDtYears);
      if (simulated + dt > targetYears) dt = targetYears - simulated;
      const moons = captureSatellites(bodies);
      stepMassive(bodies, dt);
      integrateSatellites(bodies, moons, dt, trailStep, coarse);
      // Collisions come after the moons moved: their old places are stale.
      const result = resolveCollisions(bodies);
      for (let i = 0; i < result.length; i++) events.push(result[i]);
      simulated += dt;
      stepsDone++;

      if (result.length) {
        assignSatellites(bodies, baseDtYears);
        coarse = coarseSet(bodies);
        hosts = trailHosts(bodies);
      }

      if (trailStep > 0) {
        for (let i = 0; i < bodies.length; i++) {
          const b = bodies[i];
          if (!(b.mass > 0) || b.satellite) continue;
          const host = hosts.get(b);
          b.trailRef = host || null;
          if (host) pushTrailAt(b, b.x, b.y, trailStepFor(b, trailStep), host.x, host.y);
          else pushTrail(b, trailStep);
        }
      }

      particleAcc += dt;
      if (particleAcc >= particleDt) {
        stepParticles(bodies, particleAcc);
        particleAcc = 0;
      }
      if (maxMs && stepsDone % 8 === 0 && performance.now() - t0 > maxMs) break;
    }

    return { simulated: simulated, steps: stepsDone, events: events };
  }

  // Raio (km) a partir da massa (M☉) e da densidade (g/cm³).
  function radiusFromMass(massSun, density) {
    if (!density || !isFinite(density)) return null;
    const volume = (massSun * MSUN_G) / density;         // cm³
    return Math.cbrt((3 * volume) / (4 * Math.PI)) / 1e5;
  }

  // Massa (M☉) a partir do raio (km) e da densidade (g/cm³).
  function massFromRadius(radiusKm, density) {
    if (!density || !isFinite(density)) return null;
    const volume = (4 / 3) * Math.PI * Math.pow(radiusKm * 1e5, 3);
    return (volume * density) / MSUN_G;
  }

  global.OrbitalPhysics = {
    G: G,
    KM_PER_AU: KM_PER_AU,
    KM_S_TO_AU_YR: KM_S_TO_AU_YR,
    AU_YR_TO_KM_S: AU_YR_TO_KM_S,
    MSUN_TO_MEARTH: MSUN_TO_MEARTH,
    MSUN_TO_MJUP: MSUN_TO_MJUP,
    MSUN_KG: MSUN_KG,
    radiusAU: radiusAU,
    meanRadiusKm: meanRadiusKm,
    volumeKm3: volumeKm3,
    supportRadiusAU: supportRadiusAU,
    qMul: qMul,
    qNormalize: qNormalize,
    qConj: qConj,
    rotateVec: rotateVec,
    quatToMatrix: quatToMatrix,
    distance: distance,
    comOf: comOf,
    step: step,
    totalEnergy: totalEnergy,
    analyze: analyze,
    simulate: simulate,
    trailHostOf: trailHostOf,
    radiusFromMass: radiusFromMass,
    massFromRadius: massFromRadius
  };
})(window);
