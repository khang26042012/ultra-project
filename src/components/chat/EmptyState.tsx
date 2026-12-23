'use client';

import React, { useRef, useEffect } from 'react';
import FloatingInputIsland from '@/components/input/FloatingInputIsland';
import gsap from 'gsap';

export default function EmptyState() {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (containerRef.current && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gsap.fromTo(
        containerRef.current,
        { opacity: 0, y: 16 },
        { opacity: 1, y: 0, duration: 0.4, ease: 'power2.out' }
      );
    }
  }, []);

  return (
    <div
      ref={containerRef}
      className="flex min-h-full w-full max-w-3xl flex-1 flex-col mx-auto pt-11 group-data-[keyboard-open=true]/chat:pt-2"
    >
      {/* Hero Greeting */}
      <div className="flex min-h-24 flex-1 flex-col items-center justify-center px-4 text-center group-data-[keyboard-open=true]/chat:min-h-16">
        <h1 className="text-3xl sm:text-4xl font-semibold text-[#0d0d0d] dark:text-[#ececec] tracking-tight group-data-[keyboard-open=true]/chat:text-2xl">
          AgriVision
        </h1>
        <p className="text-sm text-[#5d5d5d] dark:text-[#8e8e8e] mt-2 font-normal group-data-[keyboard-open=true]/chat:mt-1">
          Chẩn đoán sâu bệnh cây trồng tức thì qua hình ảnh
        </p>
      </div>

      {/* The compact composer stays docked at the bottom of an empty chat. */}
      <div className="w-full shrink-0">
        <FloatingInputIsland />
      </div>
    </div>
  );
}
