'use client';

import { useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { useGSAP } from '@gsap/react';
import { Pause, Play } from 'lucide-react';
import { usePrefersReducedMotion } from '@/components/motion/PublicMotionProvider';

gsap.registerPlugin(ScrollTrigger, SplitText, useGSAP);

export function SplitHeadline({
  as: Tag = 'h1',
  children,
  className = '',
  inHero = false,
}: {
  as?: 'h1' | 'h2' | 'h3';
  children: string;
  className?: string;
  inHero?: boolean;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  const reduced = usePrefersReducedMotion();

  useGSAP(
    () => {
      if (reduced || !ref.current) return;
      const split = SplitText.create(ref.current, { type: 'words,lines' });
      const anim = gsap.from(split.words, {
        y: 20,
        opacity: 0,
        duration: 0.55,
        stagger: 0.032,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
        ...(inHero
          ? {}
          : {
              scrollTrigger: {
                trigger: ref.current,
                start: 'top 86%',
                once: true,
              },
            }),
      });
      return () => {
        anim.kill();
        split.revert();
      };
    },
    { scope: ref, dependencies: [reduced, inHero, children] }
  );

  return (
    <Tag ref={ref} className={className}>
      {children}
    </Tag>
  );
}

export function ClipRevealFrame({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();

  useGSAP(
    () => {
      if (reduced || !ref.current) return;
      gsap.from(ref.current, {
        clipPath: 'inset(0 18% 0 0)',
        opacity: 0.85,
        duration: 0.7,
        ease: 'power3.out',
        clearProps: 'clipPath,opacity',
        scrollTrigger: {
          trigger: ref.current,
          start: 'top 88%',
          once: true,
        },
      });
    },
    { scope: ref, dependencies: [reduced] }
  );

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

export function ParallaxOrbitLayer({
  className = '',
  yPercent = -12,
}: {
  className?: string;
  yPercent?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();

  useGSAP(
    () => {
      if (reduced || !ref.current) return;
      gsap.to(ref.current, {
        yPercent,
        ease: 'none',
        scrollTrigger: {
          trigger: ref.current.parentElement || ref.current,
          start: 'top bottom',
          end: 'bottom top',
          scrub: true,
        },
      });
    },
    { scope: ref, dependencies: [reduced, yPercent] }
  );

  return <div ref={ref} aria-hidden="true" className={className} />;
}

export function VelocitySkewFrame({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();

  useGSAP(
    () => {
      if (reduced || !ref.current) return;
      if (!window.matchMedia('(pointer: fine)').matches) return;

      const proxy = { skew: 0 };
      const clamp = gsap.utils.clamp(-2.5, 2.5);
      const skewSetter = gsap.quickSetter(ref.current, 'skewY', 'deg');

      const st = ScrollTrigger.create({
        trigger: ref.current,
        start: 'top bottom',
        end: 'bottom top',
        onUpdate: (self) => {
          const skew = clamp(self.getVelocity() / -450);
          if (Math.abs(skew) > Math.abs(proxy.skew)) {
            proxy.skew = skew;
            gsap.to(proxy, {
              skew: 0,
              duration: 0.45,
              ease: 'power3.out',
              overwrite: true,
              onUpdate: () => skewSetter(proxy.skew),
            });
          }
        },
      });

      return () => {
        st.kill();
        gsap.set(ref.current, { clearProps: 'transform' });
      };
    },
    { scope: ref, dependencies: [reduced] }
  );

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

export function MagneticButton({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();

  useGSAP(
    () => {
      if (reduced || !ref.current) return;
      if (!window.matchMedia('(pointer: fine) and (hover: hover)').matches) return;

      const el = ref.current;
      const xTo = gsap.quickTo(el, 'x', { duration: 0.3, ease: 'power3.out' });
      const yTo = gsap.quickTo(el, 'y', { duration: 0.3, ease: 'power3.out' });

      const onMove = (e: MouseEvent) => {
        const rect = el.getBoundingClientRect();
        const relX = ((e.clientX - rect.left) / rect.width - 0.5) * 10;
        const relY = ((e.clientY - rect.top) / rect.height - 0.5) * 8;
        xTo(relX);
        yTo(relY);
      };
      const onLeave = () => {
        xTo(0);
        yTo(0);
      };

      el.addEventListener('mousemove', onMove);
      el.addEventListener('mouseleave', onLeave);
      return () => {
        el.removeEventListener('mousemove', onMove);
        el.removeEventListener('mouseleave', onLeave);
        gsap.set(el, { clearProps: 'transform' });
      };
    },
    { scope: ref, dependencies: [reduced] }
  );

  return (
    <div ref={ref} className={`inline-block ${className}`}>
      {children}
    </div>
  );
}

export function TrustPointsMarquee({ points }: { points: string[] }) {
  const [paused, setPaused] = useState(false);
  const reduced = usePrefersReducedMotion();
  const trackRef = useRef<HTMLDivElement>(null);
  const isAnimating = !paused && !reduced;

  useGSAP(
    () => {
      if (!isAnimating || !trackRef.current) return;
      const tween = gsap.to(trackRef.current, {
        xPercent: -50,
        duration: 24,
        ease: 'none',
        repeat: -1,
      });
      return () => {
        tween.kill();
        if (trackRef.current) {
          gsap.set(trackRef.current, { xPercent: 0 });
        }
      };
    },
    { scope: trackRef, dependencies: [isAnimating] }
  );

  return (
    <div className="border-t border-[#2C2747] bg-[#17132E]">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
        <div className="min-w-0 flex-1 overflow-hidden">
          {isAnimating ? (
            <div ref={trackRef} className="flex w-max items-center gap-10 whitespace-nowrap">
              {[...points, ...points].map((point, idx) => (
                <div key={`${point}-${idx}`} className="flex items-center gap-3">
                  <span className="font-mono text-xs text-[#F4640C] tabular-nums">
                    0{(idx % points.length) + 1}
                  </span>
                  <span className="text-sm font-semibold tracking-wide text-[#F7F6F2]">
                    {point}
                  </span>
                  <span aria-hidden="true" className="text-[#F4640C]">
                    •
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {points.map((point, idx) => (
                <div key={point} className="flex items-center gap-2.5 py-1">
                  <span className="font-mono text-xs text-[#F4640C] tabular-nums">0{idx + 1}</span>
                  <span className="text-sm font-semibold tracking-wide text-[#F7F6F2]">
                    {point}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {!reduced && (
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            aria-pressed={paused}
            aria-label={paused ? 'Resume trust points ticker' : 'Pause trust points ticker'}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 border border-[#2C2747] bg-[#0E0B1F] px-3 py-1.5 text-xs font-semibold text-[#F7F6F2] transition-colors hover:border-[#F4640C] hover:text-[#F4640C]"
          >
            {paused ? (
              <>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Play</span>
              </>
            ) : (
              <>
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Pause</span>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}

export interface JourneyStage {
  step: string;
  title: string;
  summary: string;
  detail: string;
}

export function ApplicationToRoadJourney({ stages }: { stages: JourneyStage[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();

  useGSAP(
    () => {
      if (reduced || !containerRef.current || !trackRef.current) return;
      const mm = gsap.matchMedia();

      mm.add('(min-width: 1024px)', () => {
        const track = trackRef.current;
        if (!track) return;
        const distance = () => Math.max(0, track.scrollWidth - window.innerWidth + 128);

        gsap.to(track, {
          x: () => -distance(),
          ease: 'none',
          scrollTrigger: {
            trigger: containerRef.current,
            pin: true,
            scrub: 0.7,
            anticipatePin: 1,
            end: () => `+=${Math.max(480, distance())}`,
            invalidateOnRefresh: true,
          },
        });
      });

      return () => mm.revert();
    },
    { scope: containerRef, dependencies: [reduced, stages.length] }
  );

  return (
    <section
      ref={containerRef}
      className="overflow-hidden border-y border-[#DDD9CF] bg-[#0E0B1F] text-[#F7F6F2]"
    >
      <div className="mx-auto max-w-[1440px] px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
        <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-[#F4640C]">
              Terminals 170 &amp; 176 Workflow
            </p>
            <h2 className="font-display-italic mt-2 text-3xl uppercase leading-none text-[#F7F6F2] sm:text-5xl">
              From Application to Road
            </h2>
          </div>
          <p className="max-w-md text-sm text-[#A9A5BA]">
            Every step from choosing an opening to Driver Academy verification follows a clear,
            human-reviewed path.
          </p>
        </div>

        <div
          ref={trackRef}
          className="grid grid-cols-1 gap-5 lg:flex lg:w-max lg:flex-row lg:gap-6"
        >
          {stages.map((stage) => (
            <article
              key={stage.step}
              className="cut-corner-br flex flex-col justify-between border border-[#2C2747] bg-[#17132E] p-6 lg:w-[340px] lg:shrink-0"
            >
              <div>
                <div className="flex items-center justify-between border-b border-[#2C2747] pb-3">
                  <span className="font-mono text-xs font-semibold text-[#F4640C] tabular-nums">
                    STAGE {stage.step}
                  </span>
                  <span className="h-2 w-2 bg-[#F4640C]" aria-hidden="true" />
                </div>
                <h3 className="font-display-italic mt-4 text-2xl uppercase text-[#F7F6F2]">
                  {stage.title}
                </h3>
                <p className="mt-3 text-sm leading-relaxed text-[#F7F6F2]/90">{stage.summary}</p>
              </div>
              <p className="mt-6 border-t border-[#2C2747] pt-3 font-mono text-xs text-[#A9A5BA]">
                {stage.detail}
              </p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export interface TimelineItem {
  number: string;
  title: string;
  description: string;
}

export function OnboardingTimeline({ items }: { items: TimelineItem[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();

  useGSAP(
    () => {
      if (reduced || !containerRef.current || !railRef.current) return;
      gsap.from(railRef.current, {
        scaleY: 0,
        transformOrigin: 'top center',
        ease: 'none',
        scrollTrigger: {
          trigger: containerRef.current,
          start: 'top 80%',
          end: 'bottom 70%',
          scrub: true,
        },
      });
    },
    { scope: containerRef, dependencies: [reduced] }
  );

  return (
    <div ref={containerRef} className="relative pl-8 sm:pl-10">
      <div
        aria-hidden="true"
        className="absolute bottom-2 left-3 top-2 w-[2px] bg-[#DDD9CF] sm:left-4"
      />
      <div
        ref={railRef}
        aria-hidden="true"
        className="absolute bottom-2 left-3 top-2 w-[2px] bg-[#F4640C] sm:left-4"
      />

      <ol className="space-y-8">
        {items.map((item) => (
          <li key={item.number} className="relative">
            <span
              aria-hidden="true"
              className="absolute -left-[25px] top-1 flex h-4 w-4 items-center justify-center border-2 border-[#F4640C] bg-[#0E0B1F] sm:-left-[29px]"
            />
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-[#B34100]">
              Step {item.number}
            </span>
            <h3 className="mt-1 text-lg font-bold text-[#0E0B1F]">{item.title}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#5C586E]">{item.description}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
