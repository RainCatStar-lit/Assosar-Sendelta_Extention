// One highlight for the control under a fine pointer. No background animation loop.
export function mountControls() {
  const motion = matchMedia('(prefers-reduced-motion: no-preference) and (any-pointer: fine)');
  let active, frame, x, y;
  function clear() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    active?.style.removeProperty('--glint-x');
    active?.style.removeProperty('--glint-y');
    active = null;
  }
  function paint() {
    frame = 0;
    if (!active?.isConnected) return clear();
    const box = active.getBoundingClientRect();
    active.style.setProperty('--glint-x', Math.round(x - box.left) + 'px');
    active.style.setProperty('--glint-y', Math.round(y - box.top) + 'px');
  }
  function move(event) {
    let node = event.target.closest('button,input,select,textarea,.nav-item,.notice-chips label');
    if (node?.closest('.notice-chips')) node = node.closest('label')?.querySelector('span');
    if (node !== active) {
      clear();
      if (!node || node.matches(':disabled') || !getComputedStyle(node).getPropertyValue('--lens')) return;
      active = node;
    }
    x = event.clientX;
    y = event.clientY;
    if (active && !frame) frame = requestAnimationFrame(paint);
  }
  function listen() {
    clear();
    document.removeEventListener('pointermove',move);
    if (motion.matches) document.addEventListener('pointermove',move,{passive:true});
  }
  document.addEventListener('pointerleave',clear);
  document.addEventListener('pointercancel',clear);
  window.addEventListener('blur',clear);
  motion.addEventListener('change',listen);
  listen();
}
