(function () {
  'use strict';

  const P = window.OrbitalPhysics;
  const R = window.OrbitalRenderer;
  const UI = window.OrbitalUI;
  const Presets = window.OrbitalPresets;

  const BASE_DT = 0.02 / 365.25;
  // Largest step for the slow bodies. Fast moons have their own step.
  const MAX_STEP = 0.3 / 365.25;
  // Trail points stay about 2 px apart on screen (was 0.4 px, which
  // at high zoom filled every trail with sub-pixel points and made
  // the draw pass cost a full frame; pan, zoom and panel scroll all
  // felt it). The floor keeps very close orbits smooth at extreme
  // zoom without storing more points than the screen can show.

  const state = {
    bodies: [],
    running: false,
    speedDays: 6.3,
    trails: true,
    showBelts: true,
    showRings: true,
    selectedId: null,
    sideHoverId: null,
    simYears: 0,
    merged: false,
    snapshot: []
  };

  function cloneBody(b) {
    return {
      id: b.id,
      name: b.name,
      type: b.type,
      comp: b.comp,
      color: b.color,
      mass: b.mass,
      a: b.a,
      b: b.b,
      c: b.c,
      spinPeriodHours: b.spinPeriodHours || 0,
      quat: b.quat ? b.quat.slice() : [1, 0, 0, 0],
      ring: b.ring ? {
        inner: b.ring.inner, outer: b.ring.outer, tilt: b.ring.tilt,
        color: b.ring.color, alpha: b.ring.alpha
      } : null,
      x: b.x, y: b.y, z: b.z,
      vx: b.vx, vy: b.vy, vz: b.vz,
      internal: b.internal || 0,
      trail: []
    };
  }

  function captureSnapshot() {
    state.snapshot = state.bodies.map(cloneBody);
  }

  function handleEvents(events) {
    if (!events || !events.length) return;
    state.merged = true;
    const stamp = UI.fmtYears(state.simYears);
    events.forEach(function (ev) {
      UI.pushLog(stamp + ' — ' + ev.message);
      if (ev.absorbed === state.selectedId) state.selectedId = null;
    });
    UI.refresh();
  }

  const app = {
    state: state,

    get selected() {
      return state.bodies.find(function (b) { return b.id === state.selectedId; }) || null;
    },

    select: function (id) {
      state.selectedId = id;
      UI.refresh();
    },

    add: function (body) {
      body.id = Presets.newId();
      state.bodies.push(body);
      state.snapshot.push(cloneBody(body));
      state.selectedId = body.id;
      UI.refresh();
    },

    remove: function (id) {
      state.bodies = state.bodies.filter(function (b) { return b.id !== id; });
      state.snapshot = state.snapshot.filter(function (b) { return b.id !== id; });
      if (state.selectedId === id) state.selectedId = null;
      UI.refresh();
    },

    clear: function () {
      state.bodies = [];
      state.snapshot = [];
      state.selectedId = null;
      state.simYears = 0;
      state.merged = false;
      UI.clearLog();
      UI.refresh();
    },

    reset: function () {
      state.bodies = state.snapshot.map(cloneBody);
      state.simYears = 0;
      state.merged = false;
      if (!state.bodies.some(function (b) { return b.id === state.selectedId; })) {
        state.selectedId = null;
      }
      UI.clearLog();
      UI.refresh();
      UI.pushLog('Simulation reset to the initial state');
      app.setRunning(false);
    },

    syncInitial: function (b) {
      if (state.simYears !== 0) return;
      const index = state.snapshot.findIndex(function (s) { return s.id === b.id; });
      if (index >= 0) state.snapshot[index] = cloneBody(b);
    },

    loadPreset: function (key) {
      const preset = Presets.list.find(function (p) { return p.key === key; });
      if (!preset) return;
      state.bodies = preset.build();
      state.selectedId = null;
      state.simYears = 0;
      state.merged = false;
      captureSnapshot();
      UI.clearLog();
      UI.refresh();
      R.fit(state.bodies);
      app.setRunning(false);
    },

    setRunning: function (v) {
      state.running = v;
      UI.setPlaying(v);
    },

    setSpeed: function (days) {
      state.speedDays = days;
    },

    setTrails: function (v) {
      state.trails = v;
    },

    setBelts: function (v) {
      state.showBelts = v;
    },

    setRings: function (v) {
      state.showRings = v;
    },

    focusSelected: function () {
      const b = app.selected;
      if (!b) return;
      R.focusOn(state.bodies, b);
    },

    step: function () {
      const result = P.simulate(state.bodies, 1 / 365.25, BASE_DT, 4000, 0, state.trails ? trailStepNow() : 0);
      state.simYears += result.simulated;
      handleEvents(result.events);
      UI.refreshList();
      app.setRunning(false);
    },

    fitView: function () {
      R.fit(state.bodies);
    },

    centerView: function () {
      R.clearFollow();
      R.offset.x = 0;
      R.offset.y = 0;
    },

    exportJSON: function () {
      const data = {
        app: 'orbitas',
        version: 1,
        units: { mass: 'Msun', distance: 'AU', velocity: 'AU/yr' },
        time: state.simYears,
        bodies: state.bodies.map(function (b) {
          return {
            name: b.name,
            type: b.type,
            comp: b.comp,
            color: b.color,
            mass: b.mass,
            a: b.a,
            b: b.b,
            c: b.c,
            spinPeriodHours: b.spinPeriodHours || 0,
            quat: b.quat || [1, 0, 0, 0],
            ring: b.ring || null,
            internal: b.internal || 0,
            x: b.x, y: b.y, z: b.z,
            vx: b.vx, vy: b.vy, vz: b.vz
          };
        })
      };

      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'orbit-system.json';
      document.body.appendChild(link);
      link.click();

      if (typeof window.gtag === 'function') {
        window.gtag('event', 'export_json');
      }

      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    },

    importJSON: function (file) {
      const reader = new FileReader();

      reader.onload = function () {
        try {
          const data = JSON.parse(reader.result);
          if (!data || !Array.isArray(data.bodies)) {
            throw new Error('File has no body list');
          }

          const bodies = data.bodies.map(function (raw) {
            const type = typeof raw.type === 'string' ? raw.type : 'custom';
            const comp = window.OrbitalCompositions.get(type, raw.comp);
            const color = typeof raw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color)
              ? raw.color
              : comp.color;

            return {
              id: Presets.newId(),
              name: typeof raw.name === 'string' && raw.name ? raw.name : 'Body',
              type: type,
              comp: comp.key,
              color: color,
              mass: Math.max(1e-20, Number(raw.mass) || 1),
              a: Math.max(0.001, Number(raw.a) || Number(raw.radiusKm) || 1),
              b: Math.max(0.001, Number(raw.b) || Number(raw.radiusKm) || 1),
              c: Math.max(0.001, Number(raw.c) || Number(raw.radiusKm) || 1),
              spinPeriodHours: Math.max(0, Number(raw.spinPeriodHours) || 0),
              quat: Array.isArray(raw.quat) && raw.quat.length === 4 && raw.quat.every(function (v) { return isFinite(v); })
                ? raw.quat
                : [1, 0, 0, 0],
              internal: Math.max(0, Number(raw.internal) || 0),
              ring: raw.ring && Number(raw.ring.outer) > 0 && Number(raw.ring.inner) > 0 ? {
                inner: Number(raw.ring.inner),
                outer: Number(raw.ring.outer),
                tilt: Number(raw.ring.tilt) || 0,
                color: typeof raw.ring.color === 'string' ? raw.ring.color : '#d9c9a3',
                alpha: isFinite(Number(raw.ring.alpha)) ? Number(raw.ring.alpha) : 0.35
              } : null,
              x: Number(raw.x) || 0,
              y: Number(raw.y) || 0,
              z: Number(raw.z) || 0,
              vx: Number(raw.vx) || 0,
              vy: Number(raw.vy) || 0,
              vz: Number(raw.vz) || 0,
              trail: []
            };
          });

          state.bodies = bodies;
          state.selectedId = null;
          state.simYears = Number(data.time) || 0;
          state.merged = false;
          captureSnapshot();
          UI.clearLog();
          UI.refresh();
          R.fit(state.bodies);
          UI.pushLog('System imported');
          app.setRunning(false);

          if (typeof window.gtag === 'function') {
            window.gtag('event', 'import_project');
          }
        } catch (err) {
          window.alert('Could not import: ' + err.message);
        }
      };

      reader.readAsText(file);
    }
  };

  function trailStepNow() {
    return Math.max(2 / R.cam.scale, 0.00005);
  }

  window.OrbitalApp = app;

  let last = 0;
  let perfSum = 0;
  let perfN = 0;
  // True while the user drags the canvas. A drag frame only pans and
  // draws: the simulation step waits. At high time speed one step
  // can take most of a frame, and the drag felt it as lag.
  let draggingNow = false;
  // True for a moment after the last wheel step. A zoom changes every
  // pixel on screen, so it gets the same light frame as a drag.
  let zoomingNow = false;
  let zoomTimer = 0;
  function endZoom() {
    zoomingNow = false;
    R.setQuality(1);
  }
  // Real time between screen frames. The old read-out only timed the
  // script of one frame, which hid the cost of painting the canvas.
  let lastFrameAt = 0;
  const frameGaps = [];
  let frameTicks = 0;
  let cachedAnalysis = null;
  let lastAnalysisAt = 0;
  let lastDrawKey = '';

  function frame(now) {
    requestAnimationFrame(frame);

    if (!last) last = now;
    const dtReal = Math.min((now - last) / 1000, 0.05);
    last = now;

    if (lastFrameAt) {
      frameGaps.push(now - lastFrameAt);
      if (frameGaps.length > 48) frameGaps.shift();
    }
    lastFrameAt = now;
    frameTicks++;
    if (frameTicks >= 15) {
      frameTicks = 0;
      const sorted = frameGaps.slice().sort(function (a, b) { return a - b; });
      const med = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
      const readout = 'frame ' + med.toFixed(1) + ' ms';
      const el = document.getElementById('frameTime');
      if (el && el.textContent !== readout) el.textContent = readout;
    }

    const t0 = performance.now();

    if (state.running && !draggingNow && state.bodies.length > 0) {
      const targetYears = (dtReal * state.speedDays) / 365.25;
      const heavy = state.bodies.length > 200;
      // Keep the step count bounded, but never let the step get too long:
      // the inner moons need a short step to stay bound.
      const steps = 150;
      const dt = Math.min(Math.max(BASE_DT, targetYears / steps), MAX_STEP);
      const trailStep = state.trails ? trailStepNow() : 0;
      // The step cap can need more steps than the frame target: allow them,
      // and let the time budget stop the work instead.
      const maxSteps = heavy ? 1200 : 400;
      const result = P.simulate(state.bodies, targetYears, dt, maxSteps, heavy ? 120 : 0, trailStep);
      state.simYears += result.simulated;
      handleEvents(result.events);
    }

    // The status read-out does not need a fresh pass every frame.
    // Reuse the last one for up to 200 ms; edits and merges show up
    // on the next pass. This keeps panel scroll free of a full
    // O(n^2) scan on every frame while the user only moves the view.
    if (!cachedAnalysis || now - lastAnalysisAt >= 200 || state.running) {
      cachedAnalysis = P.analyze(state.bodies);
      if (cachedAnalysis.status === 'single' && state.merged) {
        cachedAnalysis.status = 'collapsed';
        cachedAnalysis.label = 'Collapsed: one body left';
      }
      lastAnalysisAt = now;
    }
    const analysis = cachedAnalysis;

    // Paused and nothing on screen changed: skip the redraw. The
    // key covers the camera, the follow state and the selection,
    // so a pan, a zoom or a click always redraws.
    const drawKey = !state.running
      ? [draggingNow, zoomingNow, R.cam.cx, R.cam.cy, R.cam.scale, R.followId,
         R.followOffset.x, R.followOffset.y, R.offset.x, R.offset.y,
         state.selectedId, state.sideHoverId, state.trails,
         state.showBelts, state.showRings, state.bodies.length].join('|')
      : '';
    if (drawKey && drawKey === lastDrawKey) {
      UI.updateStats(analysis);
      return;
    }
    lastDrawKey = drawKey;

    R.draw(state.bodies, {
      trails: state.trails,
      selectedId: state.selectedId,
      sideHoverId: state.sideHoverId,
      showBelts: state.showBelts,
      showRings: state.showRings,
      fast: draggingNow || zoomingNow
    });
    UI.updateStats(analysis);

    perfSum += performance.now() - t0;
    perfN++;
    if (perfN >= 10) {
      document.getElementById('perf').textContent = (perfSum / perfN).toFixed(1) + ' ms';
      perfSum = 0;
      perfN = 0;
    }
  }

  // ---------- interação no canvas ----------

  const canvas = document.getElementById('view');
  const sideCanvas = document.getElementById('side');
  const tooltip = document.getElementById('tooltip');
  const sideTooltip = document.getElementById('sideTooltip');

  let dragging = false;
  let movedFar = false;
  let lastX = 0;
  let lastY = 0;

  function hideTooltip() {
    tooltip.classList.add('hidden');
  }

  function showTooltip(b, x, y) {
    const comp = window.OrbitalCompositions.get(b.type, b.comp);
    tooltip.textContent = '';

    const name = document.createElement('b');
    name.textContent = b.name;
    const line1 = document.createElement('div');
    line1.textContent = comp.label;
    const line2 = document.createElement('div');
    line2.textContent = UI.fmtMass(b.mass) + ' · z ' + b.z.toFixed(3) + ' AU';
    const line3 = document.createElement('div');
    line3.textContent = Math.round(b.a) + ' × ' + Math.round(b.b) + ' × ' + Math.round(b.c) + ' km';

    tooltip.appendChild(name);
    tooltip.appendChild(line1);
    tooltip.appendChild(line2);
    tooltip.appendChild(line3);
    tooltip.classList.remove('hidden');
    tooltip.style.left = Math.round(x + 14) + 'px';
    tooltip.style.top = Math.round(y + 14) + 'px';
  }

  canvas.addEventListener('pointerdown', function (e) {
    if (e.button !== 0) return;
    dragging = true;
    draggingNow = true;
    // Half density: the drag has four times fewer pixels to paint.
    R.setQuality(0.5);
    movedFar = false;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = 'grabbing';
  });

  canvas.addEventListener('pointermove', function (e) {
    if (dragging) {
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (Math.abs(dx) + Math.abs(dy) > 2) movedFar = true;
      R.pan(dx, dy);
      lastX = e.clientX;
      lastY = e.clientY;
      hideTooltip();
      // Do not draw here. A mouse can report far more moves per
      // second than the screen shows frames. One draw per move
      // queues work faster than the screen drains it, and the
      // view falls seconds behind the pointer. The pan above is
      // cheap; the frame loop draws once per screen frame with
      // every move since the last frame already applied.
      return;
    }

    const rect = canvas.getBoundingClientRect();
    const b = R.hitTest(state.bodies, e.clientX - rect.left, e.clientY - rect.top);
    if (b) showTooltip(b, e.clientX - rect.left, e.clientY - rect.top);
    else hideTooltip();
  });

  canvas.addEventListener('pointerup', function (e) {
    dragging = false;
    draggingNow = false;
    R.setQuality(1);
    canvas.style.cursor = 'grab';
          if (movedFar) return;
      const rect = canvas.getBoundingClientRect();
      const b = R.hitTest(state.bodies, e.clientX - rect.left, e.clientY - rect.top);
      if (b) {
        app.select(b.id);
      } else {
        // Clicking empty space clears the follow, as before.
        R.clearFollow();
        app.select(null);
      }
  });

  canvas.addEventListener('pointerleave', function () {
    hideTooltip();
  });

  canvas.addEventListener('pointercancel', function () {
    dragging = false;
    draggingNow = false;
    R.setQuality(1);
  });

  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    // Half density and a light frame until the wheel stops. A zoom
    // repaints the whole view, and at full density that felt slow.
    if (!zoomingNow) {
      zoomingNow = true;
      R.setQuality(0.5);
    }
    clearTimeout(zoomTimer);
    zoomTimer = setTimeout(endZoom, 180);
    R.zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * 0.0015));
  }, { passive: false });


  // ---------- side view hover ----------

  function hideSideTooltip() {
    sideTooltip.classList.add('hidden');
  }

  function showSideTooltip(b, x, y) {
    sideTooltip.textContent = '';

    const name = document.createElement('b');
    name.textContent = b.name;
    const line = document.createElement('div');
    line.textContent = 'z ' + b.z.toFixed(3) + ' AU';

    sideTooltip.appendChild(name);
    sideTooltip.appendChild(line);
    sideTooltip.classList.remove('hidden');

    const host = sideCanvas.parentElement;
    const hostRect = host.getBoundingClientRect();
    let lx = x + 12;
    let ly = y + 10;
    const bw = 130;
    const bh = 52;
    if (lx + bw > hostRect.width) lx = x - bw - 8;
    if (ly + bh > hostRect.height) ly = y - bh - 8;
    if (lx < 4) lx = 4;
    if (ly < 4) ly = 4;
    sideTooltip.style.left = Math.round(lx) + 'px';
    sideTooltip.style.top = Math.round(ly) + 'px';
  }

  sideCanvas.addEventListener('pointermove', function (e) {
    const rect = sideCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const b = R.sideHitTest(state.bodies, x, y);
    state.sideHoverId = b ? b.id : null;
    sideCanvas.style.cursor = b ? 'pointer' : 'default';
    if (b) showSideTooltip(b, x, y);
    else hideSideTooltip();
  });

  sideCanvas.addEventListener('pointerleave', function () {
    state.sideHoverId = null;
    sideCanvas.style.cursor = 'default';
    hideSideTooltip();
  });

  sideCanvas.addEventListener('click', function (e) {
    const rect = sideCanvas.getBoundingClientRect();
    const b = R.sideHitTest(state.bodies, e.clientX - rect.left, e.clientY - rect.top);
    if (b) app.select(b.id);
  });

  // ---------- canvas image menu ----------

  const canvasMenu = document.getElementById('canvasMenu');
  const ctxSave = document.getElementById('ctxSave');
  const ctxCopy = document.getElementById('ctxCopy');
  let menuCanvas = null;

  function hideCanvasMenu() {
    canvasMenu.classList.add('hidden');
    menuCanvas = null;
  }

  function showCanvasMenu(e, target) {
    e.preventDefault();
    menuCanvas = target;
    canvasMenu.classList.remove('hidden');
    const bw = canvasMenu.offsetWidth;
    const bh = canvasMenu.offsetHeight;
    let x = Math.min(e.clientX, window.innerWidth - bw - 8);
    let y = Math.min(e.clientY, window.innerHeight - bh - 8);
    canvasMenu.style.left = Math.max(8, x) + 'px';
    canvasMenu.style.top = Math.max(8, y) + 'px';
    ctxSave.focus({ preventScroll: true });
  }

  canvas.addEventListener('contextmenu', function (e) { showCanvasMenu(e, canvas); });
  sideCanvas.addEventListener('contextmenu', function (e) { showCanvasMenu(e, sideCanvas); });

  // Outside clicks close the menu. Only the left button counts here:
  // the right button press that opens the menu would otherwise close
  // it again in the same gesture.
  document.addEventListener('pointerdown', function (e) {
    if (e.button === 0 && !canvasMenu.contains(e.target)) hideCanvasMenu();
  }, true);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') hideCanvasMenu();
  });

  window.addEventListener('resize', hideCanvasMenu);

  // Export the canvas as it is on screen, with a credit strip added
  // at the bottom. The strip only grows the image; the saved view is
  // the canvas itself, pixel for pixel.
  function buildExportCanvas(source) {
    R.draw(state.bodies, {
      trails: state.trails,
      selectedId: state.selectedId,
      sideHoverId: state.sideHoverId,
      showBelts: state.showBelts,
      showRings: state.showRings
    });
    const dpr = source.clientWidth ? source.width / source.clientWidth : 1;
    const stripCss = Math.min(40, Math.max(24, (source.height / dpr) * 0.04));
    const strip = Math.round(stripCss * dpr);
    const out = document.createElement('canvas');
    out.width = source.width;
    out.height = source.height + strip;
    const g = out.getContext('2d');
    // The on-screen canvases are transparent over a background
    // layer, so put that background into the export first.
    if (source === sideCanvas) {
      g.fillStyle = '#080d16';
      g.fillRect(0, 0, out.width, source.height);
    } else {
      g.fillStyle = '#05070d';
      g.fillRect(0, 0, out.width, source.height);
      if (R.stars) g.drawImage(R.stars, 0, 0, out.width, source.height);
    }
    g.drawImage(source, 0, 0);
    g.fillStyle = '#05070d';
    g.fillRect(0, source.height, out.width, strip);
    g.fillStyle = '#1e2a3d';
    g.fillRect(0, source.height, out.width, Math.max(1, Math.round(dpr)));
    const credit = 'Orbits \u2014 gravity simulator \u00b7 https://lucasnogm.github.io/Orbits/';
    const pad = Math.round(14 * dpr);
    let fontPx = strip * 0.42;
    g.font = fontPx + 'px "Segoe UI", system-ui, sans-serif';
    const tw = g.measureText(credit).width;
    const maxW = out.width - pad * 2;
    if (tw > maxW) {
      fontPx *= maxW / tw;
      g.font = fontPx + 'px "Segoe UI", system-ui, sans-serif';
    }
    g.fillStyle = '#7d8ba3';
    g.textBaseline = 'middle';
    g.fillText(credit, pad, source.height + strip / 2);
    return out;
  }

  function exportBlob(source) {
    const out = buildExportCanvas(source);
    return new Promise(function (resolve, reject) {
      out.toBlob(function (b) {
        if (b) resolve(b);
        else reject(new Error('Could not create the image'));
      }, 'image/png');
    });
  }

  ctxSave.addEventListener('click', async function () {
    const source = menuCanvas;
    hideCanvasMenu();
    if (!source) return;
    try {
      const blob = await exportBlob(source);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = source === sideCanvas ? 'orbits-side-view.png' : 'orbits.png';
      document.body.appendChild(link);
      link.click();

      if (typeof window.gtag === 'function') {
        window.gtag('event', 'export_image');
      }

      document.body.removeChild(link);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    } catch (err) {
      UI.pushLog('Could not save image: ' + err.message);
    }
  });

  ctxCopy.addEventListener('click', async function () {
    const source = menuCanvas;
    hideCanvasMenu();
    if (!source) return;
    try {
      if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
        throw new Error('Clipboard image is not available in this browser');
      }
      const blob = await exportBlob(source);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);

      if (typeof window.gtag === 'function') {
        window.gtag('event', 'copy_image');
      }

      UI.pushLog('Image copied to clipboard');
    } catch (err) {
      UI.pushLog('Could not copy image: ' + err.message);
    }
  });

  canvasMenu.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') hideCanvasMenu();
  });

  document.getElementById('btnFit').addEventListener('click', function () {
    app.fitView();
  });

  document.getElementById('btnCenter').addEventListener('click', function () {
    app.centerView();
  });

  document.getElementById('btnFocus').addEventListener('click', function () {
    app.focusSelected();
  });

  // ---------- início ----------

  R.init(document.getElementById('view'), document.getElementById('side'));
  UI.init(app);
  app.loadPreset('solar');
  requestAnimationFrame(frame);
})();
