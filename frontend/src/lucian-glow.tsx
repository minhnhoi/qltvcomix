// Lucian UX/UI Prompt #228 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#228
import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';

const cards = [
  { title: 'Tìm một cuốn sách', text: 'Theo trí tò mò của bạn', to: '/discover', path: 'M5 19l7-14 7 14-7-3z' },
  { title: 'Đọc thử 5 trang', text: 'Làm quen với câu chuyện', to: '/discover', path: 'M4 18V9M10 18V5M16 18v-6M22 18H2' },
  { title: 'Chọn cách đọc', text: 'Một góc riêng để đọc', to: '/account/library', path: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z' },
  { title: 'Khám phá mỗi ngày', text: 'Ghé kệ sách miễn phí', to: '/discover?access=free', path: 'M4 14l4-4 4 4 8-8M14 6h6v6' }
];

export function ReadingHighlights() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current!, cells = Array.from(root.querySelectorAll<HTMLElement>('.u228-c'));
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let point = { x: -500, y: -500 }, opacity = 0, target = 0, frameId = 0, last = 0;
    function apply() {
      const bounds = root.getBoundingClientRect(), scale = root.offsetWidth / (bounds.width || 1);
      cells.forEach(cell => {
        const rect = cell.getBoundingClientRect(), x = point.x - (rect.left - bounds.left) * scale, y = point.y - (rect.top - bounds.top) * scale;
        cell.style.setProperty('--cx', `${x.toFixed(1)}px`); cell.style.setProperty('--cy', `${y.toFixed(1)}px`); cell.style.setProperty('--o', opacity.toFixed(3));
        const inner = cell.firstElementChild as HTMLElement;
        inner.style.setProperty('--cx', `${(x - 1.5).toFixed(1)}px`); inner.style.setProperty('--cy', `${(y - 1.5).toFixed(1)}px`);
      });
    }
    function frame(now: number) {
      frameId = 0;
      if (!root.isConnected) return;
      const delta = Math.min(.05, Math.max(0, (now - last) / 1000)); last = now;
      opacity += (target - opacity) * (reduced.matches ? 1 : Math.min(1, delta * (target ? 8 : 2.5)));
      apply();
      if (Math.abs(target - opacity) > .005) frameId = requestAnimationFrame(frame);
    }
    function kick() { if (!frameId) { last = performance.now(); frameId = requestAnimationFrame(frame); } }
    function move(event: PointerEvent) {
      if (event.pointerType === 'touch') return;
      const bounds = root.getBoundingClientRect(), scale = root.offsetWidth / (bounds.width || 1);
      point = { x: (event.clientX - bounds.left) * scale, y: (event.clientY - bounds.top) * scale }; target = 1; apply(); kick();
    }
    function leave() { target = 0; kick(); }
    function focus(event: FocusEvent) {
      const cell = (event.target as Element).closest('.u228-c');
      if (!cell) return;
      const bounds = root.getBoundingClientRect(), rect = cell.getBoundingClientRect();
      point = { x: rect.left - bounds.left + rect.width / 2, y: rect.top - bounds.top + rect.height / 2 }; target = 1; kick();
    }
    function blur(event: FocusEvent) { if (!root.contains(event.relatedTarget as Node | null)) leave(); }
    function motionChange() { if (reduced.matches) { cancelAnimationFrame(frameId); frameId = 0; opacity = target; apply(); } }
    root.addEventListener('pointermove', move); root.addEventListener('pointerleave', leave);
    root.addEventListener('focusin', focus); root.addEventListener('focusout', blur); reduced.addEventListener('change', motionChange);
    apply();
    return () => {
      cancelAnimationFrame(frameId); root.removeEventListener('pointermove', move); root.removeEventListener('pointerleave', leave);
      root.removeEventListener('focusin', focus); root.removeEventListener('focusout', blur); reduced.removeEventListener('change', motionChange);
    };
  }, []);
  return <div className="ux u228" ref={ref}><div className="u228-gd" role="list" aria-label="Bốn bước khám phá COMIX">
    {cards.map((card, index) => <div key={card.title} className="u228-c" role="listitem"><Link className="u228-in" to={card.to}>
      <span className={`u228-ic u228-ic-${index}`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={card.path}/></svg></span>
      <b>{card.title}</b><span>{card.text}</span>
    </Link></div>)}
  </div></div>;
}
