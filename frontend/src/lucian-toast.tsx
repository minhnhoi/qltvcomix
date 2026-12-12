// Lucian UX/UI Prompt #435 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#435
import { useEffect, useRef } from 'react';
import { useToast } from './state';

type ToastItem = { el: HTMLDivElement; timer?: ReturnType<typeof setTimeout>; left: number; started: number; gone?: boolean; dx: number; velocity: number };

/** Lucian's stack, timers and pointer gestures; notifications come from the app store. */
export function Toast() {
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = rootRef.current!, region = root.querySelector<HTMLElement>('.u435-rg')!;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const height = 56, gap = 8, life = 4500, max = 3;
    const items: ToastItem[] = [], animations = new Set<Animation>();
    let open = false, paused = false, leaveTimer: ReturnType<typeof setTimeout> | undefined;
    let lastTrigger: HTMLElement | null = null;

    function layout() {
      const live = items.filter(item => !item.gone);
      live.forEach((item, index) => {
        const depth = live.length - 1 - index;
        item.el.style.setProperty('--y', `${open ? -depth * (height + gap) : -depth * 11}px`);
        item.el.style.setProperty('--s', (open ? 1 : 1 - depth * .055).toFixed(3));
        item.el.style.setProperty('--o', depth < max ? '1' : '0');
        item.el.style.zIndex = String(20 - depth);
        item.el.classList.toggle('is-back', !open && depth > 0);
      });
      region.style.height = `${open && live.length > 1 ? live.length * height + (live.length - 1) * gap : height + 20}px`;
      root.style.pointerEvents = 'none';
    }
    function timer(item: ToastItem) {
      clearTimeout(item.timer);
      item.started = Date.now();
      if (!paused) item.timer = setTimeout(() => { if (root.isConnected) dismiss(item); }, item.left);
    }
    function dismiss(item: ToastItem, direction = 0, quiet = false) {
      if (item.gone) return;
      item.gone = true;
      clearTimeout(item.timer);
      if (item.el.contains(document.activeElement)) {
        const other = items.filter(entry => !entry.gone).at(-1);
        if (other) other.el.querySelector<HTMLButtonElement>('.u435-x')?.focus({ preventScroll: true });
        else if (lastTrigger?.isConnected) lastTrigger.focus({ preventScroll: true });
      }
      item.el.style.pointerEvents = 'none';
      layout();
      if (!items.some(entry => !entry.gone)) { open = false; paused = false; region.classList.remove('is-paused'); useToast.getState().dismiss(); }
      const done = () => { item.el.remove(); const index = items.indexOf(item); if (index >= 0) items.splice(index, 1); };
      if (reduced.matches || !item.el.animate) { done(); return; }
      const y = item.el.style.getPropertyValue('--y') || '0px', scale = item.el.style.getPropertyValue('--s') || '1';
      let animation: Animation;
      if (direction) {
        const speed = Math.max(1.2, Math.abs(item.velocity)), distance = 380;
        item.el.classList.add('is-drag');
        animation = item.el.animate([
          { transform: `translate3d(${item.dx}px,${y},0) scale(${scale})`, opacity: 1 },
          { transform: `translate3d(${direction * distance}px,${y},0) scale(${scale}) rotate(${direction * 6}deg)`, opacity: 0 }
        ], { duration: Math.max(160, Math.min(320, distance / speed)), easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' });
      } else {
        animation = item.el.animate([
          { opacity: quiet ? 0 : 1 },
          { transform: `translate3d(0,calc(${y} + 14px),0) scale(${Number(scale) * .94})`, opacity: 0 }
        ], { duration: 260, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' });
      }
      animations.add(animation);
      animation.onfinish = () => { animations.delete(animation); done(); };
    }
    function swipe(item: ToastItem) {
      let active = false, startX = 0, last: [number, number][] = [];
      item.el.addEventListener('pointerdown', event => {
        if (event.button !== 0 || (event.target as Element).closest('button') || item.gone) return;
        active = true; startX = event.clientX; item.dx = 0; item.velocity = 0; last = [[event.clientX, event.timeStamp]];
        item.el.classList.add('is-drag');
        item.el.setPointerCapture(event.pointerId);
      });
      item.el.addEventListener('pointermove', event => {
        if (!active) return;
        const scale = root.getBoundingClientRect().width / root.offsetWidth || 1;
        item.dx = (event.clientX - startX) / scale;
        last.push([event.clientX, event.timeStamp]);
        if (last.length > 5) last.shift();
        item.el.style.setProperty('--x', `${item.dx.toFixed(1)}px`);
        item.el.style.opacity = String(Math.max(.35, 1 - Math.abs(item.dx) / 320));
      });
      const end = () => {
        if (!active) return;
        active = false;
        const first = last[0], latest = last.at(-1), scale = root.getBoundingClientRect().width / root.offsetWidth || 1;
        item.velocity = latest && first && latest[1] > first[1] ? (latest[0] - first[0]) / scale / (latest[1] - first[1]) : 0;
        item.el.style.opacity = '';
        if (Math.abs(item.dx) > 80 || Math.abs(item.velocity) > .6) { dismiss(item, (Math.abs(item.velocity) > .6 ? item.velocity : item.dx) > 0 ? 1 : -1); return; }
        item.el.classList.remove('is-drag'); item.el.style.setProperty('--x', '0px'); item.dx = 0;
      };
      item.el.addEventListener('pointerup', end);
      item.el.addEventListener('pointercancel', end);
    }
    function make(message: string, kind: 'success' | 'error') {
      const el = document.createElement('div');
      el.className = `u435-t ${kind}`;
      el.setAttribute('role', 'status');
      el.setAttribute('aria-atomic', 'true');
      // No Undo action: app mutations are not reversible from a notification.
      el.innerHTML = '<span class="u435-ic" aria-hidden="true"><span class="ok"><svg viewBox="0 0 24 24"><path d="m6 12.5 4 4 8-9"/></svg></span></span><span class="u435-tx"><b></b></span><button type="button" class="u435-x" aria-label="Đóng thông báo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button><span class="u435-pb" aria-hidden="true"><i></i></span>';
      el.querySelector('b')!.textContent = message;
      el.title = message;
      if (kind === 'error') {
        el.querySelector('.ok')!.className = 'err';
        el.querySelector('.u435-ic path')!.setAttribute('d', 'M7 7l10 10M17 7 7 17');
      }
      const bar = el.querySelector<HTMLElement>('.u435-pb i')!;
      bar.style.animationDuration = `${life}ms`;
      const item: ToastItem = { el, left: life, started: Date.now(), dx: 0, velocity: 0 };
      const trigger = document.activeElement;
      if (trigger instanceof HTMLElement && !region.contains(trigger)) lastTrigger = trigger;
      el.querySelector('.u435-x')!.addEventListener('click', () => dismiss(item));
      swipe(item);
      items.push(item);
      if (!reduced.matches) {
        el.classList.add('is-in');
        el.style.setProperty('--y', '84px'); el.style.setProperty('--s', '.9'); el.style.setProperty('--o', '0'); el.style.transition = 'none';
        region.appendChild(el); void el.offsetWidth; el.style.transition = '';
      } else region.appendChild(el);
      timer(item);
      const live = items.filter(entry => !entry.gone);
      if (live.length > max) dismiss(live[0], 0, true);
      layout();
    }
    function setOpen(value: boolean) {
      if (open === value) return;
      open = value; paused = value;
      region.classList.toggle('is-paused', value);
      items.forEach(item => {
        if (item.gone) return;
        if (value) { clearTimeout(item.timer); item.left = Math.max(500, item.left - (Date.now() - item.started)); }
        else timer(item);
      });
      layout();
    }
    const enter = () => { clearTimeout(leaveTimer); setOpen(true); };
    const leave = () => { clearTimeout(leaveTimer); leaveTimer = setTimeout(() => { if (!region.contains(document.activeElement)) setOpen(false); }, 120); };
    const focusOut = (event: FocusEvent) => { if (!region.contains(event.relatedTarget as Node | null)) setOpen(false); };
    const keyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const el = (event.target as Element).closest('.u435-t'), item = items.find(entry => entry.el === el);
      if (item && !item.gone) { event.preventDefault(); event.stopPropagation(); dismiss(item); }
    };
    const motionChange = () => { if (reduced.matches) animations.forEach(animation => animation.finish()); };
    region.addEventListener('pointerenter', enter); region.addEventListener('pointerleave', leave);
    region.addEventListener('focusin', enter); region.addEventListener('focusout', focusOut); region.addEventListener('keydown', keyDown);
    reduced.addEventListener('change', motionChange);
    layout();
    const current = useToast.getState();
    if (current.message) make(current.message, current.kind);
    const unsubscribe = useToast.subscribe(state => { if (state.message) make(state.message, state.kind); });
    return () => {
      unsubscribe(); clearTimeout(leaveTimer); items.forEach(item => clearTimeout(item.timer));
      animations.forEach(animation => { animation.onfinish = null; animation.cancel(); });
      region.removeEventListener('pointerenter', enter); region.removeEventListener('pointerleave', leave);
      region.removeEventListener('focusin', enter); region.removeEventListener('focusout', focusOut); region.removeEventListener('keydown', keyDown);
      reduced.removeEventListener('change', motionChange); region.replaceChildren();
    };
  }, []);
  return <div className="toast-region"><div className="ux u435" ref={rootRef}><section className="u435-rg" aria-label="Thông báo" /></div></div>;
}
