import { cn } from '@/lib/utils';
import { ChristmasHat } from './christmas-hat';

interface LogoProps {
  className?: string;
  markClassName?: string;
  wordmarkClassName?: string;
  showWordmark?: boolean;
}

export function LogoMark({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground font-bold text-lg shadow-md ring-1 ring-inset ring-white/15 transition-transform duration-300 group-hover:scale-105',
        className
      )}
    >
      <span className="relative inline-flex font-display leading-none">Q<ChristmasHat /></span>
      <span className="pointer-events-none absolute inset-0 rounded-xl bg-gradient-to-br from-white/25 via-transparent to-black/10" />
    </div>
  );
}

export function Logo({
  className,
  markClassName,
  wordmarkClassName,
  showWordmark = true,
}: LogoProps) {
  return (
    <span className={cn('flex items-center gap-2', className)}>
      <LogoMark className={markClassName} />
      {showWordmark && (
        <span className={cn('font-display text-xl font-bold tracking-tight', wordmarkClassName)}>
          Dairi<span className="text-primary">Q</span>
        </span>
      )}
    </span>
  );
}
