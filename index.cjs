'use strict';

let modPromise = null;
const loadMod = () => {
  if (!modPromise) modPromise = import('./index.js');
  return modPromise;
};

async function crememe(buffer, toptext = '', bottomtext = '') {
  const mod = await loadMod();
  return mod.crememe(buffer, toptext, bottomtext);
}

async function preload(texts) {
  const mod = await loadMod();
  return mod.preload(texts);
}

crememe.crememe = crememe;
crememe.preload = preload;
crememe.default = crememe;

module.exports = crememe;
