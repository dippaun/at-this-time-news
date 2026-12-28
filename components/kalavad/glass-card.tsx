'use client';
import React, { useCallback } from 'react';
import { motion, type HTMLMotionProps } from 'framer-motion';
import { cn } from '@/lib/utils';

type Props = HTMLMotionProps<'div'> & {
  interactive?: boolean;
  tilt?: boolean;
  holo?: boolean;
  sweep?: boolean;
  children: React.ReactNode;
};

/** 2027 Liquid Glass card with pointer-tracking specular sheen, 3D perspective tilt, holographic edge, and tactile spring press. */
export function GlassCard({
  interactive = true,
  tilt = true,
  holo = false,
  sweep = false,
  className,
  children,
  onMouseMove,
  onMouseLeave,
  ...rest
}: Props) {
  const handleMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (interactive) {
        const rect = e.currentTarget.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        e.currentTarget.style.setProperty('--mx', `${x}px`);
        e.currentTarget.style.setProperty('--my', `${y}px`);
        if (tilt && rect.width > 0 && rect.height > 0) {
          const nx = x / rect.width - 0.5;
          const ny = y / rect.height - 0.5;
          e.currentTarget.style.setProperty('--rx', `${(-ny * 4.5).toFixed(2)}deg`);
          e.currentTarget.style.setProperty('--ry', `${(nx * 4.5).toFixed(2)}deg`);
        }
      }
      onMouseMove?.(e);
    },
    [interactive, tilt, onMouseMove],
  );

  const handleLeave = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (interactive && tilt) {
        e.currentTarget.style.setProperty('--rx', '0deg');
        e.currentTarget.style.setProperty('--ry', '0deg');
      }
      onMouseLeave?.(e);
    },
    [interactive, tilt, onMouseLeave],
  );

  return (
    <motion.div
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      whileTap={interactive ? { scale: 0.985 } : undefined}
      className={cn(
        interactive ? 'k-glass-card' : 'k-glass',
        holo && 'k-holo-border',
        sweep && 'k-glass-sweep',
        'rounded-[22px]',
        className,
      )}
      {...rest}
    >
      {children}
    </motion.div>
  );
}
