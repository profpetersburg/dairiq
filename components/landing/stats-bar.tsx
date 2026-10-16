'use client';

import { useEffect, useState } from 'react';
import { Users, Building2, Globe, Beef } from 'lucide-react';

const stats = [
  { icon: Building2, label: 'Farms Connected', value: 2400, suffix: '+' },
  { icon: Users, label: 'Active Users', value: 8500, suffix: '+' },
  { icon: Beef, label: 'Animals Tracked', value: 120000, suffix: '+' },
  { icon: Globe, label: 'Countries', value: 18, suffix: '' },
];

export function StatsBar() {
  const [animated, setAnimated] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && setVisible(true),
      { threshold: 0.3 },
    );
    const el = document.getElementById('stats-bar');
    if (el) observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => setAnimated(true), 100);
    return () => clearTimeout(timer);
  }, [visible]);

  return (
    <section id="stats-bar" className="py-16 lg:py-20 bg-gradient-to-b from-background to-muted/30">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-10">
          <p className="text-sm font-semibold text-primary tracking-wide uppercase">Trusted by farmers</p>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight sm:text-4xl text-balance">
            A growing community of dairy farms
          </h2>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 lg:gap-6">
          {stats.map((stat, i) => {
            const Icon = stat.icon;
            return (
              <div
                key={stat.label}
                className="relative rounded-2xl border border-border bg-card p-6 text-center transition-all duration-500 hover:shadow-lg hover:-translate-y-1"
                style={{
                  opacity: visible ? 1 : 0,
                  transform: visible ? 'translateY(0)' : 'translateY(20px)',
                  transition: `opacity 0.6s ease ${i * 0.1}s, transform 0.6s ease ${i * 0.1}s`,
                }}
              >
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary mb-3">
                  <Icon className="h-6 w-6" />
                </div>
                <p className="font-display text-3xl sm:text-4xl font-bold tabular-nums">
                  {animated ? <CountUp end={stat.value} /> : '0'}
                  {stat.suffix}
                </p>
                <p className="mt-1 text-sm text-muted-foreground font-medium">{stat.label}</p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function CountUp({ end }: { end: number }) {
  const [count, setCount] = useState(0);
  const duration = 2000;

  useEffect(() => {
    let frame: number;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setCount(Math.floor(eased * end));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [end]);

  return <>{count.toLocaleString()}</>;
}
