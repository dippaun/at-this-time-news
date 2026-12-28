'use client';
/* eslint-disable @next/next/no-img-element */
import React, { useMemo, useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { AnimatePresence, LayoutGroup, motion, type PanInfo } from 'framer-motion';
import {
  Home,
  Film,
  Play,
  Sprout,
  MapPin,
  Building2,
  ShieldAlert,
  Sparkles,
  Search,
  X,
  Clock,
  BadgeCheck,
  ArrowUpRight,
  ArrowUp,
  Radio,
  Download,
  Share2,
  Layers,
  Newspaper,
  Compass,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { GlassCard } from './glass-card';
import {
  AtmLogoMark,
  KalavadRadarWidget,
  FloatingTechOrbital,
  LiveEqualizer,
  AnimatedSparkline,
} from './tech-hud';
import { KalavadPlayer, playableFromUrls } from './video';
import { KalavadPublishedVideos } from './video-feed';
import { cn } from '@/lib/utils';

export type PortalStory = {
  id: number;
  title: string;
  summary: string;
  image_url: string | null;
  focus?: string | null;
  section: string;
  sectionGu: string;
  place: string;
  villages: { en: string; gu: string }[];
  published_at: number;
  timeAgo: string;
  fmtTime: string;
  status?: string | null;
  img_src?: string | null;
  yt?: string | null;
  mp4?: string | null;
  post_id?: number | null;
  postUrl?: string | null;
  s4Url?: string | null;
  reelUrl?: string | null;
  downloadUrl?: string | null;
  hasSlide2?: boolean;
};

export type PortalReel = {
  tag: string;
  url: string;
  poster: string;
  story_ids: number[];
  title: string;
  timeAgo: string;
};

export type PortalMandi = {
  date: string;
  unit: string;
  source: string;
  sourceUrl?: string | null;
  rows: { commodity: string; min: number; max: number }[];
} | null;

export type PortalProps = {
  stories: PortalStory[];
  videos: PortalStory[];
  reels: PortalReel[];
  villages: { en: string; gu: string }[];
  mandi: PortalMandi;
  brand: { brandName: string; brandTag: string; logoUrl?: string | null; handle: string };
  now: string;
};

type TabId = 'all' | 'reels' | 'video' | 'mandi' | 'krushi' | 'gaam' | 'civic' | 'crime' | 'events';
type ModalSlide = 'story' | 's1' | 's2';

const EASE = [0.22, 1, 0.36, 1] as const;

const SECTION_TONE: Record<string, string> = {
  krushi: 'k-neon-emerald',
  gaam: 'k-neon-violet',
  civic: 'k-neon-cyan',
  crime: 'k-neon-rose',
  events: 'k-neon-magenta',
  general: 'k-neon-violet',
};

const fmtNum = (n: number) => Math.round(n).toLocaleString('en-IN');
const isVerified = (s: { status?: string | null }) => s.status === 'approved' || s.status === 'published';

function StoryThumb({ src, alt, className }: { src?: string | null; alt: string; className?: string }) {
  if (!src) {
    return (
      <div className={cn('relative flex items-center justify-center overflow-hidden bg-gradient-to-br from-violet-950/80 via-slate-900 to-cyan-950/70', className)}>
        <div className="gu text-center">
          <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-cyan-300/70">AT THIS TIME</div>
          <div className="mt-1 text-lg font-extrabold text-white/85">કાલાવડ સમાચાર</div>
        </div>
      </div>
    );
  }
  return (
    <div className={cn('relative overflow-hidden k-photo-pill', className)}>
      <img
        src={src}
        alt={alt}
        loading="lazy"
        className="size-full object-cover transition duration-700 group-hover:scale-[1.04]"
      />
    </div>
  );
}

function VerifiedPill() {
  return (
    <span data-verified="1" className="gu k-neon-emerald inline-flex items-center gap-1 rounded-full bg-slate-950/75 px-2 py-0.5 text-[11px] font-bold backdrop-blur-md">
      <BadgeCheck className="size-3" />
      ચકાસેલ
    </span>
  );
}

export function KalavadBentoPortal({ stories, videos, reels, villages, mandi, brand, now }: PortalProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<TabId>('all');
  const [query, setQuery] = useState('');
  const [villageFilter, setVillageFilter] = useState<string | null>(null);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [activeStory, setActiveStory] = useState<PortalStory | null>(null);
  const [modalSlide, setModalSlide] = useState<ModalSlide>('story');
  const [activeReel, setActiveReel] = useState<PortalReel | null>(null);
  const [showBackTop, setShowBackTop] = useState(false);

  // Sync URL hash (#krushi, #reels, #video, #mandi, etc.) on load
  useEffect(() => {
    const syncHash = () => {
      const h = (window.location.hash || '').replace('#', '') as TabId;
      const valid: TabId[] = ['all', 'reels', 'video', 'mandi', 'krushi', 'gaam', 'civic', 'crime', 'events'];
      if (valid.includes(h)) setTab(h);
    };
    syncHash();
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  }, []);

  // Scroll listener for floating Back-to-Top glass pill
  useEffect(() => {
    const onScroll = () => setShowBackTop(window.scrollY > 360);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Smooth 60fps desktop pointer parallax for background orbs & cyber-grid
  useEffect(() => {
    if (typeof window === 'undefined' || window.matchMedia('(pointer: coarse)').matches) return;
    let raf = 0;
    const onMove = (e: MouseEvent) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (!rootRef.current) return;
        const nx = (e.clientX / window.innerWidth - 0.5) * -22;
        const ny = (e.clientY / window.innerHeight - 0.5) * -18;
        rootRef.current.style.setProperty('--px', `${nx.toFixed(1)}px`);
        rootRef.current.style.setProperty('--py', `${ny.toFixed(1)}px`);
      });
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    return () => {
      window.removeEventListener('mousemove', onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  // Close modals on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveStory(null);
        setActiveReel(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const switchTab = (next: TabId) => {
    setTab(next);
    setVillageFilter(null);
    if (typeof window !== 'undefined') {
      const url = next === 'all' ? window.location.pathname : `${window.location.pathname}#${next}`;
      window.history.replaceState(null, '', url);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const openStoryModal = (s: PortalStory, initial: ModalSlide = 'story') => {
    setModalSlide(initial);
    setActiveStory(s);
  };

  // Available slides for activeStory (supports touch swipe left/right!)
  const availableSlides = useMemo<ModalSlide[]>(() => {
    if (!activeStory) return ['story'];
    const arr: ModalSlide[] = ['story'];
    if (activeStory.postUrl) arr.push('s1');
    if (activeStory.hasSlide2 && activeStory.s4Url) arr.push('s2');
    return arr;
  }, [activeStory]);

  const stepModalSlide = (dir: 1 | -1) => {
    if (availableSlides.length <= 1) return;
    const idx = availableSlides.indexOf(modalSlide);
    const nextIdx = (idx + dir + availableSlides.length) % availableSlides.length;
    setModalSlide(availableSlides[nextIdx]);
  };

  const handleSlideSwipe = (_e: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (Math.abs(info.offset.x) > 55) {
      stepModalSlide(info.offset.x < 0 ? 1 : -1);
    }
  };

  const handleModalDragDown = (_e: MouseEvent | TouchEvent | PointerEvent, info: PanInfo, onClose: () => void) => {
    if (info.offset.y > 90 || info.velocity.y > 500) onClose();
  };

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: stories.length, reels: reels.length, video: videos.length };
    for (const s of stories) map[s.section] = (map[s.section] || 0) + 1;
    return map;
  }, [stories, reels, videos]);

  const filteredStories = useMemo(() => {
    const q = query.trim().toLowerCase();
    return stories.filter((s) => {
      if (tab !== 'all' && tab !== 'reels' && tab !== 'video' && tab !== 'mandi' && s.section !== tab) return false;
      if (villageFilter && !s.villages.some((v) => v.gu === villageFilter) && s.place !== villageFilter) return false;
      if (q) {
        const hay = `${s.title} ${s.summary} ${s.place} ${s.sectionGu}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [stories, tab, query, villageFilter]);

  const lead = useMemo(
    () => filteredStories.find((s) => !s.yt && (!s.img_src || s.img_src === 'publisher')) || filteredStories[0] || null,
    [filteredStories],
  );
  const sidePulse = useMemo(() => filteredStories.filter((s) => s.id !== lead?.id).slice(0, 4), [filteredStories, lead]);
  const feedStories = useMemo(() => {
    if (tab !== 'all' || query.trim() || villageFilter) return filteredStories;
    const used = new Set([lead?.id, ...sidePulse.map((x) => x.id)]);
    return filteredStories.filter((s) => !used.has(s.id));
  }, [filteredStories, tab, query, villageFilter, lead, sidePulse]);

  const overviewNav: { id: TabId; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'all', label: 'તમામ સમાચાર', icon: <Home className="size-4" />, badge: counts.all },
    { id: 'reels', label: 'કાલાવડ રીલ્સ', icon: <Film className="size-4" />, badge: counts.reels },
    { id: 'video', label: 'વિડિયો સમાચાર', icon: <Play className="size-4" />, badge: counts.video },
    { id: 'mandi', label: 'APMC બજાર ભાવ', icon: <Sprout className="size-4" /> },
  ];

  const sectionNav: { id: TabId; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'krushi', label: 'કૃષિ / મંડી', icon: <Sprout className="size-4" />, badge: counts.krushi || 0 },
    { id: 'gaam', label: 'ગામડાં', icon: <MapPin className="size-4" />, badge: counts.gaam || 0 },
    { id: 'civic', label: 'નગરપાલિકા', icon: <Building2 className="size-4" />, badge: counts.civic || 0 },
    { id: 'crime', label: 'ક્રાઇમ', icon: <ShieldAlert className="size-4" />, badge: counts.crime || 0 },
    { id: 'events', label: 'ઉત્સવ', icon: <Sparkles className="size-4" />, badge: counts.events || 0 },
  ];

  const mobileDock: { id: TabId; label: string; icon: React.ReactNode }[] = [
    { id: 'all', label: 'હોમ', icon: <Home className="size-4" /> },
    { id: 'gaam', label: 'ગામડાં', icon: <MapPin className="size-4" /> },
    { id: 'video', label: 'વિડિયો', icon: <Play className="size-4" /> },
    { id: 'reels', label: 'રીલ્સ', icon: <Film className="size-4" /> },
    { id: 'mandi', label: 'મંડી', icon: <Sprout className="size-4" /> },
  ];

  const activeTitle =
    [...overviewNav, ...sectionNav].find((n) => n.id === tab)?.label || 'કાલાવડ સમાચાર';

  const shareStory = (s: PortalStory) => {
    const url = typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname.replace(/\/kalavad\/?$/, '')}/kalavad/story/${s.id}/` : '';
    if (typeof navigator !== 'undefined' && navigator.share) {
      navigator.share({ title: s.title, text: s.summary, url }).catch(() => {});
    } else if (typeof window !== 'undefined') {
      window.open(`https://wa.me/?text=${encodeURIComponent(`${s.title}\n${url}`)}`, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div ref={rootRef} className="kalavad-glass-root" data-tab={tab}>
      {/* Perspective Cyber-Grid & Faint Scanlines */}
      <div className="k-cyber-grid" aria-hidden="true" />
      <div className="k-scanlines" aria-hidden="true" />

      {/* Fixed Drifting Ambient Orbs behind glass (with pointer parallax) */}
      <div className="k-orbs" aria-hidden="true">
        <div className="k-orb k-orb-violet" />
        <div className="k-orb k-orb-cyan" />
        <div className="k-orb k-orb-magenta" />
        <div className="k-orb k-orb-indigo" />
      </div>

      <LayoutGroup>
        <div className="relative z-10 mx-auto flex min-h-screen max-w-[1600px] flex-col lg:flex-row lg:gap-5 lg:p-5">
          {/* DESKTOP FLOATING FROSTED-GLASS SIDEBAR */}
          <aside className="hidden lg:flex lg:w-[266px] lg:shrink-0">
            <div className="k-glass sticky top-5 flex h-[calc(100vh-2.5rem)] w-full flex-col rounded-[26px] p-4">
              {/* Official AT THIS TIME MEDIA Brand Header */}
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => switchTab('all')}
                className="group flex flex-col gap-1.5 rounded-2xl p-1.5 text-left transition hover:bg-white/[0.04]"
              >
                <AtmLogoMark stacked tag={brand.brandTag || 'KALAVAD'} />
                <div className="flex items-center justify-between px-1 pt-0.5">
                  <span className="rounded-md bg-violet-500/25 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-violet-100 ring-1 ring-violet-400/40">
                    {brand.brandTag || 'KALAVAD'}
                  </span>
                  <span className="gu text-[11px] text-slate-400">કાલાવડ · જામનગર</span>
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] text-cyan-300">
                    <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" />
                    24x7
                  </span>
                </div>
              </motion.button>

              {/* Sidebar Glass Search */}
              <div className="relative mt-3">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="સમાચાર શોધો..."
                  aria-label="સમાચાર શોધો"
                  className="gu w-full rounded-xl border border-white/10 bg-white/[0.04] py-2 pl-9 pr-8 text-[13px] text-white placeholder:text-slate-400 focus:border-cyan-400/50 focus:bg-white/[0.07] focus:outline-none"
                />
                {query ? (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  >
                    <X className="size-3.5" />
                  </button>
                ) : null}
              </div>

              {/* Navigation Groups */}
              <nav className="mt-5 flex-1 space-y-5 overflow-y-auto pr-0.5" aria-label="Kalavad Navigation">
                <div>
                  <div className="mb-2 px-2.5 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Overview</div>
                  <div className="space-y-1">
                    {overviewNav.map((item) => {
                      const active = tab === item.id;
                      return (
                        <motion.button
                          key={item.id}
                          type="button"
                          whileTap={{ scale: 0.97 }}
                          onClick={() => switchTab(item.id)}
                          className={cn(
                            'relative flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13.5px] font-semibold transition',
                            active ? 'text-white' : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100',
                          )}
                        >
                          {active ? (
                            <motion.span
                              layoutId="kSidebarActive"
                              transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                              className="k-pill-active k-holo-border absolute inset-0 rounded-xl"
                            />
                          ) : null}
                          <span className="relative z-10 opacity-90">{item.icon}</span>
                          <span className="gu relative z-10 flex-1 truncate">{item.label}</span>
                          {typeof item.badge === 'number' && item.badge > 0 ? (
                            <span className={cn('relative z-10 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums', active ? 'bg-white/15 text-white' : 'bg-white/[0.06] text-slate-400')}>
                              {item.badge}
                            </span>
                          ) : null}
                        </motion.button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="mb-2 px-2.5 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Sections</div>
                  <div className="space-y-1">
                    {sectionNav.map((item) => {
                      const active = tab === item.id;
                      return (
                        <motion.button
                          key={item.id}
                          type="button"
                          whileTap={{ scale: 0.97 }}
                          onClick={() => switchTab(item.id)}
                          className={cn(
                            'relative flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13.5px] font-semibold transition',
                            active ? 'text-white' : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100',
                          )}
                        >
                          {active ? (
                            <motion.span
                              layoutId="kSidebarActive"
                              transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                              className="k-pill-active k-holo-border absolute inset-0 rounded-xl"
                            />
                          ) : null}
                          <span className="relative z-10 opacity-90">{item.icon}</span>
                          <span className="gu relative z-10 flex-1 truncate">{item.label}</span>
                          {typeof item.badge === 'number' && item.badge > 0 ? (
                            <span className={cn('relative z-10 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums', active ? 'bg-white/15 text-white' : 'bg-white/[0.06] text-slate-400')}>
                              {item.badge}
                            </span>
                          ) : null}
                        </motion.button>
                      );
                    })}
                  </div>
                </div>
              </nav>

              {/* Bottom Handle & Main Portal Link */}
              <div className="mt-4 space-y-2 border-t border-white/10 pt-3">
                <div className="flex items-center gap-2.5 rounded-xl bg-white/[0.04] px-3 py-2.5 ring-1 ring-white/10">
                  <span className="relative flex size-2.5 shrink-0">
                    <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex size-2.5 rounded-full bg-emerald-400" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-bold text-white">{brand.handle || '@at_this_time_kalavad'}</div>
                    <div className="gu text-[11px] text-slate-400">દર ૫ મિનિટે લાઇવ અપડેટ</div>
                  </div>
                  <LiveEqualizer color="bg-cyan-400" />
                </div>
                <Link
                  href="/"
                  className="gu flex items-center justify-between rounded-xl px-3 py-2 text-[12.5px] font-semibold text-slate-400 transition hover:bg-white/[0.05] hover:text-white"
                >
                  <span>મુખ્ય પોર્ટલ</span>
                  <ArrowUpRight className="size-3.5" />
                </Link>
              </div>
            </div>
          </aside>

          {/* MOBILE TOP FROSTED HEADER (< 1024px) */}
          <header className="k-glass-strong sticky top-0 z-40 border-b border-white/10 px-3.5 py-2.5 lg:hidden">
            <div className="flex items-center justify-between gap-2">
              <motion.button type="button" whileTap={{ scale: 0.96 }} onClick={() => switchTab('all')} className="text-left">
                <AtmLogoMark compact tag={brand.brandTag || 'KALAVAD'} />
              </motion.button>
              <div className="flex items-center gap-2">
                <span className="k-neon-emerald inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold">
                  <LiveEqualizer color="bg-emerald-400" className="h-2.5" />
                  LIVE
                </span>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  onClick={() => setMobileSearchOpen((v) => !v)}
                  aria-label="Search"
                  className="flex size-9 items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-slate-200"
                >
                  {mobileSearchOpen ? <X className="size-4" /> : <Search className="size-4" />}
                </motion.button>
              </div>
            </div>

            {mobileSearchOpen ? (
              <div className="mt-2.5">
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="કાલાવડ સમાચાર શોધો..."
                  className="gu w-full rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2 text-sm text-white placeholder:text-slate-400 focus:border-cyan-400/50 focus:outline-none"
                />
              </div>
            ) : null}

            {/* Mobile Horizontal Swipeable Section Pills with Spring Active Pill */}
            <div className="scrollbar-none k-scroll-fade mt-2.5 flex gap-1.5 overflow-x-auto pb-0.5 pr-4">
              {[...overviewNav, ...sectionNav].map((item) => {
                const active = tab === item.id;
                return (
                  <motion.button
                    key={item.id}
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    onClick={() => switchTab(item.id)}
                    className={cn(
                      'gu relative shrink-0 rounded-full px-3 py-1.5 text-[12px] font-semibold transition',
                      active ? 'text-white' : 'border border-white/10 bg-white/[0.04] text-slate-300',
                    )}
                  >
                    {active ? (
                      <motion.span
                        layoutId="kMobileTopActive"
                        transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                        className="k-pill-active absolute inset-0 rounded-full"
                      />
                    ) : null}
                    <span className="relative z-10">{item.label}</span>
                  </motion.button>
                );
              })}
            </div>
          </header>

          {/* MAIN CONTENT AREA */}
          <main className="relative min-w-0 flex-1 px-4 pb-28 pt-4 lg:px-2 lg:pb-12 lg:pt-1">
            {/* Subtle 3D Floating Tech Glass Orbital behind Hero/Top Area */}
            <FloatingTechOrbital className="-right-8 -top-6 hidden xl:block" />

            {/* TOP GLASS HUD BAR: Greeting, Live Broadcast Radar & Breaking Ticker */}
            <div className="relative z-10 mb-5 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="k-neon-violet gu inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-bold">
                      <MapPin className="size-3" /> કાલાવડ · જામનગર
                    </span>
                    <span className="k-neon-emerald gu inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-bold">
                      <Radio className="size-3" /> દર ૫ મિનિટે અપડેટ
                    </span>
                  </div>
                  <h1 className="gu mt-2 text-2xl font-extrabold tracking-tight text-white md:text-4xl">
                    {tab === 'all' ? (
                      <>
                        કાલાવડ <span className="bg-gradient-to-r from-violet-300 via-fuchsia-300 to-cyan-300 bg-clip-text text-transparent">સમાચાર</span>
                      </>
                    ) : (
                      activeTitle
                    )}
                  </h1>
                  <p className="gu mt-1 text-[13px] text-slate-400">
                    અપડેટ: {now} · કાલાવડ શહેર, તાલુકાના ગામડાં, માર્કેટિંગ યાર્ડ, નગરપાલિકા અને પોલીસના તાજા સમાચાર
                  </p>
                </div>

                {/* Live Broadcast Radar Satellite Pulse HUD Widget */}
                <div className="flex flex-wrap items-center gap-2.5">
                  {villageFilter ? (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      onClick={() => setVillageFilter(null)}
                      className="gu k-neon-cyan inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition hover:opacity-90"
                    >
                      <SlidersHorizontal className="size-3.5" />
                      ગામ: {villageFilter}
                      <X className="size-3.5" />
                    </motion.button>
                  ) : null}
                  <KalavadRadarWidget className="w-full sm:w-auto" />
                </div>
              </div>

              {/* Glass Breaking News Ticker with Live Audio Signal Equalizer */}
              {stories.length > 0 ? (
                <div className="k-glass k-ticker-wrap flex h-10 items-center overflow-hidden rounded-2xl">
                  <span className="gu z-10 flex h-full shrink-0 items-center gap-2 bg-gradient-to-r from-rose-500/95 via-fuchsia-600/95 to-violet-600/95 px-3.5 text-[12px] font-bold text-white shadow-lg">
                    <LiveEqualizer color="bg-white" className="h-3" />
                    તાજા
                  </span>
                  <div className="relative flex-1 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_4%,black_96%,transparent)]">
                    <div className="k-ticker-track items-center gap-10 pl-6">
                      {[...stories.slice(0, 12), ...stories.slice(0, 12)].map((t, i) => (
                        <Link
                          key={`tk-${t.id}-${i}`}
                          href={`/kalavad/story/${t.id}/`}
                          className="gu flex items-center gap-10 whitespace-nowrap text-[13px] font-medium text-slate-200 transition hover:text-cyan-300"
                        >
                          <span>{t.title}</span>
                          <span className="size-1.5 rounded-full bg-cyan-400/80" />
                        </Link>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            {/* FLUID MORPHING BENTO VIEWS */}
            <AnimatePresence mode="wait">
              <motion.div
                key={`${tab}-${villageFilter || 'none'}`}
                initial={{ opacity: 0, y: 14, scale: 0.992 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.992 }}
                transition={{ duration: 0.28, ease: EASE }}
                className="relative z-10 space-y-5"
              >
                {/* HOME OVERVIEW BENTO */}
                {tab === 'all' && (
                  <>
                    {/* Row 1: 4 Animated Liquid Glass KPI Tiles with Animated Sparklines */}
                    <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
                      {[
                        {
                          label: 'આજના સમાચાર',
                          value: stories.length,
                          sub: 'કાલાવડ તાલુકો',
                          color: '#8b5cf6',
                          points: 'M0,22 Q18,18 32,14 T64,10 T100,4',
                          endY: 4,
                          target: 'all' as TabId,
                          badge: 'LIVE',
                          tone: 'k-neon-violet',
                          eq: false,
                        },
                        {
                          label: 'કાલાવડ રીલ્સ',
                          value: reels.length,
                          sub: 'એન્કર બુલેટિન',
                          color: '#22d3ee',
                          points: 'M0,24 Q22,20 40,12 T72,14 T100,5',
                          endY: 5,
                          target: 'reels' as TabId,
                          badge: '9:16',
                          tone: 'k-neon-cyan',
                          eq: true,
                        },
                        {
                          label: 'વિડિયો સમાચાર',
                          value: videos.length,
                          sub: 'લાઇવ ક્લિપ્સ',
                          color: '#34d399',
                          points: 'M0,20 Q20,24 44,15 T76,9 T100,6',
                          endY: 6,
                          target: 'video' as TabId,
                          badge: 'HD',
                          tone: 'k-neon-emerald',
                          eq: true,
                        },
                        {
                          label: 'ગામડાં કવરેજ',
                          value: villages.length,
                          sub: 'સક્રિય ગામડાં',
                          color: '#ec4899',
                          points: 'M0,24 Q25,16 50,18 T80,10 T100,4',
                          endY: 4,
                          target: 'gaam' as TabId,
                          badge: 'તાલુકો',
                          tone: 'k-neon-magenta',
                          eq: false,
                        },
                      ].map((kpi, idx) => (
                        <GlassCard
                          key={kpi.label}
                          sweep={idx === 0 || idx === 1}
                          initial={{ opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: idx * 0.04, duration: 0.35, ease: EASE }}
                          onClick={() => switchTab(kpi.target)}
                          className="cursor-pointer p-3.5 sm:p-4"
                        >
                          <div className="relative z-10 flex items-start justify-between gap-2">
                            <span className="gu flex items-center gap-1.5 text-[12px] font-semibold text-slate-200">
                              {kpi.label}
                              {kpi.eq ? <LiveEqualizer color="bg-cyan-400" className="h-2.5" /> : null}
                            </span>
                            <span className={cn('gu shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold', kpi.tone)}>{kpi.badge}</span>
                          </div>
                          <div className="relative z-10 mt-3 flex items-end justify-between gap-1.5">
                            <div className="min-w-0">
                              <div className="text-2xl font-extrabold tabular-nums tracking-tight text-white md:text-3xl">
                                {fmtNum(kpi.value)}
                              </div>
                              <div className="gu mt-0.5 whitespace-nowrap text-[11px] text-slate-400">{kpi.sub}</div>
                            </div>
                            <AnimatedSparkline color={kpi.color} points={kpi.points} endY={kpi.endY} />
                          </div>
                        </GlassCard>
                      ))}
                    </div>

                    {/* Row 2: Asymmetric Hero Bento (8 cols Holographic Liquid-Glass Hero + 4 cols Live Pulse) */}
                    {lead ? (
                      <div className="grid gap-4 lg:grid-cols-12">
                        <GlassCard
                          holo
                          sweep
                          initial={{ opacity: 0, y: 16 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: 0.08, duration: 0.4, ease: EASE }}
                          className="group lg:col-span-8"
                        >
                          <div className="relative z-10 flex h-full flex-col">
                            <div className="relative">
                              <StoryThumb src={lead.image_url} alt={lead.title} className="aspect-[16/10] w-full sm:aspect-[16/9]" />
                              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#070915] via-[#070915]/45 to-transparent" />
                              <div className="absolute left-4 top-4 flex flex-wrap gap-2">
                                <span className={cn('gu inline-flex items-center gap-1 rounded-full k-photo-pill px-3 py-1 text-[12px] font-bold shadow-lg backdrop-blur-md', SECTION_TONE[lead.section] || 'k-neon-violet')}>
                                  <MapPin className="size-3" />
                                  {lead.place}
                                </span>
                                {isVerified(lead) ? <VerifiedPill /> : null}
                                {lead.yt || lead.mp4 ? (
                                  <span className="k-neon-cyan gu inline-flex items-center gap-1 rounded-full k-photo-pill px-2.5 py-1 text-[11px] font-bold backdrop-blur-md">
                                    <Play className="size-3 fill-current" /> વીડિયો
                                  </span>
                                ) : null}
                              </div>
                            </div>
                            <div className="flex flex-1 flex-col justify-between p-5 md:p-6">
                              <div>
                                <h2 className="gu text-balance text-xl font-extrabold leading-snug text-white md:text-3xl">
                                  <Link href={`/kalavad/story/${lead.id}/`} className="transition hover:text-cyan-300">
                                    {lead.title}
                                  </Link>
                                </h2>
                                <p className="gu mt-2.5 line-clamp-3 text-[14.5px] leading-relaxed text-slate-300 md:text-[15.5px]">
                                  {lead.summary}
                                </p>
                              </div>
                              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
                                <span className="inline-flex items-center gap-1.5 text-[12px] text-slate-400">
                                  <Clock className="size-3.5 text-cyan-300" />
                                  {lead.timeAgo}
                                </span>
                                <div className="flex flex-wrap items-center gap-2">
                                  <motion.button
                                    type="button"
                                    whileTap={{ scale: 0.95 }}
                                    onClick={() => openStoryModal(lead, 'story')}
                                    className="gu inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-500/90 via-fuchsia-500/90 to-cyan-500/90 px-3.5 py-1.5 text-[12.5px] font-bold text-white shadow-lg shadow-violet-500/25 transition hover:brightness-110"
                                  >
                                    <Layers className="size-3.5" />
                                    {lead.postUrl ? 'વાંચો / સ્લાઇડ્સ' : 'પૂરો સમાચાર'}
                                  </motion.button>
                                  <Link
                                    href={`/kalavad/story/${lead.id}/`}
                                    className="gu inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/[0.05] px-3 py-1.5 text-[12.5px] font-semibold text-slate-200 transition hover:bg-white/[0.1]"
                                  >
                                    ખોલો <ArrowUpRight className="size-3.5" />
                                  </Link>
                                </div>
                              </div>
                            </div>
                          </div>
                        </GlassCard>

                        {/* Right 4 cols: Live Kalavad Pulse + Swipeable Village Filter */}
                        <GlassCard
                          interactive={false}
                          initial={{ opacity: 0, y: 16 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: 0.12, duration: 0.4, ease: EASE }}
                          className="relative flex flex-col p-5 lg:col-span-4"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="gu flex items-center gap-2 text-[14px] font-extrabold text-white">
                              <Compass className="size-4 text-cyan-300" />
                              તાજા હેડલાઇન્સ
                            </div>
                            <span className="k-neon-emerald inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold">
                              <LiveEqualizer color="bg-emerald-400" className="h-2.5" />
                              LIVE
                            </span>
                          </div>

                          <div className="mt-4 flex-1 space-y-2.5">
                            {sidePulse.map((s) => (
                              <motion.div
                                key={s.id}
                                whileTap={{ scale: 0.985 }}
                                className="group flex gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-2.5 transition hover:border-cyan-400/30 hover:bg-white/[0.07]"
                              >
                                <button
                                  type="button"
                                  onClick={() => openStoryModal(s, 'story')}
                                  className="shrink-0 overflow-hidden rounded-xl"
                                >
                                  <StoryThumb src={s.image_url} alt={s.title} className="aspect-[4/3] w-24" />
                                </button>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span className={cn('gu rounded-full px-2 py-0.5 text-[10px] font-bold', SECTION_TONE[s.section] || 'k-neon-violet')}>
                                      {s.place}
                                    </span>
                                    <span className="text-[11px] text-slate-400">{s.timeAgo}</span>
                                  </div>
                                  <Link
                                    href={`/kalavad/story/${s.id}/`}
                                    className="gu mt-1 line-clamp-2 block text-[13.5px] font-bold leading-snug text-slate-100 transition hover:text-cyan-300"
                                  >
                                    {s.title}
                                  </Link>
                                </div>
                              </motion.div>
                            ))}
                          </div>

                          {/* Active Villages Filter */}
                          {villages.length > 0 ? (
                            <div className="mt-4 border-t border-white/10 pt-3.5">
                              <div className="gu mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                                ગામડાં ફિલ્ટર
                              </div>
                              <div className="scrollbar-none flex flex-wrap gap-1.5">
                                {villages.slice(0, 10).map((v) => (
                                  <motion.button
                                    key={v.gu}
                                    type="button"
                                    whileTap={{ scale: 0.93 }}
                                    onClick={() => setVillageFilter(villageFilter === v.gu ? null : v.gu)}
                                    className={cn(
                                      'gu rounded-full px-2.5 py-1 text-[11px] font-semibold transition',
                                      villageFilter === v.gu
                                        ? 'k-pill-active'
                                        : 'border border-white/10 bg-white/[0.04] text-slate-300 hover:border-cyan-400/40 hover:text-white',
                                    )}
                                  >
                                    {v.gu}
                                  </motion.button>
                                ))}
                              </div>
                            </div>
                          ) : null}
                        </GlassCard>
                      </div>
                    ) : (
                      <GlassCard interactive={false} className="p-8 text-center">
                        <Newspaper className="mx-auto size-8 text-violet-300/70" />
                        <div className="gu mt-3 text-lg font-bold text-white">કાલાવડના તાજા સમાચાર શોધાઈ રહ્યા છે</div>
                        <p className="gu mt-1 text-sm text-slate-400">નવા સમાચાર આવતાં જ અહીં આપોઆપ દેખાશે.</p>
                      </GlassCard>
                    )}

                    {/* Row 3: Bento News Feed Grid */}
                    {feedStories.length > 0 ? (
                      <section className="space-y-3.5">
                        <div className="flex items-center justify-between">
                          <h2 className="gu text-lg font-extrabold text-white md:text-xl">તાજા કાલાવડ સમાચાર</h2>
                          <span className="text-xs font-semibold text-slate-400">{feedStories.length} સમાચાર</span>
                        </div>
                        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                          {feedStories.slice(0, 18).map((s, idx) => (
                            <GlassCard
                              key={s.id}
                              initial={{ opacity: 0, y: 16 }}
                              whileInView={{ opacity: 1, y: 0 }}
                              viewport={{ once: true, margin: '-40px' }}
                              transition={{ delay: Math.min(idx % 3, 2) * 0.05, duration: 0.35, ease: EASE }}
                              className="group flex flex-col"
                            >
                              <div className="relative z-10 flex h-full flex-col">
                                <div className="relative">
                                  <button
                                    type="button"
                                    onClick={() => openStoryModal(s, 'story')}
                                    className="block w-full text-left"
                                  >
                                    <StoryThumb src={s.image_url} alt={s.title} className="aspect-[16/10] w-full" />
                                  </button>
                                  <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
                                    <span className={cn('gu inline-flex items-center gap-1 rounded-full k-photo-pill px-2.5 py-0.5 text-[11px] font-bold shadow-md backdrop-blur-md', SECTION_TONE[s.section] || 'k-neon-violet')}>
                                      <MapPin className="size-3" />
                                      {s.place}
                                    </span>
                                    {s.yt || s.mp4 ? (
                                      <span className="k-neon-cyan gu inline-flex items-center gap-1 rounded-full k-photo-pill px-2 py-0.5 text-[11px] font-bold backdrop-blur-md">
                                        <Play className="size-3 fill-current" /> વીડિયો
                                      </span>
                                    ) : null}
                                  </div>
                                </div>
                                <div className="flex flex-1 flex-col p-4">
                                  <div className="mb-1.5 flex items-center gap-1.5">
                                    <span className="gu text-[11px] font-semibold text-violet-300/90">{s.sectionGu}</span>
                                    {isVerified(s) ? <VerifiedPill /> : null}
                                    {s.img_src && s.img_src !== 'publisher' ? (
                                      <span className="gu ml-auto rounded-full border border-white/10 bg-white/[0.05] px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                                        AI ચિત્ર
                                      </span>
                                    ) : null}
                                  </div>
                                  <h3 className="gu line-clamp-3 text-[16px] font-bold leading-snug text-white transition group-hover:text-cyan-200">
                                    <Link href={`/kalavad/story/${s.id}/`}>{s.title}</Link>
                                  </h3>
                                  <p className="gu mt-2 line-clamp-2 text-[13.5px] leading-relaxed text-slate-400">{s.summary}</p>
                                  <div className="mt-auto flex items-center justify-between gap-2 pt-3.5 text-[12px] text-slate-400">
                                    <span className="inline-flex items-center gap-1">
                                      <Clock className="size-3 text-slate-400" />
                                      {s.timeAgo}
                                    </span>
                                    <div className="flex items-center gap-1.5">
                                      <motion.button
                                        type="button"
                                        whileTap={{ scale: 0.93 }}
                                        onClick={() => openStoryModal(s, 'story')}
                                        className="gu rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[11.5px] font-semibold text-slate-200 transition hover:border-violet-400/50 hover:bg-violet-500/20 hover:text-white"
                                      >
                                        વાંચો
                                      </motion.button>
                                      <Link
                                        href={`/kalavad/story/${s.id}/`}
                                        aria-label={s.title}
                                        className="inline-flex size-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 transition hover:bg-white/[0.12] hover:text-white"
                                      >
                                        <ArrowUpRight className="size-3.5" />
                                      </Link>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </GlassCard>
                          ))}
                        </div>
                      </section>
                    ) : null}

                    {/* Row 4: Latest Reels Vertical Glass Row */}
                    <section id="reels" className="space-y-3.5 pt-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="k-neon-magenta inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider">
                            <LiveEqualizer color="bg-pink-400" className="h-2.5" />
                            Reels
                          </span>
                          <h2 className="gu mt-1.5 text-lg font-extrabold text-white md:text-xl">કાલાવડ રીલ્સ — એન્કર બુલેટિન</h2>
                        </div>
                        {reels.length > 0 ? (
                          <button type="button" onClick={() => switchTab('reels')} className="gu text-xs font-bold text-cyan-300 hover:underline">
                            બધા રીલ્સ →
                          </button>
                        ) : null}
                      </div>
                      {reels.length > 0 ? (
                        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                          {reels.slice(0, 4).map((r) => (
                            <GlassCard key={r.tag} className="overflow-hidden">
                              <div className="relative z-10">
                                <video
                                  controls
                                  playsInline
                                  preload="none"
                                  poster={r.poster || undefined}
                                  src={r.url}
                                  className="aspect-[9/16] w-full bg-black object-cover"
                                />
                                <div className="gu flex items-center justify-between gap-2 p-3.5 text-[13px]">
                                  <div className="min-w-0">
                                    <div className="truncate font-bold text-white">{r.title}</div>
                                    <div className="text-[11.5px] text-slate-400">
                                      {r.story_ids.length} સમાચાર · {r.timeAgo}
                                    </div>
                                  </div>
                                  <motion.button
                                    type="button"
                                    whileTap={{ scale: 0.93 }}
                                    onClick={() => setActiveReel(r)}
                                    className="k-neon-violet shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-bold"
                                  >
                                    થિયેટર
                                  </motion.button>
                                </div>
                              </div>
                            </GlassCard>
                          ))}
                        </div>
                      ) : (
                        <GlassCard interactive={false} className="p-6 text-center">
                          <Film className="mx-auto size-7 text-fuchsia-300/80" />
                          <div className="gu mt-2 font-bold text-white">રીલ્સ ટૂંક સમયમાં</div>
                          <p className="gu mt-1 text-xs text-slate-400">દર ૪–૫ નવા સમાચારનું એક એન્કર બુલેટિન રીલ આપોઆપ બનશે અને અહીં દેખાશે.</p>
                        </GlassCard>
                      )}
                    </section>

                    {/* Row 5: Videos + Live Supabase Published Videos */}
                    <section id="video" className="space-y-3.5 pt-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="k-neon-cyan inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider">
                            <LiveEqualizer color="bg-cyan-400" className="h-2.5" />
                            Video
                          </span>
                          <h2 className="gu mt-1.5 text-lg font-extrabold text-white md:text-xl">કાલાવડ વિડિયો સમાચાર</h2>
                        </div>
                      </div>
                      {videos.length > 0 ? (
                        <div className="grid gap-4 sm:grid-cols-2">
                          {videos.slice(0, 4).map((v) => {
                            const play = playableFromUrls(v.mp4 || (v.yt ? `https://youtube.com/watch?v=${v.yt}` : null), v.mp4 ? 'mp4' : 'youtube', v.image_url, v.title);
                            return (
                              <GlassCard key={v.id} className="overflow-hidden">
                                <div className="relative z-10">
                                  {play ? <KalavadPlayer play={play} className="rounded-none border-0" /> : null}
                                  <div className="p-4">
                                    <div className="mb-1.5 flex items-center gap-2">
                                      <span className="k-neon-cyan gu rounded-full px-2.5 py-0.5 text-[11px] font-bold">{v.place}</span>
                                      <span className="text-[11px] text-slate-400">{v.timeAgo}</span>
                                    </div>
                                    <Link href={`/kalavad/story/${v.id}/`} className="gu block text-[16px] font-bold text-white hover:text-cyan-300">
                                      {v.title}
                                    </Link>
                                  </div>
                                </div>
                              </GlassCard>
                            );
                          })}
                        </div>
                      ) : null}
                      {/* Direct Supabase RPC live video feed */}
                      <KalavadPublishedVideos />
                    </section>

                    {/* Row 6: APMC Mandi + Instagram Drafts Bento */}
                    <div className="grid gap-4 pt-2 lg:grid-cols-12">
                      {/* APMC Mandi Table */}
                      <GlassCard id="mandi" interactive={false} className="overflow-hidden lg:col-span-5">
                        <div className="border-b border-white/10 bg-gradient-to-r from-emerald-500/20 via-cyan-500/10 to-transparent p-5">
                          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em] text-emerald-300">
                            <Sprout className="size-3.5" /> APMC બજાર ભાવ
                          </div>
                          <div className="gu mt-1 text-xl font-extrabold text-white">કાલાવડ માર્કેટિંગ યાર્ડ</div>
                          <div className="gu mt-0.5 text-[12px] text-slate-300">
                            {mandi ? `${mandi.date.split('-').reverse().join('/')} · ₹ / ${mandi.unit}` : 'સત્તાવાર ભાવ ઉપલબ્ધ નથી'}
                          </div>
                        </div>
                        {mandi ? (
                          <table className="w-full text-sm">
                            <thead>
                              <tr className="border-b border-white/10 text-[11px] uppercase tracking-wide text-slate-400">
                                <th className="gu px-5 py-2.5 text-left font-medium">જણસી</th>
                                <th className="gu px-2 py-2.5 text-right font-medium">નીચો</th>
                                <th className="gu px-5 py-2.5 text-right font-medium">ઊંચો</th>
                              </tr>
                            </thead>
                            <tbody>
                              {mandi.rows.slice(0, 10).map((x) => (
                                <tr key={x.commodity} className="border-b border-white/[0.06] last:border-0 hover:bg-white/[0.04]">
                                  <td className="gu px-5 py-2.5 font-semibold text-white">{x.commodity}</td>
                                  <td className="px-2 py-2.5 text-right tabular-nums text-slate-400">{fmtNum(x.min)}</td>
                                  <td className="px-5 py-2.5 text-right font-bold tabular-nums text-emerald-300">{fmtNum(x.max)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : (
                          <div className="gu p-5 text-[13.5px] leading-relaxed text-slate-300">
                            કાલાવડ યાર્ડના તાજા સત્તાવાર ભાવ હાલ પ્રકાશિત થયા નથી, તેથી અહીં કોઈ ભાવ બતાવવામાં આવતા નથી. ભાવ આવતા જ આપોઆપ દેખાશે.
                          </div>
                        )}
                        <div className="border-t border-white/10 bg-white/[0.02] px-5 py-3 text-[11px] text-slate-400">
                          {mandi ? (
                            <>
                              <span className="gu">ભાવ ₹ / {mandi.unit} (ક્વિન્ટલ ભાવ ÷ ૫)</span> · Source:{' '}
                              {mandi.sourceUrl ? (
                                <a href={mandi.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-cyan-300 underline underline-offset-2">
                                  {mandi.source}
                                </a>
                              ) : (
                                mandi.source
                              )}
                            </>
                          ) : (
                            <>
                              Source:{' '}
                              <a href="https://agmarknet.gov.in" target="_blank" rel="noopener noreferrer" className="text-cyan-300 underline underline-offset-2">
                                Agmarknet (Kalawad APMC)
                              </a>
                            </>
                          )}
                        </div>
                      </GlassCard>

                      {/* Instagram Drafts Showcase with Smooth Horizontal Swipe */}
                      <GlassCard interactive={false} className="flex flex-col p-5 lg:col-span-7">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="k-neon-magenta rounded-full px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider">Instagram</span>
                            <h2 className="gu mt-1.5 text-lg font-extrabold text-white">ઇન્સ્ટાગ્રામ પોસ્ટ ડ્રાફ્ટ</h2>
                          </div>
                          <span className="text-xs font-semibold text-slate-400">{brand.handle || '@at_this_time_kalavad'}</span>
                        </div>
                        <div className="k-scroll-fade mt-4 flex flex-1 gap-3.5 overflow-x-auto pb-2 pr-4">
                          {stories.filter((s) => s.postUrl).slice(0, 10).map((s) => (
                            <motion.button
                              key={s.id}
                              type="button"
                              whileTap={{ scale: 0.96 }}
                              onClick={() => openStoryModal(s, 's1')}
                              className="group relative w-48 shrink-0 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03] text-left transition hover:-translate-y-1 hover:border-fuchsia-400/50"
                            >
                              <img src={s.postUrl!} alt={s.title} loading="lazy" className="w-full object-cover" />
                              <div className="gu line-clamp-2 p-2.5 text-[12px] font-semibold text-slate-200">{s.title}</div>
                            </motion.button>
                          ))}
                        </div>
                      </GlassCard>
                    </div>
                  </>
                )}

                {/* REELS DEDICATED BENTO VIEW */}
                {tab === 'reels' && (
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {reels.length > 0 ? (
                      reels.map((r, idx) => (
                        <GlassCard
                          key={r.tag}
                          initial={{ opacity: 0, y: 16 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: idx * 0.05, duration: 0.35, ease: EASE }}
                          className="overflow-hidden"
                        >
                          <div className="relative z-10">
                            <video
                              controls
                              playsInline
                              preload="none"
                              poster={r.poster || undefined}
                              src={r.url}
                              className="aspect-[9/16] w-full bg-black object-cover"
                            />
                            <div className="gu p-4">
                              <div className="font-bold text-white">{r.title}</div>
                              <div className="mt-1 text-xs text-slate-400">
                                {r.story_ids.length} સમાચાર · {r.timeAgo}
                              </div>
                            </div>
                          </div>
                        </GlassCard>
                      ))
                    ) : (
                      <GlassCard interactive={false} className="col-span-full p-10 text-center">
                        <Film className="mx-auto size-8 text-fuchsia-300" />
                        <div className="gu mt-3 text-lg font-bold text-white">રીલ્સ ટૂંક સમયમાં</div>
                        <p className="gu mt-1 text-sm text-slate-400">દર ૪–૫ નવા સમાચારનું એક એન્કર બુલેટિન રીલ આપોઆપ બનશે અને અહીં દેખાશે.</p>
                      </GlassCard>
                    )}
                  </div>
                )}

                {/* VIDEO DEDICATED BENTO VIEW */}
                {tab === 'video' && (
                  <div className="space-y-5">
                    {videos.length > 0 ? (
                      <div className="grid gap-4 sm:grid-cols-2">
                        {videos.map((v, idx) => {
                          const play = playableFromUrls(v.mp4 || (v.yt ? `https://youtube.com/watch?v=${v.yt}` : null), v.mp4 ? 'mp4' : 'youtube', v.image_url, v.title);
                          return (
                            <GlassCard
                              key={v.id}
                              initial={{ opacity: 0, y: 16 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: idx * 0.05, duration: 0.35, ease: EASE }}
                              className="overflow-hidden"
                            >
                              <div className="relative z-10">
                                {play ? <KalavadPlayer play={play} className="rounded-none border-0" /> : null}
                                <div className="p-4">
                                  <span className="k-neon-cyan gu rounded-full px-2.5 py-0.5 text-[11px] font-bold">{v.place}</span>
                                  <Link href={`/kalavad/story/${v.id}/`} className="gu mt-2 block text-[17px] font-bold text-white hover:text-cyan-300">
                                    {v.title}
                                  </Link>
                                  <p className="gu mt-1.5 line-clamp-2 text-sm text-slate-400">{v.summary}</p>
                                </div>
                              </div>
                            </GlassCard>
                          );
                        })}
                      </div>
                    ) : null}
                    <KalavadPublishedVideos />
                  </div>
                )}

                {/* MANDI DEDICATED BENTO VIEW */}
                {tab === 'mandi' && (
                  <GlassCard interactive={false} className="overflow-hidden">
                    <div className="border-b border-white/10 bg-gradient-to-r from-emerald-500/20 via-cyan-500/15 to-transparent p-6">
                      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-emerald-300">
                        <Sprout className="size-4" /> APMC બજાર ભાવ · કાલાવડ
                      </div>
                      <div className="gu mt-1 text-2xl font-extrabold text-white">કાલાવડ માર્કેટિંગ યાર્ડ</div>
                      <div className="gu mt-1 text-sm text-slate-300">
                        {mandi ? `${mandi.date.split('-').reverse().join('/')} · ₹ / ${mandi.unit}` : 'સત્તાવાર ભાવ ઉપલબ્ધ નથી'}
                      </div>
                    </div>
                    {mandi ? (
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-white/10 text-xs uppercase tracking-wide text-slate-400">
                            <th className="gu px-6 py-3 text-left font-semibold">જણસી</th>
                            <th className="gu px-4 py-3 text-right font-semibold">નીચો ભાવ</th>
                            <th className="gu px-6 py-3 text-right font-semibold">ઊંચો ભાવ</th>
                          </tr>
                        </thead>
                        <tbody>
                          {mandi.rows.map((x) => (
                            <tr key={x.commodity} className="border-b border-white/[0.06] last:border-0 hover:bg-white/[0.04]">
                              <td className="gu px-6 py-3 font-semibold text-white">{x.commodity}</td>
                              <td className="px-4 py-3 text-right tabular-nums text-slate-300">₹{fmtNum(x.min)}</td>
                              <td className="px-6 py-3 text-right font-bold tabular-nums text-emerald-300">₹{fmtNum(x.max)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <div className="gu p-8 text-sm leading-relaxed text-slate-300">
                        કાલાવડ યાર્ડના તાજા સત્તાવાર ભાવ હાલ પ્રકાશિત થયા નથી. અમે ખોટા કે અંદાજિત ભાવ ક્યારેય બતાવતા નથી — ભાવ આવતા જ આપોઆપ દેખાશે.
                      </div>
                    )}
                  </GlassCard>
                )}

                {/* CATEGORY SECTION BENTO VIEWS */}
                {['krushi', 'gaam', 'civic', 'crime', 'events'].includes(tab) && (
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {filteredStories.length > 0 ? (
                      filteredStories.map((s, idx) => (
                        <GlassCard
                          key={s.id}
                          holo={idx === 0}
                          sweep={idx === 0}
                          initial={{ opacity: 0, y: 16 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: Math.min(idx, 8) * 0.04, duration: 0.35, ease: EASE }}
                          className={cn('group flex flex-col', idx === 0 && filteredStories.length > 2 ? 'sm:col-span-2' : '')}
                        >
                          <div className="relative z-10 flex h-full flex-col">
                            <div className="relative">
                              <button type="button" onClick={() => openStoryModal(s, 'story')} className="block w-full text-left">
                                <StoryThumb src={s.image_url} alt={s.title} className={idx === 0 && filteredStories.length > 2 ? 'aspect-[16/9] w-full' : 'aspect-[16/10] w-full'} />
                              </button>
                              <span className={cn('gu absolute left-3 top-3 inline-flex items-center gap-1 rounded-full k-photo-pill px-2.5 py-0.5 text-[11px] font-bold shadow-md backdrop-blur-md', SECTION_TONE[s.section] || 'k-neon-violet')}>
                                <MapPin className="size-3" />
                                {s.place}
                              </span>
                            </div>
                            <div className="flex flex-1 flex-col p-4">
                              <div className="mb-1.5 flex items-center gap-2">
                                <span className="gu text-[11px] font-semibold text-violet-300">{s.sectionGu}</span>
                                {isVerified(s) ? <VerifiedPill /> : null}
                              </div>
                              <h3 className={cn('gu font-bold leading-snug text-white group-hover:text-cyan-200', idx === 0 && filteredStories.length > 2 ? 'text-xl md:text-2xl' : 'line-clamp-3 text-[16px]')}>
                                <Link href={`/kalavad/story/${s.id}/`}>{s.title}</Link>
                              </h3>
                              <p className="gu mt-2 line-clamp-3 text-[13.5px] leading-relaxed text-slate-400">{s.summary}</p>
                              <div className="mt-auto flex items-center justify-between pt-4 text-xs text-slate-400">
                                <span className="inline-flex items-center gap-1"><Clock className="size-3" /> {s.timeAgo}</span>
                                <div className="flex items-center gap-2">
                                  <motion.button
                                    type="button"
                                    whileTap={{ scale: 0.93 }}
                                    onClick={() => openStoryModal(s, 'story')}
                                    className="gu rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[11.5px] font-semibold text-slate-200 hover:bg-violet-500/25 hover:text-white"
                                  >
                                    વાંચો
                                  </motion.button>
                                  <Link href={`/kalavad/story/${s.id}/`} className="inline-flex size-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 hover:text-white">
                                    <ArrowUpRight className="size-3.5" />
                                  </Link>
                                </div>
                              </div>
                            </div>
                          </div>
                        </GlassCard>
                      ))
                    ) : (
                      <GlassCard interactive={false} className="col-span-full p-10 text-center">
                        <Newspaper className="mx-auto size-8 text-violet-300/70" />
                        <div className="gu mt-3 text-lg font-bold text-white">આ વિભાગમાં હાલ નવા સમાચાર નથી</div>
                        <p className="gu mt-1 text-sm text-slate-400">નવા સમાચાર આવતાં જ અહીં આપોઆપ દેખાશે.</p>
                      </GlassCard>
                    )}
                  </div>
                )}
              </motion.div>
            </AnimatePresence>

            {/* FOOTER WITH OFFICIAL LOGO */}
            <footer className="k-glass relative z-10 mt-10 rounded-[24px] p-6">
              <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
                <div>
                  <AtmLogoMark compact tag={brand.brandTag || 'KALAVAD'} />
                  <p className="gu mt-2.5 max-w-xl text-xs leading-relaxed text-slate-400">
                    કાલાવડ શહેર, તાલુકાના ગામડાં, માર્કેટિંગ યાર્ડ, નગરપાલિકા અને પોલીસના સમાચાર — દર ૫ મિનિટે આપોઆપ અપડેટ.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
                  <span className="gu inline-flex items-center gap-1"><MapPin className="size-3.5 text-fuchsia-400" /> કાલાવડ, જામનગર</span>
                  <span className="text-slate-600">·</span>
                  <span>{brand.handle || '@at_this_time_kalavad'}</span>
                  <span className="text-slate-600">·</span>
                  <Link href="/" className="gu text-cyan-300 hover:underline">મુખ્ય પોર્ટલ</Link>
                </div>
              </div>
            </footer>
          </main>
        </div>

        {/* FLOATING QUICK-JUMP / BACK-TO-TOP GLASS PILL */}
        <AnimatePresence>
          {showBackTop ? (
            <motion.button
              type="button"
              initial={{ opacity: 0, y: 16, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.9 }}
              whileTap={{ scale: 0.92 }}
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              aria-label="Back to top"
              className="k-glass-strong k-holo-border fixed bottom-24 right-4 z-40 inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold text-white shadow-2xl lg:bottom-6 lg:right-6"
            >
              <ArrowUp className="size-3.5 text-cyan-300" />
              <span className="gu hidden sm:inline">ઉપર જાઓ</span>
            </motion.button>
          ) : null}
        </AnimatePresence>

        {/* MOBILE FLOATING FROSTED-GLASS BOTTOM DOCK (< 1024px) */}
        <nav
          aria-label="Mobile Navigation"
          className="k-glass-strong fixed inset-x-3 bottom-3 z-50 flex items-center justify-around rounded-2xl p-1.5 lg:hidden"
        >
          {mobileDock.map((item) => {
            const active = tab === item.id;
            return (
              <motion.button
                key={item.id}
                type="button"
                whileTap={{ scale: 0.92 }}
                onClick={() => switchTab(item.id)}
                className={cn(
                  'relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-xl py-2 text-[11px] font-semibold transition',
                  active ? 'text-white' : 'text-slate-400',
                )}
              >
                {active ? (
                  <motion.span
                    layoutId="kMobileActive"
                    transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                    className="k-pill-active k-holo-border absolute inset-0 rounded-xl"
                  />
                ) : null}
                <span className="relative z-10">{item.icon}</span>
                <span className="gu relative z-10">{item.label}</span>
              </motion.button>
            );
          })}
        </nav>
      </LayoutGroup>

      {/* GLASS STORY READER MODAL (Official Logo + Touch Swipe Slide 1 ↔ Slide 2 + Drag-Down Dismiss) */}
      <AnimatePresence>
        {activeStory ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setActiveStory(null)}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-2 backdrop-blur-md sm:items-center sm:p-6"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 24 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              transition={{ duration: 0.25, ease: EASE }}
              drag="y"
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0.04, bottom: 0.45 }}
              onDragEnd={(e, info) => handleModalDragDown(e, info, () => setActiveStory(null))}
              onClick={(e) => e.stopPropagation()}
              className="k-glass-strong k-holo-border relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-[26px]"
            >
              {/* Drag-to-dismiss handle */}
              <div className="flex justify-center pt-2.5 sm:hidden">
                <span className="h-1 w-10 rounded-full bg-white/25" />
              </div>

              {/* Modal Top Bar with Official AT THIS TIME Logo */}
              <div className="flex items-center justify-between gap-2 border-b border-white/10 px-5 py-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <AtmLogoMark compact tag={activeStory.place} />
                  <span className="gu hidden text-xs text-slate-400 sm:inline">{activeStory.fmtTime}</span>
                  {isVerified(activeStory) ? <VerifiedPill /> : null}
                </div>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  onClick={() => setActiveStory(null)}
                  aria-label="Close"
                  className="flex size-8 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-slate-300 hover:bg-white/[0.12] hover:text-white"
                >
                  <X className="size-4" />
                </motion.button>
              </div>

              {/* Slide Switcher + Swipe Hint */}
              {availableSlides.length > 1 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.02] px-5 py-2.5">
                  <div className="flex items-center gap-1.5">
                    {[
                      { id: 'story' as const, label: 'પૂરો સમાચાર' },
                      ...(activeStory.postUrl ? [{ id: 's1' as const, label: 'Slide 1 (પોસ્ટર)' }] : []),
                      ...(activeStory.hasSlide2 && activeStory.s4Url ? [{ id: 's2' as const, label: 'Slide 2 (વિગત)' }] : []),
                    ].map((m) => (
                      <motion.button
                        key={m.id}
                        type="button"
                        whileTap={{ scale: 0.94 }}
                        onClick={() => setModalSlide(m.id)}
                        className={cn(
                          'gu rounded-xl px-3 py-1.5 text-xs font-bold transition',
                          modalSlide === m.id ? 'k-pill-active' : 'text-slate-400 hover:bg-white/[0.06] hover:text-white',
                        )}
                      >
                        {m.label}
                      </motion.button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1 text-[11px] text-cyan-300/85">
                    <button type="button" onClick={() => stepModalSlide(-1)} aria-label="Previous slide" className="rounded-lg p-1 hover:bg-white/10">
                      <ChevronLeft className="size-3.5" />
                    </button>
                    <span className="gu">સ્વાઇપ કરો</span>
                    <button type="button" onClick={() => stepModalSlide(1)} aria-label="Next slide" className="rounded-lg p-1 hover:bg-white/10">
                      <ChevronRight className="size-3.5" />
                    </button>
                  </div>
                </div>
              ) : null}

              {/* Swipeable Modal Body */}
              <motion.div
                key={modalSlide}
                drag={availableSlides.length > 1 ? 'x' : false}
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.28}
                onDragEnd={handleSlideSwipe}
                initial={{ opacity: 0, x: 14 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.22, ease: EASE }}
                className="overflow-y-auto p-5 sm:p-6"
              >
                {modalSlide === 'story' ? (
                  <>
                    <h2 className="gu text-xl font-extrabold leading-snug text-white sm:text-2xl">{activeStory.title}</h2>
                    {activeStory.image_url ? (
                      <img
                        src={activeStory.image_url}
                        alt={activeStory.title}
                        className="mt-4 aspect-[16/9] w-full rounded-2xl border border-white/10 object-cover"
                      />
                    ) : null}
                    <div className="gu mt-5 space-y-3.5 text-[16px] leading-[1.85] text-slate-200">
                      {activeStory.summary
                        .split(/(?<=[.!?।])\s+/)
                        .filter(Boolean)
                        .map((p, idx) => (
                          <p key={idx}>{p}</p>
                        ))}
                    </div>
                  </>
                ) : modalSlide === 's1' && activeStory.postUrl ? (
                  <div className="flex flex-col items-center">
                    <img src={activeStory.postUrl} alt={activeStory.title} className="max-h-[60vh] rounded-2xl border border-white/15 shadow-2xl" />
                  </div>
                ) : modalSlide === 's2' && activeStory.s4Url ? (
                  <div className="flex flex-col items-center">
                    <img src={activeStory.s4Url} alt={activeStory.title} className="max-h-[60vh] rounded-2xl border border-white/15 shadow-2xl" />
                  </div>
                ) : null}
              </motion.div>

              {/* Modal Footer Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-white/[0.02] px-5 py-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    onClick={() => shareStory(activeStory)}
                    className="gu inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/[0.12]"
                  >
                    <Share2 className="size-3.5" /> શેર કરો
                  </motion.button>
                  {activeStory.downloadUrl ? (
                    <a
                      href={activeStory.downloadUrl}
                      download
                      className="gu inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/[0.12]"
                    >
                      <Download className="size-3.5" /> પોસ્ટર
                    </a>
                  ) : null}
                  {activeStory.reelUrl ? (
                    <a
                      href={activeStory.reelUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="gu inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/[0.12]"
                    >
                      Reel 9:16
                    </a>
                  ) : null}
                </div>
                <Link
                  href={`/kalavad/story/${activeStory.id}/`}
                  className="gu inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-500 to-cyan-500 px-3.5 py-1.5 text-xs font-bold text-white shadow-lg shadow-violet-500/20"
                >
                  પૂરો લેખ ખોલો <ArrowUpRight className="size-3.5" />
                </Link>
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* REEL GLASS THEATER MODAL (with Drag-Down-to-Dismiss) */}
      <AnimatePresence>
        {activeReel ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setActiveReel(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              transition={{ duration: 0.22, ease: EASE }}
              drag="y"
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0.05, bottom: 0.5 }}
              onDragEnd={(e, info) => handleModalDragDown(e, info, () => setActiveReel(null))}
              onClick={(e) => e.stopPropagation()}
              className="k-glass-strong k-holo-border relative w-full max-w-sm overflow-hidden rounded-[26px]"
            >
              <button
                type="button"
                onClick={() => setActiveReel(null)}
                aria-label="Close reel"
                className="absolute right-3 top-3 z-20 flex size-8 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur hover:bg-black/80"
              >
                <X className="size-4" />
              </button>
              <video
                controls
                autoPlay
                playsInline
                poster={activeReel.poster || undefined}
                src={activeReel.url}
                className="aspect-[9/16] w-full bg-black object-cover"
              />
              <div className="gu p-4">
                <div className="font-bold text-white">{activeReel.title}</div>
                <div className="mt-0.5 text-xs text-slate-400">
                  {activeReel.story_ids.length} સમાચાર · {activeReel.timeAgo}
                </div>
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
