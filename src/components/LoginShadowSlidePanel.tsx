import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChevronLeft, ChevronRight, Image as ImageIcon } from 'lucide-react';
import type { AppSettings, LoginSlide, SchoolSettings } from '../types/esidara.ts';

interface LoginShadowSlidePanelProps {
  appSettings: AppSettings;
  schoolSummary: Partial<SchoolSettings>;
  slides: LoginSlide[];
  compact?: boolean;
}

const SHADOW_PRESETS = {
  soft: {
    backdropScrim:
      'bg-gradient-to-br from-[#071D42]/82 via-[#0B3273]/58 to-[#071D42]/78',
    cardShadow: 'shadow-[0_20px_44px_-12px_rgba(4,16,40,0.65)]',
    backCardShadow: 'shadow-[0_14px_30px_-10px_rgba(4,16,40,0.45)]',
    captionScrim: 'bg-gradient-to-t from-[#061838]/88 via-[#061838]/35 to-transparent',
  },
  medium: {
    backdropScrim:
      'bg-gradient-to-br from-[#051636]/90 via-[#09285E]/70 to-[#051636]/86',
    cardShadow: 'shadow-[0_28px_60px_-14px_rgba(2,10,28,0.85)]',
    backCardShadow: 'shadow-[0_20px_42px_-12px_rgba(2,10,28,0.62)]',
    captionScrim: 'bg-gradient-to-t from-[#04122B]/94 via-[#04122B]/42 to-transparent',
  },
  deep: {
    backdropScrim:
      'bg-gradient-to-br from-[#030D22]/95 via-[#061B42]/82 to-[#030D22]/94',
    cardShadow: 'shadow-[0_34px_72px_-12px_rgba(0,4,14,0.95)]',
    backCardShadow: 'shadow-[0_24px_50px_-12px_rgba(0,4,14,0.78)]',
    captionScrim: 'bg-gradient-to-t from-[#020A1A]/96 via-[#020A1A]/52 to-transparent',
  },
} as const;

