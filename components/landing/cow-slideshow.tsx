'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

const slides = [
  {
    url: 'https://images.pexels.com/photos/13223618/pexels-photo-13223618.jpeg?auto=compress&cs=tinysrgb&w=1400',
    alt: 'Holstein calf with ear tags in a barn',
    caption: 'Every animal, individually tracked',
    sub: 'From calves to lactating cows — full lifecycle records',
  },
  {
    url: 'https://images.pexels.com/photos/35288648/pexels-photo-35288648.jpeg?auto=compress&cs=tinysrgb&w=1400',
    alt: 'Herd of Holstein cows in a lush green field',
    caption: 'Your herd, beautifully organised',
    sub: 'Tag, sort, and search across your entire operation',
  },
  {
    url: 'https://images.pexels.com/photos/36886429/pexels-photo-36886429.jpeg?auto=compress&cs=tinysrgb&w=1400',
    alt: 'Close-up of Holstein cows with noses near camera',
    caption: 'Health records that matter',
    sub: 'Track vaccinations, treatments, and withdrawal periods',
  },
  {
    url: 'https://images.pexels.com/photos/66400/pexels-photo-66400.jpeg?auto=compress&cs=tinysrgb&w=1400',
    alt: 'Holstein cows grazing in a sunny green pasture',
    caption: 'Pasture to parlour, all in one place',
    sub: 'Milk production, breeding, and finance connected',
  },
  {
    url: 'https://images.pexels.com/photos/14197504/pexels-photo-14197504.jpeg?auto=compress&cs=tinysrgb&w=1400',
    alt: 'Brown and white dairy cow with ear tags in a farm pen',
    caption: 'Every breed, every detail',
    sub: 'Support for Holstein, Jersey, Ayrshire, Guernsey and more',
  },
  {
    url: 'https://images.pexels.com/photos/10041350/pexels-photo-10041350.jpeg?auto=compress&cs=tinysrgb&w=1400',
    alt: 'Holstein cows inside a modern dairy barn',
    caption: 'Built for modern dairy operations',
    sub: 'From small herds to large-scale commercial farms',
  },
  {
    url: 'https://images.pexels.com/photos/28962623/pexels-photo-28962623.jpeg?auto=compress&cs=tinysrgb&w=1400',
    alt: 'Black and white cow grazing in a sunny meadow',
    caption: 'Smart insights, healthier herds',
    sub: 'AI-powered alerts for health, breeding, and productivity',
  },
  {
    url: 'https://images.pexels.com/photos/17765401/pexels-photo-17765401.jpeg?auto=compress&cs=tinysrgb&w=1400',
    alt: 'Close-up of Holstein cows in a barn',
    caption: 'Know every cow by name',
    sub: 'Individual profiles with lineage, weight, and lactation history',
  },
  {
    url: 'https://images.pexels.com/photos/10829198/pexels-photo-10829198.jpeg?auto=compress&cs=tinysrgb&w=1400',
    alt: 'Holstein cows grazing in a lush pasture under blue sky',
    caption: 'Data-driven dairy farming',
    sub: 'Make decisions backed by real numbers, not guesswork',
  },
  {
    url: 'https://images.pexels.com/photos/28962577/pexels-photo-28962577.jpeg?auto=compress&cs=tinysrgb&w=1400',
    alt: 'Cows grazing in a lush meadow in bright sunlight',
    caption: 'From the field to your phone',
    sub: 'Works offline in the field, syncs when you reconnect',
  },
  {
    url: 'https://images.pexels.com/photos/10041325/pexels-photo-10041325.jpeg?auto=compress&cs=tinysrgb&w=1400',
    alt: 'Holstein cows eating hay in an indoor barn',
    caption: 'Complete farm management',
    sub: 'Herd, milk, health, breeding, and finance — all connected',
  },
];

export function CowSlideshow() {
  const [current, setCurrent] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const previousRef = useRef<number | null>(null);

  const goTo = useCallback((nextIndex: number) => {
    setCurrent((cur) => {
      if (nextIndex === cur) return cur;
      previousRef.current = cur;
      return nextIndex;
    });
  }, []);

  const next = useCallback(() => {
    setCurrent((cur) => {
      previousRef.current = cur;
      return (cur + 1) % slides.length;
    });
  }, []);

  const prev = useCallback(() => {
    setCurrent((cur) => {
      previousRef.current = cur;
      return (cur - 1 + slides.length) % slides.length;
    });
  }, []);

  useEffect(() => {
    if (isPaused) return;
    const timer = setInterval(next, 4000);
    return () => clearInterval(timer);
  }, [next, isPaused]);

  // Only the outgoing and incoming frames stay mounted, so the page loads two
  // images instead of all eleven.
  const visible = new Set([current, previousRef.current].filter((i): i is number => i !== null));

  return (
    <section className="bg-gradient-to-b from-muted/30 to-background py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto mb-12 max-w-2xl text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-primary">Meet the herd</p>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            Every cow has a story
          </h2>
          <p className="mt-4 text-lg text-muted-foreground text-pretty">
            From individual health records to herd-wide insights — DairiQ helps you know your animals better.
          </p>
        </div>

        <div
          className="group relative mx-auto max-w-5xl overflow-hidden rounded-3xl shadow-2xl"
          onMouseEnter={() => setIsPaused(true)}
          onMouseLeave={() => setIsPaused(false)}
        >
          <div className="relative h-[300px] sm:h-[450px] lg:h-[520px]">
            {slides.map((slide, i) => {
              if (!visible.has(i)) return null;
              return (
                <div
                  key={i}
                  className="absolute inset-0 transition-opacity duration-700"
                  style={{ opacity: i === current ? 1 : 0 }}
                >
                  <img
                    src={slide.url}
                    alt={slide.alt}
                    loading={i === 0 ? 'eager' : 'lazy'}
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
                  <div className="absolute bottom-0 left-0 right-0 p-6 sm:p-10">
                    <div
                      className="max-w-xl transition-all duration-700"
                      style={{
                        opacity: i === current ? 1 : 0,
                        transform: i === current ? 'translateY(0)' : 'translateY(20px)',
                      }}
                    >
                      <p className="font-display text-xl font-bold text-white sm:text-2xl">{slide.caption}</p>
                      <p className="mt-1.5 text-sm text-white/80 sm:text-base">{slide.sub}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <button
            onClick={prev}
            className="absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/30 text-white opacity-0 backdrop-blur-sm transition-all hover:bg-black/50 focus:opacity-100 group-hover:opacity-100 sm:left-5 sm:h-12 sm:w-12"
            aria-label="Previous slide"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            onClick={next}
            className="absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/30 text-white opacity-0 backdrop-blur-sm transition-all hover:bg-black/50 focus:opacity-100 group-hover:opacity-100 sm:right-5 sm:h-12 sm:w-12"
            aria-label="Next slide"
          >
            <ChevronRight className="h-5 w-5" />
          </button>

          <div className="absolute right-4 top-4 flex gap-1.5">
            {slides.map((_, i) => (
              <button
                key={i}
                onClick={() => goTo(i)}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  i === current ? 'w-6 bg-white' : 'w-1.5 bg-white/40 hover:bg-white/60'
                }`}
                aria-label={`Go to slide ${i + 1}`}
              />
            ))}
          </div>

          <div className="absolute left-4 top-4 rounded-full bg-black/30 px-3 py-1 text-xs font-medium text-white backdrop-blur-sm">
            {current + 1} / {slides.length}
          </div>
        </div>
      </div>
    </section>
  );
}
