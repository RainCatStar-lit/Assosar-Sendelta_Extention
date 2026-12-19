// The extension's light and midnight surfaces, in sRGB (workspace.css).
const light = { base: [244, 246, 250], card: [255, 255, 255] };
const midnight = { base: [19, 20, 25], card: [32, 34, 41] };
const clamp = value => Math.min(1, Math.max(0, Number(value) || 0));
const linear = Array.from({ length: 256 }, (_, i) =>
  i <= 10 ? i / 3294.6 : ((i / 255 + 0.055) / 1.055) ** 2.4);

// Sample the visible strip of a centered, cover-sized wallpaper. Scrolling moves
// the content over that strip, so the ink stays stable as the user scrolls.
export function wallpaperInk({ pixels, aspect }, { width, height }, { left, right },
  { dark, wallMask, cardMask }) {
  if (!(width > 0 && height > 0 && aspect > 0 && right > left)) return '';
  const { base, card } = dark ? midnight : light;
  const opacity = clamp(cardMask);
  const tint = base.map((c, i) => c + (card[i] - c) * opacity);
  const visibility = (1 - clamp(wallMask)) * (1 - opacity) / 255;
  const drawnWidth = Math.max(width, height * aspect);
  const drawnHeight = drawnWidth / aspect;
  const { data, width: cols, height: rows } = pixels;
  const grid = 24;
  let change = 0;
  for (let y = 0; y < grid; y++) {
    const sy = Math.floor(rows * (0.5 + ((y + 0.5) / grid - 0.5) * height / drawnHeight));
    for (let x = 0; x < grid; x++) {
      const screenX = left + (x + 0.5) / grid * (right - left);
      const sx = Math.floor(cols * (0.5 + (screenX - width / 2) / drawnWidth));
      const i = (sy * cols + sx) * 4;
      // Composite image alpha, wall veil and card in sRGB before linearizing.
      const a = data[i + 3] * visibility;
      const r = linear[Math.round(tint[0] + (data[i] - base[0]) * a)];
      const g = linear[Math.round(tint[1] + (data[i + 1] - base[1]) * a)];
      const b = linear[Math.round(tint[2] + (data[i + 2] - base[2]) * a)];
      const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      // At ~0.19 the two theme inks have equal contrast (about 4:1).
      if (dark ? luminance > 0.19 : luminance < 0.19) change++;
    }
  }
  // Keep the chosen theme on mixed backgrounds and isolated highlights.
  return change > grid * grid * 0.55 ? (dark ? 'dark' : 'light') : '';
}

function thumbnail(image) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  try {
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0, 64, 64);
    return { pixels: ctx.getImageData(0, 0, 64, 64), aspect: image.naturalWidth / image.naturalHeight };
  } finally {
    canvas.width = canvas.height = 0;
  }
}

function applyInk(node, ink, key = 'ink') {
  if (ink) {
    if (node.dataset[key] !== ink) node.dataset[key] = ink;
  } else delete node.dataset[key];
}

export function mountWallpaperTone() {
  let sample, pending, frame;
  const sidebar = document.getElementById('sidebar');
  const sheet = document.getElementById('sheet');

  function update() {
    frame = null;
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const body = document.body;
    const theme = {
      dark: getComputedStyle(body).colorScheme === 'dark',
      wallMask: body.style.getPropertyValue('--wall-mask')
    };
    const railInk = viewport.width > 800
      ? wallpaperInk(sample, viewport, sidebar.getBoundingClientRect(), theme) : '';
    const rect = sheet.getBoundingClientRect();
    const style = getComputedStyle(sheet);
    const bounds = { left: rect.left + parseFloat(style.paddingLeft), right: rect.right - parseFloat(style.paddingRight) };
    // Headings and toolbars can be over bright wallpaper even when the
    // cards are completely opaque. Give CSS both effective foregrounds.
    const fallback = theme.dark ? 'light' : 'dark';
    const wallInk = wallpaperInk(sample, viewport, bounds, theme) || fallback;
    const cardMask = clamp(body.style.getPropertyValue('--card-mask'));
    const sheetInk = cardMask
      ? wallpaperInk(sample, viewport, bounds, { ...theme, cardMask }) || fallback
      : wallInk;
    applyInk(sidebar, railInk);
    applyInk(sheet, sheetInk);
    applyInk(sheet, wallInk, 'wallInk');
  }

  function refresh() {
    if (sample && frame == null) frame = requestAnimationFrame(update);
  }

  function set(url) {
    if (pending) {
      pending.onload = pending.onerror = null;
      pending.removeAttribute('src');
      pending = null;
    }
    if (sample) {
      sample = null;
      if (frame != null) cancelAnimationFrame(frame);
      frame = null;
      window.removeEventListener('resize', refresh);
      applyInk(sidebar, '');
      applyInk(sheet, '');
      applyInk(sheet, '', 'wallInk');
    }
    // The shell owns the URL: a local upload blob or an extension-bundled
    // wallpaper. Never fetch an external image or retain the full-resolution
    // decoder after making the in-memory thumbnail.
    if (typeof url !== 'string' || !(url.startsWith('blob:') || url.startsWith('chrome-extension://'))) return;
    pending = new Image();
    pending.onload = () => {
      try {
        sample = thumbnail(pending);
        window.addEventListener('resize', refresh);
        refresh();
      } catch {
        // Canvas unavailable or unreadable. Leave the user's chosen skin intact.
      } finally {
        pending = null;
      }
    };
    pending.onerror = () => { pending = null; };
    pending.src = url;
  }
  return { set, refresh };
}
