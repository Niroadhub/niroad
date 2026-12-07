// Global motion. Scroll progress maps to how much of the hero signature is inked; once it is
// finished the stamp thumps down once. Desktop pins the hero so signing starts from zero.
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { onPage, prefersReducedMotion } from '../engine';

gsap.registerPlugin(ScrollTrigger);

function heroSignature() {
  const hero = document.querySelector<HTMLElement>('[data-hero]');
  const sig = document.getElementById('hero-sig');
  const stamp = document.getElementById('hero-stamp');
  if (!hero || !sig || !stamp || prefersReducedMotion()) return;

  const paths = sig.querySelectorAll('path');
  const sheet = stamp.closest<HTMLElement>('.sheet');
  gsap.set(paths, { strokeDasharray: 1, strokeDashoffset: 1 });
  const thump = stampThump(stamp, sheet);

  const tl = gsap.timeline({ defaults: { ease: 'none' } })
    .to(paths[0], { strokeDashoffset: 0, duration: 0.8 })
    .to(paths[1], { strokeDashoffset: 0, duration: 0.2 });
  const onUpdate = (self: ScrollTrigger) => {
    if (self.progress > 0.97 && thump.progress() === 0) thump.play();
    else if (self.progress < 0.9 && thump.progress() > 0) thump.pause(0);
  };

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
      onUpdate,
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
      onUpdate,
    });
  });
  return () => mm.revert();
}

// A rubber stamp: comes down fast from above, lands, and jolts the sheet it hits.
function stampThump(stamp: HTMLElement, sheet: HTMLElement | null) {
  gsap.set(stamp, { autoAlpha: 0 });
  const tl = gsap.timeline({ paused: true })
    .fromTo(stamp, { autoAlpha: 0, scale: 2.4, rotate: 5 }, { autoAlpha: 1, scale: 1, rotate: -7, duration: 0.3, ease: 'power4.in', immediateRender: false });
  if (sheet) tl.fromTo(sheet, { y: 0 }, { y: 5, duration: 0.07, yoyo: true, repeat: 3, ease: 'power1.inOut', immediateRender: false });
  return tl;
}

function scrollStamps() {
  if (prefersReducedMotion()) return;
  document.querySelectorAll<HTMLElement>('[data-thump]').forEach((stamp) => {
    const thump = stampThump(stamp, stamp.closest<HTMLElement>('.sheet'));
    ScrollTrigger.create({ trigger: stamp, start: 'top 80%', once: true, onEnter: () => thump.play() });
  });
}

export function setupMotion() {
  onPage(() => heroSignature());
  onPage(() => scrollStamps());
}
