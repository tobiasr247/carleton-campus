// Orchestrator-owned. "Press E" service. ctx.interact.register({ pos: () => ({x,y,z}), r, label: () => 'Drive', enabled?: () => bool, action })
// While riding (ctx.player.riding), only ctx.interact.exclusive = { label: () => string, action } is offered.
export function createInteract(ctx) {
  const items = []; let cur = null, el = null, shown = '', since = 0;
  const api = { exclusive: null, register(i) { items.push(i); return () => { const k = items.indexOf(i); if (k >= 0) items.splice(k, 1); }; }, get current() { return cur; } };
  addEventListener('keydown', e => { if (e.code === 'KeyE' && !e.repeat && cur && ctx.input?.playing) cur.action(); });
  ctx.onUpdate(dt => {
    const p = ctx.player?.position; cur = null;
    if (p && ctx.input?.playing) {
      if (ctx.player.riding) cur = api.exclusive;
      else { let best = Infinity; for (const i of items) { if (i.enabled && !i.enabled()) continue; const q = i.pos(), d = Math.hypot(q.x - p.x, q.z - p.z); if (d < i.r && d < best && Math.abs((q.y ?? p.y) - p.y) < 4) { best = d; cur = i; } } }
    }
    if (!el) { el = document.createElement('div'); el.id = 'prompt'; el.style.cssText = 'position:fixed;left:50%;bottom:22%;transform:translateX(-50%);z-index:30;color:#fff;font:600 18px Barlow,system-ui,sans-serif;background:rgba(0,0,0,.7);padding:8px 16px;border-radius:6px;display:none;pointer-events:none'; document.body.appendChild(el); }
    const s = cur ? cur.label() : ''; since += dt;
    if (s && s === shown && ctx.player.riding) el.style.opacity = since > 4 ? 0 : 1; // while riding, show each new prompt for 4 s only
    if (s !== shown) { shown = s; since = 0; el.style.opacity = 1; el.style.display = s ? 'block' : 'none'; el.innerHTML = '<b style="background:#C8102E;padding:1px 9px;border-radius:4px;margin-right:9px">E</b>'; el.append(s); }
  });
  return api;
}
