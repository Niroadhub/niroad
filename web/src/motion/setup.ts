// Global motion. The hero signature is the one driver: scroll progress maps to how much of the
// stroke is inked, then the stamp lands. Desktop pins the hero so signing starts from zero.
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { onPage, ease, prefersReducedMotion } from '../engine';

gsap.registerPlugin(ScrollTrigger);

function heroSignature() {
  const hero = document.querySelector<HTMLElement>('[data-hero]');
  const sig = document.getElementById('hero-sig');
  const stamp = document.getElementById('hero-stamp');
  if (!hero || !sig || !stamp || prefersReducedMotion()) return;

  const paths = sig.querySelectorAll('path');
  gsap.set(paths, { strokeDasharray: 1, strokeDashoffset: 1 });
  gsap.set(stamp, { autoAlpha: 0, scale: 1.6, rotate: -2 });

  const tl = gsap.timeline({ defaults: { ease: 'none' } })
    .to(paths[0], { strokeDashoffset: 0, duration: 0.7 })
    .to(paths[1], { strokeDashoffset: 0, duration: 0.15 })
    .to(stamp, { autoAlpha: 1, scale: 1, rotate: -7, duration: 0.15, ease: ease.out });

  const mm = gsap.matchMedia();
  mm.add('(min-width: 1024px) and (min-height: 640px)', () => {
    ScrollTrigger.create({
      animation: tl,
      trigger: hero,
      start: 'top top',
      end: '+=75%',
      pin: true,
      scrub: 0.6,
      invalidateOnRefresh: true,
    });
  });
  mm.add('(max-width: 1023.98px), (max-height: 639.98px)', () => {
    ScrollTrigger.create({
      animation: tl,
      trigger: sig,
      start: 'top 88%',
      end: 'top 45%',
      scrub: 0.6,
      invalidateOnRefresh: true,
    });
  });
  return () => mm.revert();
}

export function setupMotion() {
  onPage(() => heroSignature());
}
