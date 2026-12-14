import { FRAME_COUNT, HOLD_RATIO, CROP_BOTTOM, frameAtProgress, advanceFrame, heroAtFrame } from './entrance-walk-motion.mjs?v=7';

import { preloadWalk } from './entrance-walk-loader.mjs?v=1';

const intro = document.querySelector('.walk-intro');
if (intro) initWalk();

function initWalk() {
  const stage = intro.querySelector('.walk-stage');
  const canvas = intro.querySelector('canvas');
  const context = canvas.getContext('2d', { alpha: false });
  const poster = intro.querySelector('.hero-photo');
  const opening = intro.querySelector('.walk-opening');
  const startButton = intro.querySelector('.walk-start');
  const startLabel = startButton.querySelector('span');
  const hero = intro.querySelector('.hero-left');
  const heroActions = intro.querySelector('.walk-hero-actions');
  const header = document.querySelector('.header');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const base = 'assets/entrance-client-v4/';
  const portrait = innerWidth <= 760 && innerHeight > innerWidth;
  const profile = portrait ? 'mobile' : 'desktop';
  const limit = portrait ? 36 : 52;
  const frames = new Map(), decoding = new Set(), packs = new Map(), controllers = new Set();
  let manifest, generation = 0, prepared = false, disabled = false, active = true;
  let current = 0, velocity = 0, target = 0, drawn = -1, previous = 0, raf = 0, retryTimer = 0;
  let width = 1, height = 1, start = 0, range = 1, phase = '';
  let firstFrameFailure = false;
  const failures = new Map();
  const loader = document.querySelector('.walk-preloader');
  const progressBar = loader.querySelector('[role="progressbar"]');
  const progressLabel = loader.querySelector('.walk-load-percent');
  const loadMessage = loader.querySelector('.walk-load-message');
  const loadRetry = loader.querySelector('.walk-load-retry');
  const loadStatic = loader.querySelector('.walk-load-static');
  let locked = false, previousFocus, savedScroll = 0;
  const inertStates = new Map();
  function lockPage() {
    if (!locked) {
      previousFocus = document.activeElement; savedScroll = scrollY;
      for (const element of document.body.children) {
        if (element === loader || element.tagName === 'SCRIPT') continue;
        inertStates.set(element, element.inert); element.inert = true;
      }
    }
    locked = true; loader.hidden = false;
    document.documentElement.classList.add('walk-lock');
    document.body.classList.add('walk-preparing');
    loader.focus({preventScroll: true});
  }
  function unlockPage() {
    locked = false; loader.hidden = true;
    document.documentElement.classList.remove('walk-lock');
    document.body.classList.remove('walk-preparing');
    for (const [element, inert] of inertStates) element.inert = inert;
    inertStates.clear();
    previousFocus?.focus?.({preventScroll: true});
  }
  const blockGesture = event => { if (locked) event.preventDefault(); };
  addEventListener('wheel', blockGesture, {passive: false});
  addEventListener('touchmove', blockGesture, {passive: false});
  addEventListener('keydown', event => {
    if (locked && ['ArrowDown','ArrowUp','PageDown','PageUp','Home','End',' '].includes(event.key)) event.preventDefault();
  });
  loadRetry.addEventListener('click', () => prepare());
  loadStatic.addEventListener('click', () => staticHero());

  function setPhase(next) {
    if (phase === next) return;
    phase = next; intro.dataset.phase = next;
    const isHero = next === 'hero' || next === 'static';
    intro.classList.toggle('is-at-hero', isHero);
    document.body.classList.toggle('walk-hero', isHero);
    hero.inert = !isHero; heroActions.inert = !isHero; header.inert = locked;
    opening.inert = next !== 'opening' && next !== 'loading';
    stage.dataset.phase = next;
  }

  function syncPhase() {
    if (!prepared || disabled) return;
    // Reveal during the final approach, using scroll intent rather than waiting
    // for the last decoded frame. This also runs when the pinned stage exits.
    setPhase(heroAtFrame(target) ? 'hero' : Math.max(drawn, target) <= 6 ? 'opening' : 'travel');
  }

  function measure() {
    start = intro.getBoundingClientRect().top + scrollY;
    range = Math.max(1, intro.offsetHeight - stage.offsetHeight);
    const sourceWidth = manifest?.width || 1920, sourceHeight = (manifest?.height || 1080) - CROP_BOTTOM;
    const sourceDensity = Math.min(sourceWidth / stage.clientWidth, sourceHeight / stage.clientHeight);
    const ratio = Math.min(devicePixelRatio || 1, 2, sourceDensity);
    width = Math.max(1, Math.round(stage.clientWidth * ratio));
    height = Math.max(1, Math.round(stage.clientHeight * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width; canvas.height = height;
      if (frames.has(drawn)) draw(drawn);
    }
    if (context) context.imageSmoothingQuality = 'high';
    onScroll();
  }

  function draw(index) {
    const bitmap = frames.get(index); if (!bitmap) return;
    // Bitmap may have been downsampled to the display size to keep GPU work low.
    const viewHeight = bitmap.height * (1 - CROP_BOTTOM / (manifest?.height || 1080));
    const scale = Math.max(width / bitmap.width, height / viewHeight);
    const w = bitmap.width * scale, h = viewHeight * scale;
    context.drawImage(bitmap, 0, 0, bitmap.width, viewHeight, (width - w) / 2, (height - h) / 2, w, h);
    drawn = index; stage.classList.add('has-frame');
    stage.dataset.frame = String(index);
  }

  function evict() {
    while (frames.size > limit) {
      let farthest = -1, distance = -1;
      for (const index of frames.keys()) {
        if (index === drawn || index === 0 || index === FRAME_COUNT - 1 || index === Math.round(target)) continue;
        // Evict old frames behind the camera first. Distance alone was throwing
        // away freshly decoded look-ahead frames, causing continuous re-decoding.
        const direction = Math.abs(velocity) > 1 ? Math.sign(velocity) : target < current ? -1 : 1;
        const relative = (index - current) * direction;
        const d = relative < -(portrait ? 6 : 10) ? 10000 - relative : Math.abs(relative);
        if (d > distance) { farthest = index; distance = d; }
      }
      if (farthest < 0) break;
      frames.get(farthest).close?.(); frames.delete(farthest);
    }
    stage.dataset.buffered = String(frames.size);
  }

  async function decode(index, session = generation) {
    decoding.add(index);
    try {
      const packIndex = Math.floor(index / manifest.packSize);
      const pack = manifest.packs[packIndex], bytes = packs.get(packIndex);
      if (!bytes) return;
      const local = index - pack.first;
      const blob = new Blob([new Uint8Array(bytes, pack.offsets[local], pack.offsets[local + 1] - pack.offsets[local])], { type: 'image/webp' });
      let bitmap;
      if ('createImageBitmap' in window) {
        try {
          const scale = Math.min(1, Math.max(0.5, stage.clientWidth * 1.25 / manifest.width));
          const decodeWidth = Math.max(1, Math.round(manifest.width * scale));
          const decodeHeight = Math.max(1, Math.round(manifest.height * scale));
          bitmap = await createImageBitmap(blob, {
            resizeWidth: decodeWidth, resizeHeight: decodeHeight, resizeQuality: 'medium'
          });
        } catch (_) {
          // Older Safari implementations do not support ImageBitmap resize.
          try { bitmap = await createImageBitmap(blob); } catch (_) { /* Image fallback below. */ }
        }
      }
      if (!bitmap) {
        const objectUrl = URL.createObjectURL(blob);
        try {
          bitmap = new Image();
          bitmap.src = objectUrl;
          await bitmap.decode();
        } finally { URL.revokeObjectURL(objectUrl); }
      }
      if (disabled || session !== generation) { bitmap.close?.(); return; }
      frames.set(index, bitmap); evict();
      if (index === 0 && drawn < 0) draw(0);
      schedule();
    } catch (_) {
      failures.set(index, performance.now() + 2500);
      if (index === 0) firstFrameFailure = true;
      clearTimeout(retryTimer); retryTimer = setTimeout(() => { fillWindow(); schedule(); }, 2600);
    } finally {
      if (session === generation) { decoding.delete(index); if (prepared && active) fillWindow(); }
    }
  }

  function fillWindow() {
    if (!prepared || disabled || !active || document.hidden) return;
    const centre = Math.round(current), seek = Math.round(target);
    const direction = Math.abs(velocity) > 1 ? Math.sign(velocity) : target < current ? -1 : 1;
    const needed = [centre, seek];
    for (let offset = 1; offset <= (portrait ? 24 : 36); offset++) {
      needed.push(centre + offset * direction);
      if (offset <= (portrait ? 6 : 10)) needed.push(centre - offset * direction);
    }
    for (const index of new Set(needed.filter(i => i >= 0 && i < FRAME_COUNT))) {
      if (decoding.size >= (portrait ? 3 : 4)) break;
      if (frames.has(index) || decoding.has(index) ||
          (failures.get(index) || 0) > performance.now()) continue;
      const packIndex = Math.floor(index / manifest.packSize);
      if (packs.has(packIndex)) decode(index);
    }

  }

  function tick(now) {
    raf = 0;
    if (disabled || !prepared || !active || document.hidden) return;
    const dt = previous ? (now - previous) / 1000 : 1 / 60;
    previous = now;
    const next = advanceFrame(current, velocity, target, dt);
    const index = Math.round(next.position);
    // Never teleport to a cached faraway frame. Hold until the next image is ready.
    if (frames.has(index)) {
      current = next.position;
      if (index !== drawn) draw(index);
    } else if (!decoding.has(index) && !(failures.get(index) > performance.now())) {
      decode(index);
    }
    velocity = next.velocity;
    fillWindow();
    syncPhase();
    if (Math.abs(current - target) > .015) schedule();
    else { previous = 0; velocity = 0; }
  }

  function schedule() {
    if (!raf && prepared && !disabled && active && !document.hidden) raf = requestAnimationFrame(tick);
  }

  function onScroll() {
    if (locked) return;
    const progress = Math.max(0, Math.min(1, (scrollY - start) / range));
    target = frameAtProgress(progress);
    syncPhase();
    const rect = intro.getBoundingClientRect();
    active = rect.bottom > 0 && rect.top < innerHeight;
    document.body.classList.toggle('walk-active', active && !disabled);
    document.body.style.setProperty('--walk-header-y', `${Math.min(0, range - (scrollY - start))}px`);
    if (active) {
      fillWindow();
      schedule();
    }
  }

  function cleanup() {
    generation++; controllers.forEach(c => c.abort()); controllers.clear();
    cancelAnimationFrame(raf); raf = 0; clearTimeout(retryTimer);
    frames.forEach(bitmap => bitmap.close?.()); frames.clear(); decoding.clear(); packs.clear(); failures.clear();
    drawn = -1; prepared = false; previous = 0; velocity = 0;
  }

  function staticHero() {
    disabled = true; cleanup();
    unlockPage();
    document.body.classList.remove('walk-cinematic', 'walk-preparing', 'walk-active');
    intro.classList.add('walk-static'); intro.classList.remove('walk-loading');
    poster.src = `${base}hero-final-crop.webp`; stage.classList.remove('has-frame');
    setPhase('static'); measure();
  }

  async function request(url, signal) {
    const response = await fetch(url, { cache: 'force-cache', signal });
    if (!response.ok) throw new Error('Walkthrough asset unavailable');
    return response;
  }

  async function prepare() {
    cleanup(); disabled = false; firstFrameFailure = false;
    const session = generation;
    intro.classList.add('walk-static', 'walk-loading');
    document.body.classList.add('walk-cinematic', 'walk-preparing');
    lockPage();
    loadRetry.hidden = loadStatic.hidden = true;
    progressBar.setAttribute('aria-valuenow', '0');
    progressBar.style.setProperty('--load-progress', '0%');
    progressLabel.textContent = '0%';
    loadMessage.textContent = 'Ładujemy cały spacer. Za chwilę wejdziesz do wnętrza.';
    poster.src = `${base}opening-crop.webp`; stage.classList.remove('has-frame');
    startButton.disabled = true; startLabel.textContent = 'Wczytywanie 0%'; setPhase('loading');
    const controller = new AbortController(); controllers.add(controller);
    const deadline = setTimeout(() => controller.abort(), 300000);
    try {
      manifest = await (await request(`${base}${profile}/index.json`, controller.signal)).json();
      if (manifest.frameCount !== FRAME_COUNT) throw new Error('Unexpected frame count');
      stage.dataset.source = `${manifest.width}x${manifest.height}`;
      measure();
      let displayedProgress = 0;
      const loaded = await preloadWalk(manifest, `${base}${profile}/`, controller.signal, (bytes, total) => {
        if (session !== generation) return;
        displayedProgress = Math.max(displayedProgress, Math.min(95, Math.floor(bytes / total * 95)));
        progressBar.setAttribute('aria-valuenow', String(displayedProgress));
        progressBar.style.setProperty('--load-progress', `${displayedProgress}%`);
        progressLabel.textContent = `${displayedProgress}%`;
      });
      if (session !== generation) return;
      for (const [index, bytes] of loaded) packs.set(index, bytes);
      stage.dataset.loadedPacks = String(packs.size);
      loadMessage.textContent = 'Film pobrany. Przygotowujemy płynne przewijanie…';
      // Warm a complete opening window and the final hero; keep bitmap RAM bounded.
      const warmCount = portrait ? 26 : 40;
      for (let first = 0; first < warmCount; first += 4) {
        await Promise.all(Array.from({length: Math.min(4, warmCount - first)}, (_, n) => decode(first + n, session)));
        if (session !== generation) return;
        const percent = 95 + Math.floor(Math.min(1, (first + 4) / warmCount) * 4);
        progressLabel.textContent = `${percent}%`;
        progressBar.setAttribute('aria-valuenow', String(percent));
        progressBar.style.setProperty('--load-progress', `${percent}%`);
      }
      await decode(FRAME_COUNT - 1, session);
      if (session !== generation) return;
      if (firstFrameFailure || frames.size < warmCount || !frames.has(FRAME_COUNT - 1)) throw new Error('Image decoder unavailable');
      progressBar.setAttribute('aria-valuenow', '100');
      progressBar.style.setProperty('--load-progress', '100%');
      progressLabel.textContent = '100%';
      prepared = true;
      intro.classList.remove('walk-static', 'walk-loading');
      startButton.disabled = false; startLabel.textContent = 'Wejdź do wnętrza';
      current = 0; velocity = 0; draw(0); setPhase('opening');
      scrollTo({top: savedScroll, behavior: 'instant'});
      measure();
      // Paint the completed bar before removing the blocking screen.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (session !== generation) return;
      unlockPage(); onScroll(); fillWindow(); schedule();
    } catch (_) {
      if (session === generation) {
        controller.abort();
        loadMessage.textContent = 'Nie udało się pobrać całego spaceru. Spróbuj ponownie lub otwórz stronę bez animacji.';
        loadRetry.hidden = loadStatic.hidden = false;
      }
    }
    finally { clearTimeout(deadline); controllers.delete(controller); }
  }

  startButton.addEventListener('click', () => {
    if (!prepared) return;
    scrollTo({ top: start + range * (1 - HOLD_RATIO) * .045, behavior: 'smooth' });
  });
  intro.querySelector('.walk-skip').addEventListener('click', () => {
    measure();
    if (!prepared) { staticHero(); return; }
    current = target = FRAME_COUNT - 1; velocity = 0; draw(FRAME_COUNT - 1); setPhase('hero');
    scrollTo({ top: start + range * (1 - HOLD_RATIO), behavior: 'instant' });
    fillWindow(); schedule();
  });
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', measure, { passive: true });
  document.addEventListener('visibilitychange', () => { previous = 0; if (!document.hidden) onScroll(); });
  const sync = () => reduced.matches || !context ? staticHero() : prepare();
  reduced.addEventListener('change', sync); sync();
}
