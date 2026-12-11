// Recent work: what Claude just changed (graph.recent, from floorplan/recent-work.json), framed against
// what the user asked for. Cards carry the green tag and hover note (core viewer); this adds the header
// button that lays the changed cards out on one board, and the panel sections. Talks to the viewer only
// through window.Floorplan.
(() => {
  const SC = window.Floorplan;
  const R = SC && SC.graph.recent;
  if (!R || !R.items || !R.items.length) return;
  const { h, hk } = SC;
  const tasks = R.tasks || [];
  const items = R.items.filter((it) => SC.exists(it.id));
  if (!items.length) return;

  SC.icons.recent = '<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>';

  const style = document.createElement('style');
  style.textContent = `
    #btn-recent svg.i { color: var(--recent); }
    #btn-recent .badge { background: var(--recent); color: var(--on-recent-text); }
    .rw-task { padding: 12px 14px; border-radius: 16px; background: color-mix(in srgb, var(--recent) 6%, transparent); margin-bottom: 8px; }
    .rw-task:last-child { margin-bottom: 0; }
    .rw-tt { display: flex; gap: 9px; align-items: center; font-weight: 600; line-height: 1.4; }
    .rw-tt::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--recent); flex: none; }
    .rw-q { color: var(--text-3); font-size: 12.5px; line-height: 1.5; margin: 6px 0 0 16px; }
    .rw-q b { color: var(--text-2); font-weight: 500; }
    .rw-s { color: var(--text-2); font-size: 12.5px; line-height: 1.55; margin: 6px 0 0 16px; }
    .rw-a { display: flex; gap: 6px; margin: 10px 0 0 16px; }
    .rw-a .btn { height: 30px; padding: 0 12px; font-size: 12.5px; gap: 6px; }
    .rw-note { margin-top: 10px; padding: 10px 12px; border-radius: 14px; background: color-mix(in srgb, var(--recent) 9%, transparent); font-size: 13px; line-height: 1.55; }
    .rw-note .rw-h { color: var(--recent); font-size: 11.5px; font-weight: 600; margin-bottom: 3px; }
    .rw-when { color: var(--text-3); font-size: 12px; margin-top: 4px; }
  `;
  document.head.appendChild(style);

  const ago = (iso) => {
    const ts = Date.parse(iso); if (!ts) return '';
    const m = Math.round((Date.now() - ts) / 60000);
    return m < 2 ? SC.t('recent.justNow') : m < 60 ? SC.t('recent.minutesAgo', { count: m }) : m < 48 * 60 ? SC.t('recent.hoursAgo', { count: Math.round(m / 60) }) : SC.t('recent.daysAgo', { count: Math.round(m / 1440) });
  };
  const itemsOf = (ti) => items.filter((it) => ti == null || it.task === ti);

  /** One board with just the changed cards (and how they connect), each with its note. */
  function recentBoard(ti) {
    const one = ti != null ? tasks[ti] : tasks.length === 1 ? tasks[0] : null;
    return {
      kind: SC.t('recent.label'), icon: 'recent',
      title: one ? one.title : SC.t('recent.label'),
      question: one ? (one.request ? SC.t('recent.youAskedInline', { request: one.request }) : '') : tasks.map((tk) => tk.title).join(' · '),
      answer: one ? one.summary : tasks.map((tk) => `**${tk.title}.** ${tk.summary}`).join('\n\n'),
      items: itemsOf(ti != null ? ti : null).map((it) => ({ id: it.id, note: it.note || (it.change === 'new' ? SC.t('viewer.new') : SC.t('viewer.changed')) })),
    };
  }
  function showRecent(ti) {
    SC.showBoard({ ...recentBoard(ti), localize: () => recentBoard(ti) });
  }

  const btn = SC.addHeaderButton({ id: 'btn-recent', label: SC.t('recent.label'), icon: 'recent', title: SC.t('recent.btnTitle'), onClick: () => showRecent() });
  const b = document.createElement('span');
  b.className = 'badge';
  b.textContent = String(items.length);
  btn.appendChild(b);
  SC.on('locale', () => {
    const bl = btn.querySelector('.bl');
    if (bl) bl.textContent = SC.t('recent.label');
    btn.title = SC.t('recent.btnTitle');
    btn.setAttribute('aria-label', SC.t('recent.label'));
  });

  // codebase panel: each task, what was asked, what was done, and a way to see its cards
  SC.addPanelSection('overview', () => ({
    top: true,
    html: `<div class="sec"><h3>${h(SC.t('recent.label'))} <span class="c">${items.length}</span></h3>${R.updatedAt ? `<div class="rw-when">${h(SC.t('recent.updated', { when: ago(R.updatedAt) }))}</div>` : ''}<div style="margin-top:10px">${tasks.map((tk, i) => itemsOf(i).length ? `
      <div class="rw-task"><div class="rw-tt">${h(tk.title)}</div>
        ${tk.request ? `<div class="rw-q"><b>${h(SC.t('recent.youAsked'))}</b> ${h(tk.request)}</div>` : ''}
        ${tk.summary ? `<div class="rw-s">${h(tk.summary)}</div>` : ''}
        <div class="rw-a"><button class="btn soft" data-rw="${i}">${SC.iconI('recent')}${h(SC.t('recent.showCards', { cards: SC.plural(itemsOf(i).length, 'card') }))}</button></div></div>` : '').join('')}</div></div>`,
    bind: (el) => el.querySelectorAll('[data-rw]').forEach((x) => x.addEventListener('click', () => showRecent(+x.dataset.rw))),
  }));

  // a selected card that changed: the full note, and which request it was for. A part that
  // contains changes: what changed inside it, each a click away.
  SC.addPanelSection('item', (id) => {
    const key = id.startsWith('m:') ? 'f:' + id.slice(2) : id;
    const mine = items.filter((it) => it.id === key);
    const inside = items.filter((it) => it.id !== key && SC.chain(it.id).includes(key));
    if (!mine.length && !inside.length) return '';
    if (!mine.length) return { top: true, html: `<div class="sec"><h3>${h(SC.t('recent.recentInside'))} <span class="c">${inside.length}</span></h3><div class="list">${inside.map((it) => {
      const i = SC.info(it.id);
      return `<a class="row" data-go="${hk(it.id)}"><span class="dot" style="background:var(--recent)"></span><span class="rt"><div class="rn">${h(i.name)}</div>${it.note ? `<div class="rd">${h(it.note)}</div>` : ''}</span></a>`;
    }).join('')}</div></div>` };
    return { top: true, html: `<div class="sec">${mine.map((it) => {
      const tk = tasks[it.task] || {};
      return `<div class="rw-note"><div class="rw-h">${h(it.change === 'new' ? SC.t('viewer.new') : SC.t('viewer.changed'))} · ${h(tk.title || SC.t('recent.label'))}</div>${h(it.note || '')}${tk.request ? `<div class="rw-q" style="margin:6px 0 0"><b>${h(SC.t('recent.youAsked'))}</b> ${h(tk.request)}</div>` : ''}</div>`;
    }).join('')}</div>` };
  });

  window.FloorplanRecent = { show: showRecent, items, tasks };
})();
