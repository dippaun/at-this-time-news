'use client';
import React, { useCallback } from 'react';
import { motion, type HTMLMotionProps } from 'framer-motion';
import { cn } from '@/lib/utils';

type Props = HTMLMotionProps<'div'> & {
  interactive?: boolean;
  children: React.ReactNode;
};

/** 2027 Bento Glass card with pointer-tracking specular sheen and smooth lift. */
export function GlassCard({ interactive = true, className, children, onMouseMove, ...rest }: Props) {
  const handleMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (interactive) {
        const rect = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
        e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
      }
      onMouseMove?.(e);
    },
    [interactive, onMouseMove],
  );

  return (
    <motion.div
      onMouseMove={handleMove}
      className={cn(interactive ? 'k-glass-card' : 'k-glass', 'rounded-[22px]', className)}
      {...rest}
    >
      {children}
    </motion.div>
  );
}
