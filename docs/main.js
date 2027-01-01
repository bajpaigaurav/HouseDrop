(() => {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const room = document.querySelector('.hero-room');
  const button = document.querySelector('[data-handoff]');
  const status = document.querySelector('[data-handoff-status]');
  const manifest = document.querySelector('[data-manifest]');
  const count = document.querySelector('[data-board-count]');
  const lane = room ? room.querySelector('.lane-line') : null;
  const token = room ? room.querySelector('.lane-token') : null;
  const handoffMs = 860;

  const samples = [
    { tile: 'TXT', name: 'wifi-password.txt', meta: 'Phone · 120 B' },
    { tile: 'KEY', name: 'door-code', meta: 'Guest note · 24 B' },
    { tile: 'VID', name: 'garden-tour.mp4', meta: 'Phone · 18 MB' },
    { tile: 'PDF', name: 'school-form.pdf', meta: 'Laptop · 680 kB' },
  ];
  let sampleCursor = 0;
  let sending = false;
  let autoSent = false;

  function pluralItems(total) {
    return `${total} ${total === 1 ? 'item' : 'items'}`;
  }

  function updateCount() {
    if (count && manifest) count.textContent = pluralItems(manifest.children.length);
  }

  function appendSample() {
    if (sampleCursor >= samples.length) {
      manifest.querySelectorAll('[data-sample]').forEach((item) => item.remove());
      sampleCursor = 0;
    }
    const sample = samples[sampleCursor];
    const row = document.createElement('li');
    row.className = 'manifest-row is-new';
    row.dataset.sample = 'true';

    const tile = document.createElement('span');
    tile.className = 'row-tile';
    tile.textContent = sample.tile;

    const body = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = sample.name;
    const meta = document.createElement('span');
    meta.textContent = sample.meta;
    body.append(name, meta);

    const tag = document.createElement('span');
    tag.className = 'row-tag';
    tag.textContent = 'New';

    row.append(tile, body, tag);
    manifest.append(row);
    updateCount();

    sampleCursor += 1;
  }

  function sendSample() {
    if (!room || !button || !manifest || sending) return;
    sending = true;
    autoSent = true;
    button.disabled = true;
    if (status) status.textContent = 'Adding a sample…';

    if (reduceMotion) {
      appendSample();
      if (status) status.textContent = `${samples[sampleCursor - 1].name} added to the board.`;
      button.textContent = 'Send another →';
      button.disabled = false;
      sending = false;
      return;
    }

    if (lane && token) {
      room.style.setProperty('--lane-distance', `${Math.max(0, lane.clientWidth - token.offsetWidth - 2)}px`);
    }
    room.classList.add('is-sending');
    window.setTimeout(() => {
      appendSample();
      room.classList.remove('is-sending');
      if (status) status.textContent = `${samples[sampleCursor - 1].name} added to the board.`;
      button.textContent = 'Send another →';
      button.disabled = false;
      sending = false;
    }, handoffMs);
  }

  if (button && room && manifest) {
    button.addEventListener('click', sendSample);

    if (!reduceMotion && 'IntersectionObserver' in window) {
      const observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && !autoSent) {
            autoSent = true;
            window.setTimeout(sendSample, 260);
            observer.disconnect();
          }
        });
      }, { threshold: 0.35 });
      observer.observe(room);
    }
  }

  const copyButton = document.querySelector('[data-copy-command]');
  const command = document.getElementById('quickstart-command');
  if (copyButton && command) {
    const originalCopyLabel = copyButton.textContent;
    let copyResetTimer = null;
    copyButton.addEventListener('click', async () => {
      const text = command.textContent.trim();
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
        } else {
          const area = document.createElement('textarea');
          area.value = text;
          area.setAttribute('readonly', '');
          area.style.position = 'fixed';
          area.style.top = '-9999px';
          document.body.appendChild(area);
          area.select();
          document.execCommand('copy');
          area.remove();
        }
        copyButton.textContent = 'Copied';
      } catch {
        copyButton.textContent = 'Select & copy';
      }
      if (copyResetTimer) clearTimeout(copyResetTimer);
      copyResetTimer = window.setTimeout(() => {
        copyButton.textContent = originalCopyLabel;
        copyResetTimer = null;
      }, 1800);
    });
  }

  const footprint = document.querySelector('.section-footprint');
  if (footprint) {
    if (reduceMotion || !('IntersectionObserver' in window)) {
      footprint.classList.add('is-visible');
    } else {
      const observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            footprint.classList.add('is-visible');
            observer.disconnect();
          }
        });
      }, { threshold: 0.2 });
      observer.observe(footprint);
    }
  }
})();
