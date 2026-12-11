(function (global) {
  'use strict';

  // Mean density in g/cm³. null = not applicable.
  const GROUPS = {
    star: [
      { key: 'O',   label: 'Class O — blue',            color: '#9bb0ff', density: 0.1 },
      { key: 'B',   label: 'Class B — blue-white',      color: '#aabfff', density: 0.3 },
      { key: 'A',   label: 'Class A — white',           color: '#cdd9ff', density: 0.7 },
      { key: 'F',   label: 'Class F — yellow-white',    color: '#f4f4ff', density: 1.0 },
      { key: 'G',   label: 'Class G — yellow (Sun)',    color: '#fff2d5', density: 1.4 },
      { key: 'K',   label: 'Class K — orange',          color: '#ffcf9a', density: 2.2 },
      { key: 'M',   label: 'Class M — red',             color: '#ff9a6b', density: 20 },
      { key: 'WD',  label: 'White dwarf',               color: '#eaf2ff', density: 1000000 },
      { key: 'RG',  label: 'Red giant',                 color: '#ff8a5c', density: 0.0001 },
      { key: 'BSG', label: 'Blue supergiant',           color: '#7ea6ff', density: 0.00002 }
    ],
    planet: [
      { key: 'rocky',    label: 'Rocky',       color: '#9c8f84', density: 5.5 },
      { key: 'iron',     label: 'Iron',        color: '#c07a58', density: 7.0 },
      { key: 'volcanic', label: 'Volcanic',    color: '#96432f', density: 4.5 },
      { key: 'oceanic',  label: 'Oceanic',     color: '#3d7fc4', density: 5.5 },
      { key: 'desert',   label: 'Desert',      color: '#d8b98a', density: 4.0 },
      { key: 'icy',      label: 'Icy',         color: '#bcd8e6', density: 1.9 },
      { key: 'gas',      label: 'Gas giant',   color: '#d9b38c', density: 1.3 },
      { key: 'icegiant', label: 'Ice giant',   color: '#8fd0d8', density: 1.6 },
      { key: 'carbon',   label: 'Carbon',      color: '#4f4a52', density: 3.5 }
    ],
    moon: [
      { key: 'rocky',  label: 'Rocky',      color: '#a39a90', density: 3.0 },
      { key: 'dirty',  label: 'Dirty ice',  color: '#cfe3ea', density: 1.2 },
      { key: 'metal',  label: 'Metallic',   color: '#b9b3a3', density: 7.5 },
      { key: 'carbon', label: 'Carbon',     color: '#555058', density: 2.5 }
    ],
    comet: [
      { key: 'ice',    label: 'Ice and dust', color: '#7df3ff', density: 0.6 },
      { key: 'rocky',  label: 'Rocky',        color: '#9c8f84', density: 2.5 }
    ],
    asteroid: [
      { key: 'rocky',  label: 'Rocky',    color: '#a39a90', density: 3.0 },
      { key: 'metal',  label: 'Metallic', color: '#b9b3a3', density: 7.0 },
      { key: 'carbon', label: 'Carbon',   color: '#555058', density: 2.0 }
    ],
    blackhole: [
      { key: 'singularity', label: 'Singularity', color: '#b26bff', density: null }
    ],
    custom: [
      { key: 'default', label: 'Custom', color: '#9aa7bd', density: 5.5 }
    ]
  };

  const byGroup = {};

  Object.keys(GROUPS).forEach(function (group) {
    byGroup[group] = GROUPS[group].map(function (item) {
      return Object.assign({ group: group }, item);
    });
  });

  function forType(type) {
    return byGroup[type] || byGroup.custom;
  }

  function get(type, key) {
    const list = forType(type);
    for (let i = 0; i < list.length; i++) {
      if (list[i].key === key) return list[i];
    }
    return list[0];
  }

  function first(type) {
    return forType(type)[0];
  }

  global.OrbitalCompositions = {
    forType: forType,
    get: get,
    first: first
  };
})(window);
