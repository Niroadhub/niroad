// The void form on the home page fills itself in, then the private-key line is struck and stamped.
// Under reduced motion nothing runs and the CSS shows the finished form.
import { gsap } from 'gsap';
import { ease, prefersReducedMotion } from '../engine';

export function mountStatement() {
  const card = document.querySelector<HTMLElement>('[data-statement-card]');
  if (!card || prefersReducedMotion()) return;
  const sheet = card.querySelector('.statement__sheet');
  const rows = card.querySelectorAll('.statement__row');
  const values = card.querySelectorAll('.statement__row:not(.statement__row--void) .statement__value');
  const dots = card.querySelector('.statement__dots');
  const strike = card.querySelector('.statement__strike');
  const stamp = card.querySelector('.statement__stamp');

  gsap.timeline({ scrollTrigger: { trigger: card, start: 'top 75%', once: true } })
    .from(card, { y: 80, rotate: 3, autoAlpha: 0, duration: 1.2, ease: ease.out })
    .from(rows, { y: 14, autoAlpha: 0, duration: 0.6, stagger: 0.08, ease: ease.soft }, '-=0.7')
    .from(values, { clipPath: 'inset(0% 100% 0% 0%)', duration: 0.55, stagger: 0.18, ease: 'steps(14)' }, '-=0.2')
    .from(dots, { clipPath: 'inset(0% 100% 0% 0%)', duration: 0.7, ease: 'steps(24)' })
    .from(strike, { scaleX: 0, duration: 0.45, ease: ease.inOut }, '+=0.15')
    .from(stamp, { scale: 2.4, rotate: -24, autoAlpha: 0, duration: 0.32, ease: 'power4.in' }, '+=0.1')
    .to(sheet, { y: 4, duration: 0.07, yoyo: true, repeat: 1, ease: 'power1.inOut' });
}
