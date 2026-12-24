// Orchestrator-owned. "Press E" service. ctx.interact.register({ pos: () => ({x,y,z}), r, label: () => 'Drive', enabled?: () => bool, action })
// Optional second key: alt: { code: 'KeyF', label: () => string, action }. info?: () => true = plain message, no E key shown.
// While riding (ctx.player.riding), only ctx.interact.exclusive = { label: () => string, action } is offered.
export function createInteract(ctx) {
  const items = []; let cur = null, el = null, shown = '', since = 0;
  const api = { exclusive: null, register(i) { items.push(i); return () => { const k = items.indexOf(i); if (k >= 0) items.splice(k, 1); }; }, get current() { return cur; } };
  addEventListener('keydown', e => { if (e.repeat || !cur || !ctx.input?.playing) return; if (e.code === 'KeyE') cur.action(); else if (cur.alt && e.code === cur.alt.code) cur.alt.action(); });
  const chip = (k, s) => { const w = document.createElement('span'); w.style.cssText = 'margin:0 8px;white-space:nowrap'; if (k) w.innerHTML = `<b style="background:#C8102E;padding:1px 9px;border-radius:4px;margin-right:9px">${k}</b>`; w.append(s); el.append(w); };
  ctx.onUpdate(dt => {
    const p = ctx.player?.position; cur = null;
    if (p && ctx.input?.playing) {
      if (ctx.player.riding) cur = api.exclusive;
      else { let best = Infinity; for (const i of items) { if (i.enabled && !i.enabled()) continue; const q = i.pos(), d = Math.hypot(q.x - p.x, q.z - p.z); if (d < i.r && d < best && Math.abs((q.y ?? p.y) - p.y) < 4) { best = d; cur = i; } } }
    }
    if (!el) { el = document.createElement('div'); el.id = 'prompt'; el.style.cssText = 'position:fixed;left:50%;bottom:22%;transform:translateX(-50%);z-index:30;color:#fff;font:600 18px Barlow,system-ui,sans-serif;background:rgba(0,0,0,.7);padding:8px 16px;border-radius:6px;display:none;pointer-events:none'; document.body.appendChild(el); }
    const main = cur ? cur.label() : '', alt = cur?.alt?.label() || '', key = cur?.info?.() ? '' : 'E', s = main || alt ? `${key}|${main}|${alt}` : ''; since += dt;
    if (s && s === shown && ctx.player.riding) el.style.opacity = since > 4 ? 0 : 1; // while riding, show each new prompt for 4 s only
    if (s !== shown) { shown = s; since = 0; el.style.opacity = 1; el.style.display = s ? 'block' : 'none'; el.innerHTML = ''; if (main) chip(key, main); if (alt) chip(cur.alt.code.slice(3), alt); }
  });
  return api;
}