export function LoginShadowSlidePanel({
  appSettings,
  schoolSummary,
  slides,
  compact = false,
}: LoginShadowSlidePanelProps) {
  const prefersReducedMotion = useReducedMotion();
  const activeSlides = slides.filter((s) => s.is_active === 1);
  const useShadowSlide = appSettings.login_left_mode !== 'classic' && activeSlides.length > 0;
  const intervalMs = Math.min(20, Math.max(3, Number(appSettings.login_slide_interval) || 5)) * 1000;
  const shadowKey =
    appSettings.login_shadow_style === 'soft' || appSettings.login_shadow_style === 'deep'
      ? appSettings.login_shadow_style
      : 'medium';
  const preset = SHADOW_PRESETS[shadowKey];

  const [activeIndex, setActiveIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const [paused, setPaused] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Record<number, boolean>>({});

  useEffect(() => {
    if (activeIndex >= activeSlides.length) {
      setActiveIndex(0);
    }
  }, [activeIndex, activeSlides.length]);

  useEffect(() => {
    if (!useShadowSlide || activeSlides.length <= 1 || paused) return;
    const timer = window.setInterval(() => {
      setDirection(1);
      setActiveIndex((prev) => (prev + 1) % activeSlides.length);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [useShadowSlide, activeSlides.length, intervalMs, paused]);

  const goPrev = () => {
    if (activeSlides.length <= 1) return;
    setDirection(-1);
    setActiveIndex((prev) => (prev - 1 + activeSlides.length) % activeSlides.length);
  };

  const goNext = () => {
    if (activeSlides.length <= 1) return;
    setDirection(1);
    setActiveIndex((prev) => (prev + 1) % activeSlides.length);
  };

  const goTo = (idx: number) => {
    if (idx === activeIndex) return;
    setDirection(idx > activeIndex ? 1 : -1);
    setActiveIndex(idx);
  };

  // Classic institutional navy gradient mode (or fallback when no active slides exist)
  if (!useShadowSlide) {
    return (
      <div
        className={`bg-gradient-to-br from-[#0B2A5B] via-[#0B3B8C] to-[#0E56B3] text-white flex flex-col justify-between relative overflow-hidden ${
          compact ? 'p-6 rounded-2xl min-h-[430px]' : 'lg:w-[48%] p-8 lg:p-14'
        }`}
      >
        <div
          className="absolute -right-24 -top-24 w-80 h-80 rounded-full bg-[#38BDF8]/10 pointer-events-none"
          aria-hidden="true"
        />
        <div
          className="absolute -left-20 -bottom-24 w-72 h-72 rounded-full bg-white/5 pointer-events-none"
          aria-hidden="true"
        />

        <div className="relative z-10 flex items-center gap-3.5">
          <div
            className={`${
              compact ? 'w-11 h-11 rounded-xl p-1.5' : 'w-14 h-14 rounded-2xl p-2'
            } bg-white shadow-lg flex items-center justify-center shrink-0`}
          >
            <img
              src={appSettings.logo_app_url}
              alt={`Logo ${appSettings.app_name}`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain"
            />
          </div>
          <div className="min-w-0">
            <h1
              className={`${
                compact ? 'text-lg' : 'text-2xl'
              } font-extrabold tracking-tight text-white truncate`}
            >
              {appSettings.app_name}
            </h1>
            <p className="text-xs text-sky-200 font-medium truncate">
              {schoolSummary.school_name || 'SMP NEGERI 1 SUKAMARA'}
            </p>
          </div>
        </div>

        <div className={`relative z-10 ${compact ? 'my-6' : 'my-10 lg:my-0 max-w-md'}`}>
          <p className="text-xs font-medium text-sky-200 tracking-wide mb-2.5">
            Sistem Administrasi Persuratan & Arsip Digital
          </p>
          <h2
            className={`${
              compact ? 'text-xl' : 'text-3xl lg:text-4xl'
            } font-bold leading-tight text-white [text-wrap:balance]`}
          >
            Elektronik Sistem Informasi Dokumen dan Arsip
          </h2>
          <p className={`${compact ? 'text-xs mt-2.5' : 'text-sm mt-4'} text-sky-100/90 leading-relaxed`}>
            Pengelolaan terpadu surat masuk, surat keluar, buku agenda otomatis, klasifikasi arsip
            digital, pelacakan dokumen, serta pencetakan laporan resmi berkop{' '}
            {schoolSummary.school_name || 'SMPN 1 Sukamara'}.
          </p>

          {!compact && (
            <div className="mt-8 pt-6 border-t border-white/15 grid grid-cols-2 gap-6 text-xs text-sky-100">
              <div>
                <p className="font-semibold text-white">Hak Akses Terkendali</p>
                <p className="text-sky-200/85 mt-1">
                  Otorisasi server per peran untuk Super Admin, TU, Kepala Sekolah, dan Viewer.
                </p>
              </div>
              <div>
                <p className="font-semibold text-white">Kop & Arsip Resmi A4</p>
                <p className="text-sky-200/85 mt-1">
                  Cetak langsung, ekspor PDF berkop setiap halaman, dan laporan Excel terstruktur.
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-sky-200/80 pt-4 border-t border-white/10">
          <span>
            Kab. {schoolSummary.regency || 'Sukamara'}, {schoolSummary.province || 'Kalimantan Tengah'}
          </span>
          <span className="font-mono-num">NPSN {schoolSummary.npsn || '30202635'}</span>
        </div>
      </div>
    );
  }

  const currentSlide = activeSlides[activeIndex] || activeSlides[0];
  const nextSlide = activeSlides.length > 1 ? activeSlides[(activeIndex + 1) % activeSlides.length] : null;
  const thirdSlide = activeSlides.length > 2 ? activeSlides[(activeIndex + 2) % activeSlides.length] : null;

  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={`bg-[#061838] text-white flex flex-col justify-between relative overflow-hidden select-none ${
        compact ? 'p-6 rounded-2xl min-h-[460px]' : 'lg:w-[48%] p-7 sm:p-10 lg:p-12 min-h-[540px]'
      }`}
    >
      {/* Atmospheric Full-Bleed Shadow Backdrop Crossfade */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <AnimatePresence mode="sync" initial={false}>
          <motion.div
            key={`bg-${currentSlide.id}`}
            initial={{ opacity: 0, scale: prefersReducedMotion ? 1 : 1.06 }}
            animate={{ opacity: 0.42, scale: 1.02 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.15 : 0.85, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-0"
          >
            {!brokenImages[currentSlide.id] ? (
              <img
                src={currentSlide.image_url}
                alt=""
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover blur-[10px]"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-[#0B2A5B] via-[#0B3B8C] to-[#08224A]" />
            )}
          </motion.div>
        </AnimatePresence>
        <div className={`absolute inset-0 ${preset.backdropScrim}`} />
      </div>

      {/* Top Institutional Brand Lockup */}
      <div className="relative z-10 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className={`${
              compact ? 'w-10 h-10 rounded-xl p-1.5' : 'w-13 h-13 rounded-2xl p-2'
            } bg-white shadow-lg flex items-center justify-center shrink-0`}
          >
            <img
              src={appSettings.logo_app_url}
              alt={`Logo ${appSettings.app_name}`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain"
            />
          </div>
          <div className="min-w-0">
            <h1
              className={`${
                compact ? 'text-lg' : 'text-2xl'
              } font-extrabold tracking-tight text-white truncate`}
            >
              {appSettings.app_name}
            </h1>
            <p className="text-xs text-sky-200 font-medium truncate">
              {schoolSummary.school_name || 'SMP NEGERI 1 SUKAMARA'}
            </p>
          </div>
        </div>

        <span className="text-[11px] font-mono-num text-sky-200/80 tabular-nums shrink-0">
          {String(activeIndex + 1).padStart(2, '0')} / {String(activeSlides.length).padStart(2, '0')}
        </span>
      </div>

      {/* Center Shadow Slide Stacked Photo Deck */}
      <div className={`relative z-10 ${compact ? 'my-5' : 'my-8 lg:my-6'} w-full max-w-[520px] mx-auto`}>
        <div className="relative pb-7 pt-1">
          {/* 3rd depth shadow layer */}
          {thirdSlide && (
            <div
              aria-hidden="true"
              className={`absolute inset-x-7 top-6 bottom-0 rounded-2xl overflow-hidden border border-white/10 bg-[#081E47] opacity-40 transition-transform duration-500 ${preset.backCardShadow}`}
            >
              {!brokenImages[thirdSlide.id] && (
                <img
                  src={thirdSlide.image_url}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover opacity-55"
                />
              )}
              <div className="absolute inset-0 bg-[#051533]/65" />
            </div>
          )}

          {/* 2nd depth shadow layer (clickable to advance) */}
          {nextSlide && (
            <button
              type="button"
              onClick={goNext}
              aria-label={`Lihat slide berikutnya: ${nextSlide.title}`}
              className={`block absolute inset-x-3.5 top-3.5 bottom-3 rounded-2xl overflow-hidden border border-white/15 bg-[#0A2557] opacity-72 hover:opacity-85 transition-opacity cursor-pointer text-left ${preset.backCardShadow}`}
            >
              {!brokenImages[nextSlide.id] && (
                <img
                  src={nextSlide.image_url}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover opacity-70"
                />
              )}
              <div className="absolute inset-0 bg-[#051533]/48" />
            </button>
          )}

          {/* Primary Active Shadow Slide Frame */}
          <div
            className={`relative w-full aspect-[4/3] rounded-2xl overflow-hidden border border-white/20 bg-[#09214D] ${preset.cardShadow}`}
          >
            <AnimatePresence mode="wait" initial={false} custom={direction}>
              <motion.div
                key={currentSlide.id}
                custom={direction}
                initial={{
                  opacity: 0,
                  x: prefersReducedMotion ? 0 : direction * 36,
                  scale: prefersReducedMotion ? 1 : 0.97,
                }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{
                  opacity: 0,
                  x: prefersReducedMotion ? 0 : direction * -36,
                  scale: prefersReducedMotion ? 1 : 0.97,
                }}
                transition={{ duration: prefersReducedMotion ? 0.15 : 0.48, ease: [0.16, 1, 0.3, 1] }}
                className="absolute inset-0"
              >
                {!brokenImages[currentSlide.id] ? (
                  <img
                    src={currentSlide.image_url}
                    alt={currentSlide.title}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setBrokenImages((prev) => ({ ...prev, [currentSlide.id]: true }))
                    }
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#0B3B8C] via-[#0E56B3] to-[#08224A] flex flex-col items-center justify-center gap-2 text-sky-200/80 p-6 text-center">
                    <ImageIcon className="w-10 h-10 opacity-60" />
                    <span className="text-xs font-medium">{currentSlide.title}</span>
                  </div>
                )}

                {/* Bottom Measured Contrast Scrim + Slide Text */}
                <div className={`absolute inset-x-0 bottom-0 pt-16 pb-5 px-5 ${preset.captionScrim}`}>
                  <h2
                    className={`${
                      compact ? 'text-sm' : 'text-lg sm:text-xl'
                    } font-bold text-white leading-snug [text-wrap:balance]`}
                  >
                    {currentSlide.title}
                  </h2>
                  {currentSlide.caption && (
                    <p
                      className={`${
                        compact ? 'text-[11px] line-clamp-2' : 'text-xs sm:text-[13px]'
                      } text-sky-100/90 mt-1.5 leading-relaxed`}
                    >
                      {currentSlide.caption}
                    </p>
                  )}
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        {/* Slide Controls & Progress Bars */}
        {activeSlides.length > 1 && (
          <div className="mt-3 flex items-center justify-between gap-4">
            <div className="flex items-center gap-1.5 flex-1">
              {activeSlides.map((slide, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={slide.id}
                    type="button"
                    onClick={() => goTo(idx)}
                    aria-label={`Tampilkan slide ${idx + 1}: ${slide.title}`}
                    className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                      isActive ? 'w-9 bg-[#38BDF8]' : 'w-4 bg-white/30 hover:bg-white/55'
                    }`}
                  />
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={goPrev}
                aria-label="Slide sebelumnya"
                className="w-8 h-8 rounded-lg border border-white/20 bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={goNext}
                aria-label="Slide berikutnya"
                className="w-8 h-8 rounded-lg border border-white/20 bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Institutional Footer */}
      <div className="relative z-10 flex items-center justify-between text-xs text-sky-200/85 pt-4 border-t border-white/15 gap-3">
        <span className="truncate">
          Kab. {schoolSummary.regency || 'Sukamara'}, {schoolSummary.province || 'Kalimantan Tengah'}
        </span>
        <span className="font-mono-num shrink-0">NPSN {schoolSummary.npsn || '30202635'}</span>
      </div>
    </div>
  );
}
