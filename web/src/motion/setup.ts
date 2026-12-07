// Global motion. The hero signature inks itself once the draft fields have typed in, so the
// first frame already shows the whole idea; the stamp thumps down when the ink is dry.
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { onPage, prefersReducedMotion } from '../engine';

gsap.registerPlugin(ScrollTrigger);

function heroSignature(intro: gsap.core.Timeline) {
  const sig = document.getElementById('hero-sig');
  const stamp = document.getElementById('hero-stamp');
  if (!sig || !stamp || prefersReducedMotion()) return;

  const paths = sig.querySelectorAll('path');
  gsap.set(paths, { strokeDasharray: 1, strokeDashoffset: 1 });
  const thump = stampThump(stamp, stamp.closest<HTMLElement>('.sheet'));
  const sign = gsap.timeline({ paused: true })
    .to(paths[0], { strokeDashoffset: 0, duration: 1.15, ease: 'power1.inOut' })
    .to(paths[1], { strokeDashoffset: 0, duration: 0.3, ease: 'power2.out' })
    .add(() => { thump.play(); }, '+=0.15');

  // On a wide screen the sheet is in the first frame; on a phone it waits until it is seen.
  if (matchMedia('(min-width: 1024px) and (min-height: 640px)').matches) {
    intro.add(() => { sign.play(); }, 1.9);
  } else {
    ScrollTrigger.create({ trigger: sig, start: 'top 85%', once: true, onEnter: () => { sign.play(); } });
  }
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
  onPage(({ intro }) => heroSignature(intro));
  onPage(() => scrollStamps());
}
