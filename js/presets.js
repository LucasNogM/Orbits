(function (global) {
  'use strict';

  const P = global.OrbitalPhysics;
  const C = global.OrbitalCompositions;

  let nextId = 1;

  function newId() { return nextId++; }

  function makeBody(opts) {
    const type = opts.type || 'custom';
    const comp = C.get(type, opts.comp);
    return {
      id: newId(),
      name: opts.name,
      type: type,
      comp: comp.key,
      mass: opts.mass,
      a: opts.a || opts.radiusKm,
      b: opts.b || opts.radiusKm,
      c: opts.c || opts.radiusKm,
      spinPeriodHours: opts.spinPeriodHours || 0,
      quat: [1, 0, 0, 0],
      ring: opts.ring || null,
      label: opts.label !== false,
      particle: !!opts.particle,
      color: opts.color || comp.color,
      x: opts.x || 0,
      y: opts.y || 0,
      z: opts.z || 0,
      vx: opts.vx || 0,
      vy: opts.vy || 0,
      vz: opts.vz || 0,
      internal: 0,
      trail: []
    };
  }

  // Real ring data: inner/outer radius in km, tilt in degrees (axis from the ecliptic normal).
  const RINGS = {
    Jupiter: { inner: 122500, outer: 129000, tilt: 3.13, color: '#c8b494', alpha: 0.2 },
    Saturn: { inner: 74500, outer: 140220, tilt: 26.73, color: '#e6d5ae', alpha: 0.42 },
    Uranus: { inner: 41800, outer: 51150, tilt: 97.77, color: '#a9cfdf', alpha: 0.26 },
    Neptune: { inner: 41900, outer: 62930, tilt: 28.32, color: '#9fb4d8', alpha: 0.18 }
  };

  function ringFor(name) {
    const r = RINGS[name];
    return r ? { inner: r.inner, outer: r.outer, tilt: r.tilt, color: r.color, alpha: r.alpha } : null;
  }

  // ---------- presets ----------

  function solarSystem() {
    const list = [
      makeBody({ name: 'Sun', type: 'star', comp: 'G', mass: 1, radiusKm: 695700 })
    ];

    // name, mass, radius, semi-major axis, inclination, eccentricity, perihelion angle
    const planets = [
      ['Mercury', 1.6601e-7, 2439.7, 0.38710, 7.00, 0.2056, 30, 'rocky'],
      ['Venus', 2.4478e-6, 6051.8, 0.72333, 3.39, 0.0068, 85, 'desert'],
      ['Earth', 3.0035e-6, 6371.0, 1.00000, 0.00, 0.0167, 150, 'oceanic'],
      ['Mars', 3.2272e-7, 3389.5, 1.52368, 1.85, 0.0934, 210, 'iron'],
      ['Jupiter', 9.5459e-4, 69911, 5.20260, 1.30, 0.0489, 265, 'gas'],
      ['Saturn', 2.8580e-4, 58232, 9.55491, 2.49, 0.0565, 320, 'gas'],
      ['Uranus', 4.3662e-5, 25362, 19.2184, 0.77, 0.0457, 15, 'icegiant'],
      ['Neptune', 5.1514e-5, 24622, 30.1104, 1.77, 0.0113, 70, 'icegiant']
    ];

    planets.forEach(function (p) {
      const a = p[3];
      const inc = (p[4] * Math.PI) / 180;
      const e = p[5];
      const omega = (p[6] * Math.PI) / 180;

      // Start at perihelion, with the speed from the vis-viva equation.
      const rp = a * (1 - e);
      const vp = Math.sqrt((P.G * (1 + e)) / (a * (1 - e)));

      list.push(makeBody({
        name: p[0], type: 'planet', comp: p[7], mass: p[1], radiusKm: p[2],
        ring: ringFor(p[0]),
        x: rp * Math.cos(omega),
        y: rp * Math.sin(omega),
        z: 0,
        vx: -vp * Math.sin(omega),
        vy: vp * Math.cos(omega) * Math.cos(inc),
        vz: vp * Math.cos(omega) * Math.sin(inc)
      }));
    });

    return list;
  }

  function earthMoon() {
    const vEarth = Math.sqrt(P.G * 1 / 1);
    const vMoon = 1.022 * P.KM_S_TO_AU_YR;

    return [
      makeBody({
        name: 'Earth', type: 'planet', comp: 'oceanic',
        mass: 3.0035e-6, radiusKm: 6371,
        x: 1, y: 0, z: 0, vy: vEarth
      }),
      makeBody({
        name: 'Moon', type: 'moon', comp: 'rocky',
        mass: 3.694e-8, radiusKm: 1737,
        x: 1.00257, y: 0, z: 0, vy: vEarth + vMoon
      })
    ];
  }

  function binary() {
    const m = 1.2;
    const v = Math.sqrt((P.G * m) / 2);

    return [
      makeBody({
        name: 'Star A', type: 'star', comp: 'G',
        mass: m, radiusKm: 695700, x: -0.5, y: 0, vy: -v
      }),
      makeBody({
        name: 'Star B', type: 'star', comp: 'K',
        mass: m, radiusKm: 695700, x: 0.5, y: 0, vy: v
      })
    ];
  }

  function chaos() {
    const r = 1.2;
    const mass = 1;
    const vCirc = Math.sqrt((0.577 * P.G * mass) / r);
    const v = vCirc * 0.82;
    const list = [];
    const names = ['Star A', 'Star B', 'Star C'];
    const comps = ['A', 'G', 'M'];

    for (let i = 0; i < 3; i++) {
      const angle = (Math.PI * 2 * i) / 3 + Math.PI / 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      list.push(makeBody({
        name: names[i], type: 'star', comp: comps[i],
        mass: mass, radiusKm: 695700,
        x: r * cos, y: r * sin, z: 0,
        vx: -v * sin, vy: v * cos, vz: 0
      }));
    }
    return list;
  }

  function collapse() {
    const list = [];
    const count = 6;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count;
      const r = i % 2 === 0 ? 1.5 : 2.7;
      list.push(makeBody({
        name: 'Star ' + (i + 1), type: 'star',
        comp: i % 2 === 0 ? 'G' : 'M',
        mass: 0.6 + (i % 3) * 0.3, radiusKm: 600000,
        x: r * Math.cos(angle), y: r * Math.sin(angle), z: 0
      }));
    }
    return list;
  }

  function comet() {
    const a = 17.834;
    const e = 0.96714;
    const perihelion = a * (1 - e);
    const vp = 2 * Math.PI * Math.sqrt((1 + e) / (a * (1 - e)));
    const inc = (20 * Math.PI) / 180;

    const list = [];

    list.push(makeBody({ name: 'Sun', type: 'star', comp: 'G', mass: 1, radiusKm: 695700 }));

    const earth = makeBody({
      name: 'Earth', type: 'planet', comp: 'oceanic',
      mass: 3.0035e-6, radiusKm: 6371,
      x: 1, y: 0, z: 0, vy: Math.sqrt(P.G)
    });
    list.push(earth);

    addMoon(list, earth, {
      name: 'Moon', mass: 3.694e-8, radius: 1737, a: 0.00257, i: 5.1,
      e: 0.055, angle: 0, comp: 'rocky'
    });

    list.push(makeBody({
      name: 'Halley', type: 'comet', comp: 'ice',
      mass: 1.1e-16, radiusKm: 5.5,
      x: perihelion, y: 0, z: 0,
      vx: 0, vy: vp * Math.cos(inc), vz: vp * Math.sin(inc)
    }));

    return list;
  }

  // ---------- full solar system ----------

  function mulberry32(seed) {
    return function () {
      seed |= 0;
      seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function addMoon(list, parent, m) {
    const e = m.e || 0;
    const rp = m.a * (1 - e);
    const vp = Math.sqrt((P.G * (parent.mass + m.mass) * (1 + e)) / (m.a * (1 - e)));
    const angle = ((m.angle || 0) * Math.PI) / 180;
    const inc = ((m.i || 0) * Math.PI) / 180;
    const dir = m.retro ? -1 : 1;

    list.push(makeBody({
      name: m.name, type: 'moon', comp: m.comp, mass: m.mass, radiusKm: m.radius,
      x: parent.x + rp * Math.cos(angle),
      y: parent.y + rp * Math.sin(angle) * Math.cos(inc),
      z: parent.z + rp * Math.sin(angle) * Math.sin(inc),
      vx: parent.vx - dir * vp * Math.sin(angle),
      vy: parent.vy + dir * vp * Math.cos(angle) * Math.cos(inc),
      vz: parent.vz + dir * vp * Math.cos(angle) * Math.sin(inc),
      label: false
    }));
  }

  function addComet(list, c) {
    const rp = c.a * (1 - c.e);
    const vp = Math.sqrt((P.G * (1 + c.e)) / (c.a * (1 - c.e)));
    const angle = ((c.angle || 0) * Math.PI) / 180;
    const inc = ((c.i || 0) * Math.PI) / 180;
    const dir = c.retro ? -1 : 1;

    list.push(makeBody({
      name: c.name, type: 'comet', comp: 'ice', mass: c.mass, radiusKm: c.radius,
      x: rp * Math.cos(angle),
      y: rp * Math.sin(angle) * Math.cos(inc),
      z: rp * Math.sin(angle) * Math.sin(inc),
      vx: -dir * vp * Math.sin(angle),
      vy: dir * vp * Math.cos(angle) * Math.cos(inc),
      vz: dir * vp * Math.cos(angle) * Math.sin(inc)
    }));
  }

  function addBelt(list, count, opts) {
    const rnd = mulberry32(opts.seed);
    for (let i = 0; i < count; i++) {
      const a = opts.aMin + rnd() * (opts.aMax - opts.aMin);
      const e = rnd() * opts.eMax;
      const inc = (rnd() * opts.iMax * Math.PI) / 180;
      const angle = rnd() * Math.PI * 2;
      const rp = a * (1 - e);
      const vp = Math.sqrt((P.G * (1 + e)) / (a * (1 - e)));

      list.push(makeBody({
        name: opts.prefix + ' ' + (i + 1),
        type: 'asteroid', comp: opts.comp, mass: 0, radiusKm: 1,
        color: opts.color,
        x: rp * Math.cos(angle),
        y: rp * Math.sin(angle) * Math.cos(inc),
        z: rp * Math.sin(angle) * Math.sin(inc),
        vx: -vp * Math.sin(angle),
        vy: vp * Math.cos(angle) * Math.cos(inc),
        vz: vp * Math.cos(angle) * Math.sin(inc),
        particle: true, label: false
      }));
    }
  }

  function solarSystemFull() {
    const list = [
      makeBody({ name: 'Sun', type: 'star', comp: 'G', mass: 1, radiusKm: 695700 })
    ];
    const byName = {};

    const planets = [
      ['Mercury', 1.6601e-7, 2439.7, 0.38710, 7.00, 0.2056, 30, 'rocky'],
      ['Venus', 2.4478e-6, 6051.8, 0.72333, 3.39, 0.0068, 85, 'desert'],
      ['Earth', 3.0035e-6, 6371.0, 1.00000, 0.00, 0.0167, 150, 'oceanic'],
      ['Mars', 3.2272e-7, 3389.5, 1.52368, 1.85, 0.0934, 210, 'iron'],
      ['Jupiter', 9.5459e-4, 69911, 5.20260, 1.30, 0.0489, 265, 'gas'],
      ['Saturn', 2.8580e-4, 58232, 9.55491, 2.49, 0.0565, 320, 'gas'],
      ['Uranus', 4.3662e-5, 25362, 19.2184, 0.77, 0.0457, 15, 'icegiant'],
      ['Neptune', 5.1514e-5, 24622, 30.1104, 1.77, 0.0113, 70, 'icegiant']
    ];

    planets.forEach(function (p) {
      const a = p[3];
      const inc = (p[4] * Math.PI) / 180;
      const e = p[5];
      const omega = (p[6] * Math.PI) / 180;
      const rp = a * (1 - e);
      const vp = Math.sqrt((P.G * (1 + e)) / (a * (1 - e)));
      const body = makeBody({
        name: p[0], type: 'planet', comp: p[7], mass: p[1], radiusKm: p[2],
        ring: ringFor(p[0]),
        x: rp * Math.cos(omega),
        y: rp * Math.sin(omega),
        z: 0,
        vx: -vp * Math.sin(omega),
        vy: vp * Math.cos(omega) * Math.cos(inc),
        vz: vp * Math.cos(omega) * Math.sin(inc)
      });
      byName[p[0]] = body;
      list.push(body);
    });

    const dwarfs = [
      ['Ceres', 4.72e-10, 473, 2.77, 10.6, 0.076, 200, 'carbon'],
      ['Pluto', 6.55e-9, 1188, 39.48, 17.16, 0.2488, 250, 'icy'],
      ['Eris', 8.28e-9, 1163, 67.8, 44.0, 0.44, 300, 'icy'],
      ['Haumea', 2.01e-9, 780, 43.1, 28.2, 0.19, 350, 'icy'],
      ['Makemake', 1.56e-9, 715, 45.4, 29.0, 0.16, 40, 'icy'],
      ['Orcus', 3.2e-10, 458, 39.4, 20.6, 0.22, 90, 'icy'],
      ['Quaoar', 7.0e-10, 545, 43.7, 8.0, 0.04, 140, 'icy'],
      ['Gonggong', 8.8e-10, 615, 67.4, 30.7, 0.5, 190, 'icy']
    ];

    dwarfs.forEach(function (d) {
      const a = d[3];
      const inc = (d[4] * Math.PI) / 180;
      const e = d[5];
      const omega = (d[6] * Math.PI) / 180;
      const rp = a * (1 - e);
      const vp = Math.sqrt((P.G * (1 + e)) / (a * (1 - e)));
      const opts = {
        name: d[0], type: 'planet', comp: d[7], mass: d[1], radiusKm: d[2],
        x: rp * Math.cos(omega),
        y: rp * Math.sin(omega),
        z: 0,
        vx: -vp * Math.sin(omega),
        vy: vp * Math.cos(omega) * Math.cos(inc),
        vz: vp * Math.cos(omega) * Math.sin(inc)
      };
      if (d[0] === 'Haumea') { opts.a = 1050; opts.b = 840; opts.c = 537; }
      const body = makeBody(opts);
      byName[d[0]] = body;
      list.push(body);
    });

    const moons = [
      ['Moon', 'Earth', 3.694e-8, 1737, 0.00257, 5.1, 0.055, 0, 'rocky'],
      ['Phobos', 'Mars', 5.3e-15, 11.3, 0.0000627, 1.1, 0, 40, 'rocky'],
      ['Deimos', 'Mars', 7.5e-16, 6.2, 0.0001568, 1.8, 0, 200, 'rocky'],
      ['Io', 'Jupiter', 4.49e-8, 1821, 0.00282, 0.05, 0, 20, 'volcanic'],
      ['Europa', 'Jupiter', 2.41e-8, 1561, 0.00449, 0.47, 0, 110, 'icy'],
      ['Ganymede', 'Jupiter', 7.44e-8, 2634, 0.00716, 0.20, 0, 200, 'rocky'],
      ['Callisto', 'Jupiter', 5.43e-8, 2410, 0.01259, 0.19, 0, 290, 'rocky'],
      ['Titan', 'Saturn', 6.76e-8, 2575, 0.00817, 0.35, 0, 30, 'icy'],
      ['Rhea', 'Saturn', 1.16e-9, 764, 0.00352, 0.35, 0, 120, 'icy'],
      ['Iapetus', 'Saturn', 9.1e-10, 735, 0.0238, 15.5, 0, 210, 'icy'],
      ['Enceladus', 'Saturn', 5.4e-11, 252, 0.00159, 0.02, 0, 300, 'icy'],
      ['Mimas', 'Saturn', 1.9e-11, 198, 0.00124, 1.6, 0, 60, 'icy'],
      ['Titania', 'Uranus', 1.7e-9, 789, 0.00291, 0.34, 0, 15, 'icy'],
      ['Oberon', 'Uranus', 1.55e-9, 761, 0.0039, 0.06, 0, 100, 'icy'],
      ['Ariel', 'Uranus', 6.8e-10, 579, 0.001276, 0.26, 0, 190, 'icy'],
      ['Umbriel', 'Uranus', 5.9e-10, 584, 0.00178, 0.13, 0, 280, 'icy'],
      ['Triton', 'Neptune', 1.08e-8, 1353, 0.00237, 157, 0, 45, 'icy', true],
      ['Nereid', 'Neptune', 1.56e-11, 170, 0.0367, 7.0, 0.75, 160, 'icy'],
      ['Charon', 'Pluto', 7.97e-10, 606, 0.000131, 0.08, 0, 220, 'icy']
    ];

    moons.forEach(function (m) {
      const parent = byName[m[1]];
      if (!parent) return;
      addMoon(list, parent, {
        name: m[0], mass: m[2], radius: m[3], a: m[4], i: m[5],
        e: m[6], angle: m[7], comp: m[8], retro: !!m[9]
      });
    });

    const comets = [
      { name: 'Halley', mass: 1.1e-16, radius: 5.5, a: 17.834, e: 0.967, i: 162.3, angle: 25, retro: true },
      { name: 'Encke', mass: 1e-17, radius: 2.4, a: 2.215, e: 0.848, i: 11.8, angle: 80 },
      { name: 'Hale-Bopp', mass: 1e-15, radius: 30, a: 186, e: 0.995, i: 89.4, angle: 140 },
      { name: '67P', mass: 1e-17, radius: 2.0, a: 3.46, e: 0.641, i: 7.04, angle: 200 },
      { name: 'NEOWISE', mass: 1e-16, radius: 2.5, a: 358, e: 0.999, i: 129, angle: 300, retro: true }
    ];
    comets.forEach(function (c) { addComet(list, c); });

    const asteroids = [
      ['Vesta', 1.3e-10, 262, 2.36, 7.1, 0.089, 20, 'rocky'],
      ['Pallas', 1.03e-10, 256, 2.77, 34.8, 0.231, 110, 'carbon'],
      ['Hygiea', 4.4e-11, 216, 3.14, 3.8, 0.112, 200, 'carbon'],
      ['Interamnia', 1.76e-11, 166, 3.06, 17.3, 0.155, 290, 'carbon']
    ];
    asteroids.forEach(function (d) {
      const a = d[3];
      const inc = (d[4] * Math.PI) / 180;
      const e = d[5];
      const omega = (d[6] * Math.PI) / 180;
      const rp = a * (1 - e);
      const vp = Math.sqrt((P.G * (1 + e)) / (a * (1 - e)));
      list.push(makeBody({
        name: d[0], type: 'asteroid', comp: d[7], mass: d[1], radiusKm: d[2],
        x: rp * Math.cos(omega),
        y: rp * Math.sin(omega),
        z: 0,
        vx: -vp * Math.sin(omega),
        vy: vp * Math.cos(omega) * Math.cos(inc),
        vz: vp * Math.cos(omega) * Math.sin(inc)
      }));
    });

    addBelt(list, 300, {
      seed: 12345, aMin: 2.1, aMax: 3.3, eMax: 0.2, iMax: 15,
      comp: 'carbon', prefix: 'Belt', color: '#8a7f72'
    });
    addBelt(list, 300, {
      seed: 67890, aMin: 30, aMax: 50, eMax: 0.3, iMax: 30,
      comp: 'carbon', prefix: 'Kuiper', color: '#7f8fa6'
    });

    return list;
  }

  // Move the system to its center of mass, with zero total momentum.
  function centerFrame(bodies) {
    let m = 0, x = 0, y = 0, z = 0, vx = 0, vy = 0, vz = 0;
    bodies.forEach(function (b) {
      m += b.mass;
      x += b.mass * b.x;
      y += b.mass * b.y;
      z += b.mass * b.z;
      vx += b.mass * b.vx;
      vy += b.mass * b.vy;
      vz += b.mass * b.vz;
    });
    if (m <= 0) return bodies;
    x /= m; y /= m; z /= m; vx /= m; vy /= m; vz /= m;
    bodies.forEach(function (b) {
      b.x -= x; b.y -= y; b.z -= z;
      b.vx -= vx; b.vy -= vy; b.vz -= vz;
    });
    return bodies;
  }

  const list = [
    { key: 'solar', label: 'Solar System', build: function () { return centerFrame(solarSystem()); } },
    { key: 'solarfull', label: 'Solar System (full)', build: function () { return centerFrame(solarSystemFull()); } },
    { key: 'earthmoon', label: 'Earth and Moon', build: function () { return centerFrame(earthMoon()); } },
    { key: 'binary', label: 'Binary star', build: function () { return centerFrame(binary()); } },
    { key: 'chaos', label: 'Chaos (3 stars)', build: function () { return centerFrame(chaos()); } },
    { key: 'collapse', label: 'Collapse', build: function () { return centerFrame(collapse()); } },
    { key: 'comet', label: "Halley's comet", build: function () { return centerFrame(comet()); } }
  ];

  // ---------- form defaults ----------

  const types = {
    star: { name: 'New star', mass: 1, unit: 'sun', radiusKm: 695700, comp: 'G' },
    planet: { name: 'New planet', mass: 1, unit: 'earth', radiusKm: 6371, comp: 'oceanic' },
    moon: { name: 'New moon', mass: 0.0123, unit: 'earth', radiusKm: 1737, comp: 'rocky' },
    comet: { name: 'New comet', mass: 1.1e-16, unit: 'sun', radiusKm: 5.5, comp: 'ice' },
    asteroid: { name: 'New asteroid', mass: 1e-14, unit: 'sun', radiusKm: 120, comp: 'rocky' },
    blackhole: { name: 'New black hole', mass: 10, unit: 'sun', radiusKm: 29.5, comp: 'singularity' },
    custom: { name: 'New body', mass: 1, unit: 'earth', radiusKm: 1000, comp: 'default' }
  };

  global.OrbitalPresets = {
    list: list,
    types: types,
    newId: newId
  };
})(window);
