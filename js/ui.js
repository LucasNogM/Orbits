(function (global) {
  'use strict';

  const P = global.OrbitalPhysics;
  const C = global.OrbitalCompositions;
  const T = global.OrbitalPresets;
  const R = global.OrbitalRenderer;

  const UI = {};

  let app = null;
  let lastEditorId = null;
  let densityTimer = 0;

  function $(id) { return document.getElementById(id); }

  function num(id) {
    const v = parseFloat($(id).value);
    return isFinite(v) ? v : 0;
  }

  function roundTo(v, digits) {
    return parseFloat(v.toPrecision(digits || 6));
  }

  function toSun(value, unit) {
    if (unit === 'earth') return value / P.MSUN_TO_MEARTH;
    if (unit === 'jup') return value / P.MSUN_TO_MJUP;
    if (unit === 'kg') return value / P.MSUN_KG;
    return value;
  }

  function fromSun(mSun, unit) {
    if (unit === 'earth') return mSun * P.MSUN_TO_MEARTH;
    if (unit === 'jup') return mSun * P.MSUN_TO_MJUP;
    if (unit === 'kg') return mSun * P.MSUN_KG;
    return mSun;
  }

  function fmtNum(v) {
    if (!isFinite(v)) return '—';
    if (v === 0) return '0';
    const abs = Math.abs(v);
    if (abs >= 1e5 || abs < 1e-3) return v.toExponential(2).replace('e+', 'e');
    return parseFloat(v.toFixed(abs >= 100 ? 1 : 3)).toString();
  }

  function fmtMass(mSun) {
    if (!isFinite(mSun) || mSun <= 0) return '—';
    if (mSun >= 0.05) return fmtNum(mSun) + ' M☉';
    const earth = mSun * P.MSUN_TO_MEARTH;
    if (earth >= 0.01) return fmtNum(earth) + ' M⊕';
    return earth.toExponential(2).replace('e+', 'e') + ' M⊕';
  }

  function fmtYears(y) {
    if (!isFinite(y)) return '—';
    if (y < 1 / 365.25) return (y * 365.25 * 24).toFixed(1) + ' h';
    if (y < 1) return (y * 365.25).toFixed(1) + ' days';
    if (y < 10000) return y.toFixed(2) + ' years';
    return y.toExponential(2) + ' years';
  }

  function densityText(comp) {
    if (!comp) return 'Density: —';
    if (comp.density == null) return 'Density: not applicable (manual radius)';
    return 'Mean density: ' +
      comp.density.toLocaleString('en-US', { maximumFractionDigits: 6 }) + ' g/cm³';
  }

  function flashDensity(el, message) {
    clearTimeout(densityTimer);
    const original = el.textContent;
    el.textContent = message;
    densityTimer = setTimeout(function () { el.textContent = original; }, 2800);
  }

  function fillCompositions(select, type, key) {
    const list = C.forType(type);
    select.innerHTML = '';
    list.forEach(function (item) {
      const opt = document.createElement('option');
      opt.value = item.key;
      opt.textContent = item.label;
      select.appendChild(opt);
    });
    let chosen = key;
    if (!list.some(function (i) { return i.key === key; })) chosen = list[0].key;
    select.value = chosen;
    return C.get(type, chosen);
  }

  function sliderToDays(v) {
    return 0.1 * Math.pow(10, v / 25);
  }

  function speedLabel(days) {
    if (days < 1) return (days * 24).toFixed(1) + ' h/s';
    if (days < 100) return days.toFixed(1) + ' days/s';
    return Math.round(days) + ' days/s';
  }

  // ---------- formulário ----------

  function setMass(unit, massSun) {
    $('massUnit').value = unit;
    $('massUnit').dataset.prev = unit;
    $('mass').value = roundTo(fromSun(massSun, unit));
  }

  function applyTypeDefaults() {
    const type = $('type').value;
    const def = T.types[type];
    $('name').value = def.name;
    $('massUnit').value = def.unit;
    $('massUnit').dataset.prev = def.unit;
    $('mass').value = def.mass;
    $('ax').value = def.radiusKm;
    $('bx').value = def.radiusKm;
    $('cx').value = def.radiusKm;
    $('spin').value = 0;
    const comp = fillCompositions($('composicao'), type, def.comp);
    $('color').value = comp.color;
    $('densityNote').textContent = densityText(comp);
  }

  function addFromForm(e) {
    e.preventDefault();
    const type = $('type').value;
    const comp = C.get(type, $('composicao').value);
    const nameValue = $('name').value.trim();

    app.add({
      name: nameValue || comp.label,
      type: type,
      comp: comp.key,
      mass: Math.max(1e-20, toSun(num('mass'), $('massUnit').value)),
      a: Math.max(0.001, num('ax')),
      b: Math.max(0.001, num('bx')),
      c: Math.max(0.001, num('cx')),
      spinPeriodHours: Math.max(0, num('spin')),
      quat: [1, 0, 0, 0],
      color: $('color').value,
      x: num('px'),
      y: num('py'),
      z: num('pz'),
      vx: num('vx') * P.KM_S_TO_AU_YR,
      vy: num('vy') * P.KM_S_TO_AU_YR,
      vz: num('vz') * P.KM_S_TO_AU_YR,
      trail: []
    });

    if (typeof window.gtag === 'function') {
      window.gtag('event', 'add_body', {
        body_type: type
      });
    }
  }

  function circularVelocity() {
    const central = app.state.bodies.find(function (b) {
      return String(b.id) === $('centerBody').value;
    });
    if (!central) {
      flashDensity($('densityNote'), 'No central body');
      return;
    }

    const px = num('px'), py = num('py'), pz = num('pz');
    const dx = px - central.x;
    const dy = py - central.y;
    const dz = pz - central.z;
    const r = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (r < 1e-9) {
      flashDensity($('densityNote'), 'Position matches the central body');
      return;
    }

    const mBody = Math.max(0, toSun(num('mass'), $('massUnit').value));
    const v = Math.sqrt((P.G * (central.mass + mBody)) / r);

    let tx = -dy, ty = dx, tz = 0;
    let len = Math.sqrt(tx * tx + ty * ty + tz * tz);
    if (len < 1e-9) { tx = 1; ty = 0; tz = 0; len = 1; }
    tx /= len; ty /= len; tz /= len;

    $('vx').value = roundTo((central.vx + tx * v) * P.AU_YR_TO_KM_S);
    $('vy').value = roundTo((central.vy + ty * v) * P.AU_YR_TO_KM_S);
    $('vz').value = roundTo((central.vz + tz * v) * P.AU_YR_TO_KM_S);
  }

  function bindUnitConversion(massId, unitId, onChange) {
    const unitEl = $(unitId);
    unitEl.dataset.prev = unitEl.value;
    unitEl.addEventListener('change', function () {
      const prev = this.dataset.prev || this.value;
      const massSun = toSun(num(massId), prev);
      this.dataset.prev = this.value;
      $(massId).value = roundTo(fromSun(massSun, this.value));
      if (onChange) onChange();
    });
  }

  // ---------- editor ----------

  function applyEditor() {
    const b = app.selected;
    if (!b) return;
    b.name = $('edName').value.trim() || b.name;
    b.mass = Math.max(1e-20, toSun(num('edMass'), $('edUnit').value));
    b.a = Math.max(0.001, num('edA'));
    b.b = Math.max(0.001, num('edB'));
    b.c = Math.max(0.001, num('edC'));
    b.spinPeriodHours = Math.max(0, num('edSpin'));
    b.color = $('edColor').value;
    b.x = num('edX');
    b.y = num('edY');
    b.z = num('edZ');
    b.vx = num('edVx') * P.KM_S_TO_AU_YR;
    b.vy = num('edVy') * P.KM_S_TO_AU_YR;
    b.vz = num('edVz') * P.KM_S_TO_AU_YR;
    b.trail = [];
    app.syncInitial(b);
    UI.refreshList();
    UI.refreshCenters();
  }

  UI.syncEditor = function () {
    const b = app.selected;
    const fields = $('editorFields');
    const empty = $('editorEmpty');

    if (!b) {
      fields.classList.add('hidden');
      empty.classList.remove('hidden');
      lastEditorId = null;
      return;
    }

    if (lastEditorId === b.id && fields.contains(document.activeElement)) return;

    fields.classList.remove('hidden');
    empty.classList.add('hidden');
    lastEditorId = b.id;

    $('edName').value = b.name;
    const comp = fillCompositions($('edComp'), b.type, b.comp);
    $('edDensityNote').textContent = densityText(comp);

    const unit = b.mass >= 0.05 ? 'sun' : 'earth';
    $('edUnit').value = unit;
    $('edUnit').dataset.prev = unit;
    $('edMass').value = roundTo(fromSun(b.mass, unit));

    $('edA').value = roundTo(b.a);
    $('edB').value = roundTo(b.b);
    $('edC').value = roundTo(b.c);
    $('edSpin').value = roundTo(b.spinPeriodHours || 0);
    $('edColor').value = b.color;
    $('edX').value = roundTo(b.x);
    $('edY').value = roundTo(b.y);
    $('edZ').value = roundTo(b.z);
    $('edVx').value = roundTo(b.vx * P.AU_YR_TO_KM_S);
    $('edVy').value = roundTo(b.vy * P.AU_YR_TO_KM_S);
    $('edVz').value = roundTo(b.vz * P.AU_YR_TO_KM_S);
  };

  // ---------- lista ----------

  UI.refreshList = function () {
    const list = $('bodyList');
    list.innerHTML = '';

    app.state.bodies.forEach(function (b) {
      if (b.particle) return;
      const li = document.createElement('li');
      li.className = 'body-row' + (b.id === app.state.selectedId ? ' selected' : '');
      li.dataset.id = b.id;

      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = b.color;

      const name = document.createElement('span');
      name.className = 'bname';
      name.textContent = b.name;

      const meta = document.createElement('span');
      meta.className = 'bmeta';
      const comp = C.get(b.type, b.comp);
      meta.textContent = comp.label + ' · ' + fmtNum(b.a) + '×' + fmtNum(b.b) + '×' + fmtNum(b.c) + ' km · z ' + fmtNum(b.z);

      const del = document.createElement('button');
      del.className = 'del';
      del.type = 'button';
      del.title = 'Remover';
      del.textContent = '×';

      li.appendChild(dot);
      li.appendChild(name);
      li.appendChild(meta);
      li.appendChild(del);
      list.appendChild(li);
    });
  };

  // ---------- estado ----------

  // The frame loop calls this every frame. Writing the same text
  // again still forces a style/layout pass in the panels, so each
  // field is only written when its text actually changed. This is
  // part of why the left panel scroll felt slow at high zoom: the
  // writes happened every frame while the user scrolled.
  function setText(el, text) {
    if (el && el.textContent !== text) el.textContent = text;
  }

  UI.updateStats = function (analysis) {
    let massive = 0;
    let particles = 0;
    for (let i = 0; i < app.state.bodies.length; i++) {
      if (app.state.bodies[i].mass > 0) massive++;
      else particles++;
    }
    setText($('statCount'), particles ? massive + ' + ' + particles : String(massive));
    const timeText = UI.fmtYears(app.state.simYears);
    setText($('statTime'), timeText);
    setText($('clock'), timeText);
    setText($('statEnergy'), analysis.count ? analysis.energy.toExponential(2) : '—');
    setText($('statStatus'), analysis.label);
    setText($('zoomOut'), Math.round(R.cam.scale) + ' px/UA');
    setText($('zExag'), R.exag > 1.05 ? 'height ×' + Math.round(R.exag) : '');
    const pill = $('statusPill');
    const pillClass = 'pill ' + analysis.status;
    if (pill.className !== pillClass) pill.className = pillClass;
    setText(pill, analysis.label);
  };

  UI.pushLog = function (text) {
    const li = document.createElement('li');
    li.textContent = text;
    const log = $('log');
    log.prepend(li);
    while (log.children.length > 6) log.removeChild(log.lastChild);
  };

  UI.clearLog = function () {
    $('log').innerHTML = '';
  };

  UI.setPlaying = function (playing) {
    const btn = $('btnPlay');
    if (playing) btn.textContent = 'Pause';
    else btn.textContent = app && app.state.simYears === 0 ? 'Start' : 'Resume';
  };

  UI.syncSpeed = function () {
    const days = sliderToDays(parseFloat($('speed').value));
    $('speedOut').textContent = speedLabel(days);
    if (app) app.setSpeed(days);
  };

  UI.refreshCenters = function () {
    const sel = $('centerBody');
    const current = sel.value;
    sel.innerHTML = '';

    const sorted = app.state.bodies.slice().sort(function (a, b) {
      return b.mass - a.mass;
    });

    if (!sorted.length) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'No bodies';
      sel.appendChild(opt);
      return;
    }

    sorted.forEach(function (b) {
      const opt = document.createElement('option');
      opt.value = b.id;
      opt.textContent = b.name;
      sel.appendChild(opt);
    });

    if (sorted.some(function (b) { return String(b.id) === current; })) sel.value = current;
  };

  UI.refresh = function () {
    UI.refreshList();
    UI.refreshCenters();
    UI.syncEditor();
  };

  UI.fmtMass = fmtMass;
  UI.fmtYears = fmtYears;

  // ---------- inicialização ----------

  UI.init = function (instance) {
    app = instance;

    const wrap = $('presets');
    wrap.innerHTML = '';

    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Load a preset…';
    wrap.appendChild(placeholder);

    T.list.forEach(function (preset) {
      const opt = document.createElement('option');
      opt.value = preset.key;
      opt.textContent = preset.label;
      wrap.appendChild(opt);
    });

    wrap.addEventListener('change', function () {
      if (!this.value) return;
      const key = this.value;
      this.value = '';
      app.loadPreset(key);

      if (typeof window.gtag === 'function') {
        window.gtag('event', 'load_preset', {
          preset_key: key
        });
      }
    });

    applyTypeDefaults();
    bindUnitConversion('mass', 'massUnit');
    bindUnitConversion('edMass', 'edUnit', applyEditor);

    $('type').addEventListener('change', applyTypeDefaults);

    $('composicao').addEventListener('change', function () {
      const comp = C.get($('type').value, $('composicao').value);
      $('color').value = comp.color;
      $('densityNote').textContent = densityText(comp);
    });

    $('addForm').addEventListener('submit', addFromForm);
    $('btnCircular').addEventListener('click', circularVelocity);

    $('btnSphere').addEventListener('click', function () {
      const a = Math.max(0.001, num('ax'));
      $('bx').value = roundTo(a);
      $('cx').value = roundTo(a);
    });

    $('btnEdSphere').addEventListener('click', function () {
      const b = app.selected;
      if (!b) return;
      b.b = b.a;
      b.c = b.a;
      $('edB').value = roundTo(b.a);
      $('edC').value = roundTo(b.a);
      app.syncInitial(b);
    });

    $('btnRadiusFromMass').addEventListener('click', function () {
      const comp = C.get($('type').value, $('composicao').value);
      const massSun = toSun(num('mass'), $('massUnit').value);
      const r = P.radiusFromMass(massSun, comp.density);
      if (r == null) {
        flashDensity($('densityNote'), 'This composition has no density');
        return;
      }
      $('ax').value = roundTo(r);
      $('bx').value = roundTo(r);
      $('cx').value = roundTo(r);
    });

    $('btnMassFromRadius').addEventListener('click', function () {
      const comp = C.get($('type').value, $('composicao').value);
      const radiusKm = Math.cbrt(
        Math.max(1e-6, num('ax')) * Math.max(1e-6, num('bx')) * Math.max(1e-6, num('cx'))
      );
      const m = P.massFromRadius(radiusKm, comp.density);
      if (m == null) {
        flashDensity($('densityNote'), 'This composition has no density');
        return;
      }
      $('mass').value = roundTo(fromSun(Math.max(1e-20, m), $('massUnit').value));
    });

    $('btnPlay').addEventListener('click', function () {
      const starting = !app.state.running;
      app.setRunning(starting);

      if (starting && typeof window.gtag === 'function') {
        window.gtag('event', 'start_simulation');
      }
    });
    $('btnStep').addEventListener('click', function () {
      app.step();
      if (typeof window.gtag === 'function') {
        window.gtag('event', 'step_simulation');
      }
    });
    $('btnReset').addEventListener('click', function () {
      app.reset();
      if (typeof window.gtag === 'function') {
        window.gtag('event', 'reset_simulation');
      }
    });
    $('btnClear').addEventListener('click', function () {
      app.clear();
      if (typeof window.gtag === 'function') {
        window.gtag('event', 'clear_system');
      }
    });
    $('speed').addEventListener('input', UI.syncSpeed);
    $('trails').addEventListener('change', function () {
      app.setTrails(this.checked);
    });
    $('belts').addEventListener('change', function () {
      app.setBelts(this.checked);
    });
    $('rings').addEventListener('change', function () {
      app.setRings(this.checked);
    });

    $('bodyList').addEventListener('click', function (e) {
      const row = e.target.closest('.body-row');
      if (!row) return;
      const id = Number(row.dataset.id);
      if (e.target.closest('.del')) {
        app.remove(id);
        if (typeof window.gtag === 'function') {
          window.gtag('event', 'remove_body');
        }
        return;
      }
      app.select(id);
      app.focusSelected();
    });

    $('edComp').addEventListener('change', function () {
      const b = app.selected;
      if (!b) return;
      const comp = C.get(b.type, $('edComp').value);
      b.comp = comp.key;
      b.color = comp.color;
      $('edColor').value = comp.color;
      $('edDensityNote').textContent = densityText(comp);
      UI.refreshList();
    });

    ['edName', 'edMass', 'edA', 'edB', 'edC', 'edSpin', 'edColor', 'edX', 'edY', 'edZ', 'edVx', 'edVy', 'edVz']
      .forEach(function (id) {
        $(id).addEventListener('change', applyEditor);
      });

    $('btnEdRadius').addEventListener('click', function () {
      const b = app.selected;
      if (!b) return;
      const comp = C.get(b.type, b.comp);
      const r = P.radiusFromMass(b.mass, comp.density);
      if (r == null) {
        flashDensity($('edDensityNote'), 'Density does not apply');
        return;
      }
      b.a = r;
      b.b = r;
      b.c = r;
      $('edA').value = roundTo(r);
      $('edB').value = roundTo(r);
      $('edC').value = roundTo(r);
      app.syncInitial(b);
    });

    $('btnEdMass').addEventListener('click', function () {
      const b = app.selected;
      if (!b) return;
      const comp = C.get(b.type, b.comp);
      const meanR = Math.cbrt(
        Math.max(1e-6, b.a) * Math.max(1e-6, b.b) * Math.max(1e-6, b.c)
      );
      const m = P.massFromRadius(meanR, comp.density);
      if (m == null) {
        flashDensity($('edDensityNote'), 'Density does not apply');
        return;
      }
      b.mass = Math.max(1e-20, m);
      $('edMass').value = roundTo(fromSun(b.mass, $('edUnit').value));
      app.syncInitial(b);
    });

    $('edDelete').addEventListener('click', function () {
      if (app.state.selectedId != null) {
        app.remove(app.state.selectedId);
        if (typeof window.gtag === 'function') {
          window.gtag('event', 'remove_body');
        }
      }
    });

    $('btnExport').addEventListener('click', function () { app.exportJSON(); });
    $('btnImport').addEventListener('click', function () { $('fileInput').click(); });
    $('fileInput').addEventListener('change', function () {
      if (this.files && this.files[0]) app.importJSON(this.files[0]);
      this.value = '';
    });

    UI.syncSpeed();
    UI.refresh();
  };

  global.OrbitalUI = UI;
})(window);
