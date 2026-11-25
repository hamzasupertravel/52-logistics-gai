'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import Lenis from 'lenis';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  return reduced;
}

export function PublicMotionProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const prefersReducedMotion = usePrefersReducedMotion();
  const wipeRef = useRef<HTMLDivElement>(null);
  const firstMountRef = useRef(true);

  // Sync Lenis smooth scroll with GSAP ticker & ScrollTrigger (disabled under reduced-motion)
  useEffect(() => {
    if (prefersReducedMotion) {
      ScrollTrigger.refresh();
      return;
    }

    const lenis = new Lenis({
      duration: 1.05,
      smoothWheel: true,
      touchMultiplier: 1,
    });

    const onScroll = () => ScrollTrigger.update();
    lenis.on('scroll', onScroll);

    const raf = (time: number) => {
      lenis.raf(time * 1000);
    };
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);

    const onLoad = () => ScrollTrigger.refresh();
    window.addEventListener('load', onLoad);

    return () => {
      window.removeEventListener('load', onLoad);
      gsap.ticker.remove(raf);
      lenis.off('scroll', onScroll);
      lenis.destroy();
    };
  }, [prefersReducedMotion]);

  // Orbit-shaped clip-path wipe on public route transitions + ScrollTrigger refresh
  useEffect(() => {
    if (firstMountRef.current) {
      firstMountRef.current = false;
      ScrollTrigger.refresh();
      return;
    }

    const refreshId = window.setTimeout(() => {
      ScrollTrigger.refresh();
    }, 120);

    if (prefersReducedMotion || !wipeRef.current) {
      return () => window.clearTimeout(refreshId);
    }

    const el = wipeRef.current;
    const tl = gsap.timeline();
    tl.set(el, {
      display: 'block',
      clipPath: 'circle(0% at 88% 12%)',
      opacity: 1,
    })
      .to(el, {
        clipPath: 'circle(145% at 88% 12%)',
        duration: 0.24,
        ease: 'power2.in',
      })
      .to(el, {
        clipPath: 'circle(0% at 12% 88%)',
        duration: 0.28,
        ease: 'power3.out',
      })
      .set(el, { display: 'none' });

    return () => {
      window.clearTimeout(refreshId);
      tl.kill();
    };
  }, [pathname, prefersReducedMotion]);

  return (
    <>
      <div
        ref={wipeRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-50 hidden bg-[radial-gradient(circle_at_78%_20%,#F4640C_0%,#200C78_48%,#0E0B1F_100%)]"
      />
      {children}
    </>
  );
}
