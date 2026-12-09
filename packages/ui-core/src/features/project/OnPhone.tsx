/**
 * An Expo app as Live runs it, opened natively: a QR code for Expo Go on a
 * phone, and the `evariste sim` line that opens it in the iOS Simulator.
 */
import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, Laptop, Smartphone } from 'lucide-react';

import type { PreviewApp } from '../../api/types';

function CopyLine({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  const copy = () => {
    void navigator.clipboard.writeText(text).then(() => {
      setDone(true);
      window.setTimeout(() => setDone(false), 1500);
    });
  };
  return (
    <div className="flex items-center gap-1.5 rounded-md border border-brand-border bg-brand-ink px-2 py-1">
      <code className="flex-1 truncate font-mono text-[11px] text-brand-text" title={text}>{text}</code>
      <button type="button" onClick={copy} title={`Copy ${label}`}
              className="text-brand-mute hover:text-brand-text">
        {done ? <Check size={12} className="text-brand-success" /> : <Copy size={12} />}
      </button>
    </div>
  );
}

export function OnPhone({ app, projectId }: { app: PreviewApp; projectId: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const url = app.native_url!;
  const repo = app.repo.split('/').pop() ?? app.repo;
  const sdk = app.sdk?.split('.')[0];
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`ev-pop inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-[12px] border transition-colors ${open
          ? 'border-brand-accent/60 bg-brand-accent/15 text-brand-text'
          : 'border-brand-border text-brand-text hover:border-brand-accent/60 hover:bg-brand-accent/10'}`}
      >
        <Smartphone size={12} /> On your phone
      </button>
      {open && (
        <div className="ev-pop absolute right-0 top-9 z-30 w-[300px] rounded-xl border border-brand-border bg-brand-ink-raised p-4 shadow-2xl">
          <div className="flex gap-3">
            <div className="rounded-lg bg-white p-2 shrink-0">
              <QRCodeSVG value={url} size={112} level="M" />
            </div>
            <div className="text-[11.5px] leading-snug text-brand-mute space-y-1.5">
              <p className="text-[12.5px] text-brand-text">Scan to open it</p>
              <p>With the Camera on an iPhone, or in Expo Go on Android.</p>
              <p>Needs Expo Go{sdk ? ` for SDK ${sdk}` : ''} from the App Store or Play Store.</p>
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-brand-border/60 space-y-1.5">
            <p className="flex items-center gap-1.5 text-[12px] text-brand-text">
              <Laptop size={12} /> iOS Simulator on your Mac
            </p>
            <CopyLine text={`evariste sim ${projectId} --repo ${repo}`} label="the command" />
          </div>
          <div className="mt-2.5">
            <CopyLine text={url} label="the Expo Go link" />
          </div>
          <p className="mt-2.5 text-[11px] text-brand-mute">
            Runs on <code className="text-brand-text">{app.branch || 'its branch'}</code>; edits reload on the device.
          </p>
        </div>
      )}
    </div>
  );
}
