// Export: a copy of the map to share as one HTML file, for people without Claude or Codex. The map's server
// (serve.mjs) builds it: the same page without the Ask bar, requests for Claude or Codex, or links into this
// computer, plus the extras ticked here. Talks to the viewer only through window.Floorplan.
(() => {
  const SC = window.Floorplan;
  if (!SC || SC.exported) return;
  const S = window.FLOORPLAN_SERVER;
  // opened in the Claude app: there's no map folder to export from
  if (!S && location.protocol !== 'file:') return;
  const { h } = SC;
  const T = (s, v) => { s = (SC.t || ((x) => x))(s); if (v) for (const k in v) s = s.replaceAll('{' + k + '}', v[k]); return s; };
  const A = SC.agent || { name: 'Claude', app: 'Claude Code' };
  const G = SC.graph;
  const PLAN = !!G.meta.blueprint;
  const CMD = 'node floorplan/serve.mjs --export';

  const style = document.createElement('style');
  style.textContent = `
.xp-opts { display: flex; flex-direction: column; gap: 2px; margin: 14px 0 4px; }
.xp-opt { display: flex; gap: 12px; align-items: flex-start; padding: 10px 12px; border-radius: 12px; cursor: pointer; }
.xp-opt:hover { background: rgba(var(--ink), .05); }
.xp-opt input { margin: 3px 0 0; width: 16px; height: 16px; accent-color: var(--accent); flex: none; cursor: pointer; }
.xp-opt b { display: block; font-weight: 500; color: var(--text); }
.xp-opt span { display: block; font-size: 12.5px; color: var(--text-3); line-height: 1.5; }
.xp-opt.warn span { color: var(--warn-text); }
.xp-note { font-size: 12.5px; color: var(--text-3); line-height: 1.55; margin-top: 10px; }
.xp-err { font-size: 12.5px; color: var(--warn-text); background: var(--warn-bg); border-radius: 10px; padding: 8px 12px; margin-top: 10px; }
`;
  document.head.appendChild(style);
  SC.icons.export = '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/>';

  // only what this map has; the extras that say how the app could be attacked are off unless ticked
  const getParts = () => [
    { id: 'flows', label: SC.t('export.flowsLabel'), hint: SC.t('export.flowsHint'), on: true, has: G.flows.length > 0 || (G.tour || []).length > 0 },
    { id: 'notes', label: SC.t('export.notesLabel'), hint: SC.t('export.notesHint'), on: true, has: G.files.some((f) => f.note) },
    { id: 'recent', label: SC.t('export.recentLabel'), hint: SC.t('export.recentHint'), on: false, has: !!G.recent?.items?.length },
    PLAN
      ? { id: 'health', label: SC.t('export.reviewLabel'), hint: SC.t('export.reviewHint'), on: false, has: !!G.health?.issues?.length }
      : { id: 'health', label: SC.t('export.healthLabel'), hint: SC.t('export.healthHint'), on: false, warn: true, has: !!G.health?.issues?.length },
  ].filter((p) => p.has);

  async function download(el, close) {
    const err = el.querySelector('.xp-err');
    const include = [...el.querySelectorAll('[data-xp]')].filter((c) => c.checked).map((c) => c.dataset.xp);
    // flows requested since the map was last built live only on this page so far
    const flows = G.flows.filter((f) => f.custom).map((f) => ({ id: f.id, title: f.title, description: f.description, steps: f.steps }));
    try {
      const r = await fetch('/api/export', { method: 'POST', headers: { 'content-type': 'application/json', 'x-floorplan-token': S.token }, body: JSON.stringify({ include, flows }) });
      if (r.status === 403) throw new Error(SC.t('export.errRestarted'));
      if (!r.ok) {
        const body = await r.json().catch(() => ({}));
        const tr = body.errorCode ? SC.t('server.' + body.errorCode) : '';
        throw new Error((tr && tr !== 'server.' + body.errorCode ? tr : body.error) || SC.t('export.errFailed'));
      }
      const name = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') || '')?.[1] || 'floorplan-map.html';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await r.blob());
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      close();
      SC.toast(SC.t('export.downloaded', { name }));
    } catch (e) {
      err.hidden = false;
      err.textContent = e.message === 'Failed to fetch' ? SC.t('export.errUnreachable') : e.message;
    }
  }

  function openExport() {
    if (!S) {
      SC.modal({
        title: SC.t('export.modalTitle'),
        html: `<p>${h(SC.t('export.needsServer'))}</p><pre>${h(CMD)}</pre>`,
        actions: [{ label: SC.t('export.copyCommand'), primary: true, icon: 'copy', onClick: () => { SC.copy(CMD).then((ok) => { if (ok) SC.toast(SC.t('viewer.copied')); }); } }],
      });
      return;
    }
    const PARTS = getParts();
    const m = SC.modal({
      title: SC.t('export.modalTitle'),
      html: `<p>${h(SC.t('export.intro'))}</p>
        ${PARTS.length ? `<div class="xp-opts">${PARTS.map((p) => `<label class="xp-opt${p.warn ? ' warn' : ''}"><input type="checkbox" data-xp="${p.id}"${p.on ? ' checked' : ''}><div><b>${h(p.label)}</b><span>${h(p.hint)}</span></div></label>`).join('')}</div>` : ''}
        <p class="xp-note">${h(SC.t('export.note', { name: G.project.name }))}</p>
        <div class="xp-err" hidden></div>`,
      actions: [{ label: SC.t('export.download'), primary: true, icon: 'export', keepOpen: true, onClick: (close) => { download(m.el, close); } }],
    });
  }

  const btn = SC.addHeaderButton({ id: 'btn-export', label: SC.t('export.btnLabel'), icon: 'export', title: SC.t('export.btnTitle'), onClick: openExport });
  SC.on('locale', () => {
    const bl = btn.querySelector('.bl');
    if (bl) bl.textContent = SC.t('export.btnLabel');
    btn.title = SC.t('export.btnTitle');
    btn.setAttribute('aria-label', SC.t('export.btnLabel'));
  });
})();
