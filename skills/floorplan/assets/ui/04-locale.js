// The Language button: switches between available UI locales (e.g. EN -> PT -> EN). The choice is
// remembered on this device. The locale itself is resolved by a tiny script at the top of viewer.html,
// before anything is drawn; this file only adds the button and keeps it in step.
(() => {
  const SC = window.Floorplan;
  const I = window.floorplanI18n;
  if (!SC || !I) return;
  if (document.getElementById('lang-btns')) return;
  const list = I.available();
  if (list.length < 2) return;

  const style = document.createElement('style');
  style.textContent = `
    #locale-toggle { position: relative; flex: none; width: 44px; height: 44px; padding: 0; background: none; font-size: 11.5px; font-weight: 600; letter-spacing: .04em; color: var(--text-2); }
    #locale-toggle::before { content: ""; position: absolute; inset: 4px; border-radius: 999px; transition: background .2s var(--ease); }
    #locale-toggle:hover { background: none; color: var(--text); }
    #locale-toggle:hover::before { background: rgba(var(--ink), .07); }
    #locale-toggle span { position: relative; }
    #locale-toggle:focus-visible { outline: 2px solid var(--ring); outline-offset: -3px; }
    .locale-status { position: fixed; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    @media (prefers-reduced-motion: reduce) { #locale-toggle, #locale-toggle::before { transition: none; } #locale-toggle:active { transform: none; } }`;
  document.head.appendChild(style);

  const status = document.createElement('span');
  status.className = 'locale-status';
  status.setAttribute('role', 'status');
  document.body.appendChild(status);

  const nextOf = (code) => {
    const idx = list.findIndex((x) => x.code === code);
    return list[(idx + 1) % list.length];
  };

  const btn = SC.addHeaderButton({ id: 'locale-toggle', onClick: () => {
    const next = nextOf(I.get());
    I.set(next.code);
    status.textContent = SC.t('locale.status', { name: next.name });
  } });
  const lbl = document.createElement('span');
  btn.textContent = '';
  btn.appendChild(lbl);

  const show = () => {
    const cur = list.find((x) => x.code === I.get()) || list[0];
    const next = nextOf(cur.code);
    lbl.textContent = cur.short;
    const text = SC.t('locale.label', { current: cur.name, next: next.name });
    btn.title = text;
    btn.setAttribute('aria-label', text);
  };
  btn.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') ev.stopPropagation(); });
  window.addEventListener('floorplan-locale-change', show);
  show();
})();
