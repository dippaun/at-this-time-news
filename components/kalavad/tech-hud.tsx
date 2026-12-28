'use client';
/* eslint-disable @next/next/no-img-element */
import React from 'react';
import { motion } from 'framer-motion';
import { BASE } from '@/lib/site';
import { cn } from '@/lib/utils';

export const ATM_LOGO_URL = `${BASE}/brand/atm-logo.png`;

/** Official AT THIS TIME MEDIA logo framed in a glowing frosted-glass emblem pill. */
export function AtmLogoMark({
  compact = false,
  stacked = false,
  tag = 'KALAVAD',
  className,
}: {
  compact?: boolean;
  stacked?: boolean;
  tag?: string;
  className?: string;
}) {
  return (
    <div className={cn(stacked ? 'flex w-full flex-col gap-2' : 'flex min-w-0 items-center gap-2', className)}>
      <div
        className={cn(
          'k-holo-border relative flex items-center justify-center rounded-xl bg-slate-950/90 shadow-lg shadow-violet-500/20',
          stacked ? 'w-full px-3 py-2' : compact ? 'shrink-0 px-2 py-1.5' : 'shrink-0 px-2.5 py-1.5',
        )}
      >
        <img
          src={ATM_LOGO_URL}
          alt="AT THIS TIME MEDIA"
          className={cn(
            'w-auto object-contain drop-shadow-[0_2px_10px_rgba(255,255,255,0.25)]',
            stacked ? 'h-6 max-w-full' : compact ? 'h-4 sm:h-5' : 'h-5 sm:h-6',
          )}
        />
      </div>
      {!stacked ? (
        <span className="shrink-0 rounded-md bg-violet-500/25 px-1.5 py-0.5 text-[9.5px] font-extrabold uppercase tracking-[0.12em] text-violet-100 ring-1 ring-violet-400/40 shadow-[0_0_14px_rgba(139,92,246,0.35)]">
          {tag}
        </span>
      ) : null}
    </div>
  );
}

/** Animated 4-bar live broadcast audio/signal equalizer. */
export function LiveEqualizer({ color = 'bg-cyan-400', className }: { color?: string; className?: string }) {
  return (
    <span className={cn('inline-flex h-3 items-end gap-[2px]', className)} aria-hidden="true">
      <span className={cn('k-eq-bar w-[2.5px] rounded-full', color)} style={{ height: '100%', animationDelay: '0ms' }} />
      <span className={cn('k-eq-bar w-[2.5px] rounded-full', color)} style={{ height: '75%', animationDelay: '180ms' }} />
      <span className={cn('k-eq-bar w-[2.5px] rounded-full', color)} style={{ height: '95%', animationDelay: '340ms' }} />
      <span className={cn('k-eq-bar w-[2.5px] rounded-full', color)} style={{ height: '65%', animationDelay: '520ms' }} />
    </span>
  );
}

/** Futuristic Live Kalavad Broadcast Radar / Satellite Pulse HUD widget. */
export function KalavadRadarWidget({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'k-glass relative inline-flex items-center gap-3 overflow-hidden rounded-2xl px-3.5 py-2 text-left',
        className,
      )}
    >
      {/* Subtle HUD corner brackets */}
      <span className="pointer-events-none absolute left-1.5 top-1.5 size-2 border-l border-t border-cyan-400/60" />
      <span className="pointer-events-none absolute right-1.5 top-1.5 size-2 border-r border-t border-cyan-400/60" />
      <span className="pointer-events-none absolute bottom-1.5 left-1.5 size-2 border-b border-l border-cyan-400/60" />
      <span className="pointer-events-none absolute bottom-1.5 right-1.5 size-2 border-b border-r border-cyan-400/60" />

      {/* Concentric Radar Sweep */}
      <div className="relative flex size-9 shrink-0 items-center justify-center rounded-full border border-cyan-400/35 bg-cyan-950/40">
        <span className="absolute inset-1.5 rounded-full border border-cyan-400/25" />
        <span className="k-radar-beam absolute inset-0 rounded-full" />
        <span className="relative z-10 flex size-2">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-80" />
          <span className="relative inline-flex size-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
        </span>
      </div>

      <div className="min-w-0">
        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-cyan-300">
          <span>KALAVAD SAT-FEED</span>
          <LiveEqualizer color="bg-emerald-400" className="h-2.5" />
        </div>
        <div className="mt-0.5 font-mono text-[11px] font-semibold tracking-tight text-slate-200">
          22.21°N · 70.38°E · LIVE
        </div>
      </div>
    </div>
  );
}

/** Tasteful 3D-styled floating glass orbital rings & wireframe globe accent behind hero/pulse area. */
export function FloatingTechOrbital({ className }: { className?: string }) {
  return (
    <div
      className={cn('pointer-events-none absolute select-none opacity-45', className)}
      style={{ perspective: '800px' }}
      aria-hidden="true"
    >
      <div className="relative size-44 sm:size-56">
        {/* Core wireframe globe SVG */}
        <svg viewBox="0 0 160 160" className="size-full text-cyan-300/35" fill="none">
          <circle cx="80" cy="80" r="56" stroke="currentColor" strokeWidth="0.9" strokeDasharray="3 4" />
          <ellipse cx="80" cy="80" rx="56" ry="22" stroke="currentColor" strokeWidth="0.8" />
          <ellipse cx="80" cy="80" rx="22" ry="56" stroke="currentColor" strokeWidth="0.8" />
          <line x1="24" y1="80" x2="136" y2="80" stroke="currentColor" strokeWidth="0.6" opacity="0.6" />
          <line x1="80" y1="24" x2="80" y2="136" stroke="currentColor" strokeWidth="0.6" opacity="0.6" />
          <circle cx="80" cy="80" r="4" fill="#22d3ee" opacity="0.8" />
        </svg>
        {/* 3D Rotating Glass Orbital Rings */}
        <div className="k-orbit-ring-a absolute inset-1 rounded-full border border-violet-400/45 shadow-[0_0_24px_rgba(139,92,246,0.3)]" />
        <div className="k-orbit-ring-b absolute inset-4 rounded-full border border-cyan-300/40 shadow-[0_0_18px_rgba(34,211,238,0.25)]" />
      </div>
    </div>
  );
}

/** Interactive SVG Sparkline with animated glowing path draw + pulsing live endpoint dot. */
export function AnimatedSparkline({
  color,
  points,
  endX = 100,
  endY = 5,
}: {
  color: string;
  points: string;
  endX?: number;
  endY?: number;
}) {
  const gradId = `sp-${color.replace('#', '')}`;
  return (
    <svg viewBox="0 0 106 30" className="h-6 w-16 shrink-0 overflow-visible sm:h-7 sm:w-20" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.45" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${points} L100,28 L0,28 Z`} fill={`url(#${gradId})`} />
      <motion.path
        d={points}
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0, opacity: 0.4 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 1.15, ease: [0.22, 1, 0.36, 1] }}
      />
      <circle cx={endX} cy={endY} r="5" fill={color} opacity="0.25" className="animate-ping" />
      <circle cx={endX} cy={endY} r="2.6" fill={color} />
    </svg>
  );
}
