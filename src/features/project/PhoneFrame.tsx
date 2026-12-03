import { useEffect, useRef, useState, type ReactNode } from 'react';

/** The viewport the app lays out for: an iPhone 14/15 in CSS pixels. */
const SCREEN = { width: 390, height: 844 };
const BEZEL = 12;
const OUTER = { width: SCREEN.width + 2 * BEZEL, height: SCREEN.height + 2 * BEZEL };

/**
 * A mobile app's web build inside a phone. The screen keeps a real phone's
 * size, so the app lays out as on a device; the whole phone is scaled down
 * to fit the space it is given.
 */
export function PhoneFrame({ children }: { children: ReactNode }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const fit = () => {
      const pad = 24;
      setScale(Math.min(1, (box.clientHeight - pad) / OUTER.height, (box.clientWidth - pad) / OUTER.width));
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    return () => watch.disconnect();
  }, []);

  return (
    <div ref={boxRef} className="w-full h-full flex items-center justify-center overflow-hidden rounded-md bg-brand-panel/40">
      {/* The layout box is the scaled size, so the phone centres without overflow. */}
      <div style={{ width: OUTER.width * scale, height: OUTER.height * scale }}>
        <div
          className="relative rounded-[52px] bg-neutral-900 shadow-2xl"
          style={{ ...OUTER, padding: BEZEL, transform: `scale(${scale})`, transformOrigin: 'top left' }}
        >
          <div className="relative w-full h-full rounded-[40px] overflow-hidden bg-white">
            {children}
            <div className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 w-[110px] h-[30px] rounded-full bg-neutral-900" />
          </div>
        </div>
      </div>
    </div>
  );
}
