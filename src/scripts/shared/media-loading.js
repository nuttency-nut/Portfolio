(() => {
  const tracked = new WeakMap();
  const visible = new IntersectionObserver(entries => {
    for (const entry of entries) entry.target.classList.toggle('is-media-visible', entry.isIntersecting);
  });

  function watch(media, refresh = false) {
    if (!media.matches('img, video') || (!media.getAttribute('src') && !media.querySelector('source[src]'))) return;
    if (tracked.has(media) && !refresh) return;
    tracked.get(media)?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    tracked.set(media, controller);
    let frame = media.parentElement;
    if (!frame.classList.contains('media-frame')) {
      frame = document.createElement('span');
      frame.className = 'media-frame';
      // Keep the original frame geometry and the album's child order.
      for (const name of ['work-timeline-avatar', 'scroll-story-company-logo', 'background-art']) {
        if (!media.classList.contains(name)) continue;
        frame.classList.add(name); media.classList.remove(name);
      }
      media.before(frame); frame.append(media);
      const skeleton = document.createElement('span');
      skeleton.className = 'media-skeleton'; skeleton.setAttribute('aria-hidden', 'true');
      const error = document.createElement('span');
      error.className = 'media-error'; error.setAttribute('aria-hidden', 'true');
      error.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 5-5 4 4 4-6 5 7"/></svg>';
      frame.append(skeleton, error);
    }
    const finish = state => {
      if (signal.aborted) return;
      frame.dataset.mediaState = state;
      frame.setAttribute('aria-busy', 'false');
      visible.unobserve(frame); frame.classList.remove('is-media-visible');
    };
    frame.dataset.mediaState = 'loading'; frame.setAttribute('aria-busy', 'true');
    visible.observe(frame);
    if (media.tagName === 'IMG') {
      const ready = async () => {
        try { await media.decode(); } catch { /* Check the actual image state below. */ }
        finish(media.naturalWidth > 0 ? 'ready' : 'error');
      };
      media.addEventListener('load', ready, { signal });
      media.addEventListener('error', () => finish('error'), { signal });
      if (media.complete) {
        if (media.naturalWidth > 0) void ready();
        else if (media.currentSrc) finish('error');
      }
      return;
    }
    // A decoded poster is enough: retain preload="none" and on-demand playback.
    let posterReady = false;
    media.addEventListener('loadeddata', () => finish('ready'), { signal });
    media.addEventListener('error', () => finish(posterReady ? 'ready' : 'error'), { signal });
    if (media.readyState >= 2) finish('ready');
    if (media.poster) {
      const poster = new Image();
      poster.onload = async () => {
        try { await poster.decode(); } catch { /* Retain a successfully loaded poster. */ }
        posterReady = poster.naturalWidth > 0;
        finish(posterReady || media.readyState >= 2 ? 'ready' : 'error');
      };
      poster.onerror = () => finish(media.readyState >= 2 ? 'ready' : 'error');
      poster.src = media.poster;
    }
  }
  const scan = root => {
    if (!(root instanceof Element)) return;
    if (root.matches('img, video')) watch(root);
    root.querySelectorAll('img, video').forEach(media => watch(media));
  };
  scan(document.body);
  new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes') {
        const media = record.target.matches('source') ? record.target.closest('video') : record.target;
        if (media) watch(media, true);
      } else record.addedNodes.forEach(scan);
    }
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'srcset', 'poster'] });
})();
