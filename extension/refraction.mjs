// A displacement map describes the *shape* of a lens. Its input is always the
// live compositor backdrop, never a screenshot or a copy of the user's image.
const SVG = 'http://www.w3.org/2000/svg';
function svg(name, attrs = {}) {
  const el = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

// Trace a normal-incidence ray through a rounded bevel (air -> glass, n=1.48).
// Distance measured inwards from the rounded rectangle. The flat center
// samples the original pixel. The slope rolls off over the outer 6–10 CSS px.
export function offsetAt(distance, rim) {
  if (distance >= rim) return 0;
  const sine = 1 - Math.pow(Math.max(0, distance) / rim, 1.5);
  const angle = Math.asin(sine) - Math.asin(sine / 1.48);
  const thickness = rim * (.42 + .39 * Math.sqrt(1 - sine * sine));
  return thickness * Math.tan(angle);
}

function makeMap(w, h, radius, rim) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  const pixels = ctx.createImageData(w, h);
  const data = pixels.data;
  for (let y = 0; y < h; ++y) {
    const dy = y + .5 - h / 2;
    const vy = Math.sign(dy) * Math.max(0, Math.abs(dy) - h / 2 + radius);
    for (let x = 0; x < w; ++x) {
      const dx = x + .5 - w / 2;
      const vx = Math.sign(dx) * Math.max(0, Math.abs(dx) - w / 2 + radius);
      const length = Math.sqrt(vx * vx + vy * vy);
      const depth = radius - length;
      const factor = length && depth < rim ? offsetAt(depth, rim) * 255 / (rim * length) : 0;
      const i = (y * w + x) * 4;
      // R/G are the signed source offsets along the inward normal.
      data[i] = 128 - vx * factor;
      data[i + 1] = 128 - vy * factor;
      // Blue is a soft interior mask for the search dialog's diffusion.
      data[i + 2] = 255 * Math.min(1, Math.max(0, (depth - 2) / rim));
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas.toDataURL();
}

function lens(id, w, h, radius, dialog) {
  const rim = Math.min(10, radius * .46);
  const filter = svg('filter', {id, x:0, y:0, width:'100%', height:'100%',
    'color-interpolation-filters':'sRGB'});
  filter.append(
    svg('feImage', {href:makeMap(w, h, radius, rim), preserveAspectRatio:'none', result:'shape'}),
    svg('feDisplacementMap', {in:'SourceGraphic', in2:'shape', scale:rim,
      xChannelSelector:'R', yChannelSelector:'G', result:'bent'})
  );
  // The panel floats over other text. Frost the middle while preserving the rim.
  if (dialog) filter.append(
    svg('feGaussianBlur', {in:'SourceGraphic', stdDeviation:24, edgeMode:'duplicate', result:'soft'}),
    svg('feColorMatrix', {in:'shape', type:'matrix', result:'interior',
      values:'0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 1 0 0'}),
    svg('feComposite', {in:'soft', in2:'interior', operator:'in', result:'frost'}),
    svg('feComposite', {in:'frost', in2:'bent', operator:'over'})
  );
  return filter;
}

const candidates = [
  '#find', '#spotlight', '.nav-item', '.round', '.a-next .a-more', '.a-next .a-countdown',
  '.view-settings button', '.disconnected button', '#preview button',
  '#shell-view-assignments button:not(.task-row)', '.view-cloud button:not(.file-title)',
  '.study-grid button:not(.plan-task,.plan-other)', '.ac-root button:not(.ac-chip,.ac-date,.ac-att-row,.ac-link)',
  'select', 'input[type=search]:not(#query)', '.notice-chips input + span'
].join(',');

export function mountRefraction() {
  if (!window.ResizeObserver || !window.SVGFEDisplacementMapElement ||
      !CSS.supports('backdrop-filter', 'url(#lens)')) return;
  const disabled = matchMedia('(prefers-reduced-transparency:reduce),(prefers-contrast:more),(forced-colors:active)');
  const root = svg('svg', {width:0, height:0, 'aria-hidden':true, focusable:'false'});
  root.style.cssText = 'position:absolute;pointer-events:none;top:0;left:0';
  const defs = svg('defs');
  root.append(defs);
  document.body.append(root);
  const maps = new Map();
  const bindings = new Map();
  const watched = new Set();
  let serial = 0;

  function detach(node) {
    const record = bindings.get(node);
    if (!record) return;
    bindings.delete(node);
    node.removeAttribute('data-optics');
    node.style.removeProperty('--rim-filter');
    if (--record.count === 0) {
      maps.delete(record.key);
      record.filter.remove();
    }
  }

  // Share filters between equal-sized controls, e.g. the 30 reorder buttons.
  // The browser resamples the scene on scroll/press without a JS animation loop.
  const observer = new ResizeObserver(entries => {
    for (const {target, borderBoxSize} of entries) {
      const box = borderBoxSize[0];
      const w = Math.round(box.inlineSize), h = Math.round(box.blockSize);
      const dialog = target.id === 'spotlight';
      const radius = Math.min(w / 2, h / 2, dialog ? 28 : Infinity);
      const key = (dialog ? 'dialog' : '') + w + 'x' + h;
      if (bindings.get(target)?.key === key) continue;
      detach(target);
      if (disabled.matches || !target.isConnected || radius < 8 || (dialog ? w * h > 750000 : h > 88 || w * h > 100000)) continue;
      let record = maps.get(key);
      if (!record) {
        const id = 'assosar-lens-' + (++serial);
        let filter;
        try { filter = lens(id, w, h, radius, dialog); } catch { continue; }
        record = {key, filter, count:0};
        maps.set(key, record);
        defs.append(filter);
      }
      record.count++;
      bindings.set(target, record);
      target.style.setProperty('--rim-filter', 'url("#' + record.filter.id + '")');
      target.setAttribute('data-optics','');
    }
  });
  function register(el) {
    if (watched.has(el)) return;
    watched.add(el);
    observer.observe(el, {box:'border-box'});
  }
  function watch(node) {
    if (node.nodeType !== Node.ELEMENT_NODE || node.namespaceURI === SVG) return;
    if (node.matches(candidates)) register(node);
    for (const el of node.querySelectorAll(candidates)) register(el);
  }
  const changes = new MutationObserver(records => {
    let removed = false;
    for (const record of records) {
      if (record.target.namespaceURI === SVG) continue;
      if (record.removedNodes.length) removed = true;
      for (const node of record.addedNodes) if (node.isConnected) watch(node);
    }
    if (removed) for (const el of watched) {
      if (el.isConnected) continue;
      observer.unobserve(el);
      watched.delete(el);
      detach(el);
    }
  });
  function listen() {
    changes.disconnect();
    observer.disconnect();
    watched.clear();
    for (const node of bindings.keys()) detach(node);
    document.body.toggleAttribute('data-refraction', !disabled.matches);
    if (disabled.matches) return;
    watch(document.body);
    changes.observe(document.body, {childList:true, subtree:true});
  }
  disabled.addEventListener('change', listen);
  listen();
}
