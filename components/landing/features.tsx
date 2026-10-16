'use client';

import { Beef, Milk, Heart, Stethoscope, Wheat, Calculator, Bot, WifiOff } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { features } from '@/lib/demo-data';

const iconMap: Record<string, React.ElementType> = {
  Beef, Milk, Heart, Stethoscope, Wheat, Calculator, Bot, WifiOff,
};

export function Features() {
  return (
    <section id="features" className="py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center mb-14">
          <p className="text-sm font-semibold text-primary tracking-wide uppercase">Everything in one place</p>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight sm:text-4xl text-balance">
            Your farm's operating system
          </h2>
          <p className="mt-4 text-lg text-muted-foreground text-pretty">
            From herd management to AI-powered insights — DairiQ connects every part of your dairy operation.
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {features.map((feature, i) => {
            const Icon = iconMap[feature.icon];
            return (
              <Card
                key={feature.title}
                className="group p-6 hover:shadow-lg transition-all duration-300 hover:-translate-y-1 animate-fade-up"
                style={{ animationDelay: `${i * 0.05}s` }}
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                  <Icon className="h-6 w-6" />
                </div>
                <h3 className="mt-4 font-display text-lg font-semibold">{feature.title}</h3>
                <p className="mt-2 text-sm text-muted-foreground leading-relaxed">{feature.description}</p>
              </Card>
            );
          })}
        </div>
      </div>
    </section>
  );
}
