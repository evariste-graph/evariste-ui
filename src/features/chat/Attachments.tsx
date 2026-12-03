/**
 * Files joined to a chat turn.
 *
 * Two sources: a file of the project checkout, sent as its ``path`` and
 * read by the server on the turn's branch; or a file from the user's
 * computer (picked, dropped or pasted), uploaded to the server, which
 * keeps it in the database and reads its type from the bytes. Text is
 * put in the prompt; images and PDFs go to the model beside it.
 */
import {
  FileCode2, FileText, FolderGit2, Laptop, Loader2, Paperclip, Search, X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useApi, type ChatFile } from '../../api/client';
import type { Attachment } from '../../api/types';
import { Modal } from '../../ui/Modal';

export const MAX_ATTACHMENTS = 10;
/** The server refuses bigger files; checking here saves the upload. */
const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** An attachment as the composer shows it: ``kind`` and an image
 *  ``preview`` (a local object URL) are for display, never sent. */
export type Joined = Attachment & { kind?: ChatFile['kind']; preview?: string };

/** What the ask body carries: the source field only. */
export function toWire(a: Joined): Attachment {
  if (a.path !== undefined) return { name: a.name, path: a.path };
  if (a.file_id !== undefined) return { name: a.name, file_id: a.file_id };
  return { name: a.name, content: a.content };
}

/** Same file twice is one attachment: a project path, or an upload's id. */
export const attachmentKey = (a: Attachment) =>
  a.path !== undefined ? `p:${a.path}` : a.file_id !== undefined ? `f:${a.file_id}` : `c:${a.name}`;

/** ``"API 413 Payload Too Large — Files stop at 5 MB."`` → the part after the dash. */
const reason = (e: unknown) => {
  const text = e instanceof Error ? e.message : String(e);
  return text.split(' — ').pop() ?? text;
};

/** Upload files from the computer; ``pending`` counts uploads in flight. */
export function useUploader(projectId: string) {
  const api = useApi();
  const [pending, setPending] = useState(0);
  const upload = useCallback(async (files: File[]) => {
    const ok: Joined[] = [];
    const refused: string[] = [];
    setPending((n) => n + files.length);
    // ``Promise.all`` runs the uploads side by side and waits for every one.
    await Promise.all(files.map(async (file) => {
      try {
        if (file.size > MAX_FILE_BYTES) {
          refused.push(`${file.name} is over 5 MB`);
          return;
        }
        const stored = await api.uploadChatFile(projectId, file);
        ok.push({
          name: stored.name,
          file_id: stored.id,
          kind: stored.kind,
          preview: stored.kind === 'image' ? URL.createObjectURL(file) : undefined,
        });
      } catch (e) {
        refused.push(`${file.name}: ${reason(e)}`);
      } finally {
        setPending((n) => n - 1);
      }
    }));
    return { ok, refused };
  }, [api, projectId]);
  return { upload, pending };
}

export function AttachButton({ projectId, count, uploading, onAdd, onFiles, disabled }: {
  projectId: string;
  count: number;
  uploading: number;
  onAdd: (items: Joined[]) => void;
  /** Files picked on the computer, to upload. */
  onFiles: (files: File[]) => void;
  disabled?: boolean;
}) {
  const [menu, setMenu] = useState(false);
  const [picking, setPicking] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menu]);

  const full = count >= MAX_ATTACHMENTS;
  return (
    <div ref={root} className="relative flex-shrink-0">
      <button
        type="button"
        disabled={disabled || full}
        onClick={() => setMenu((m) => !m)}
        title={full ? `At most ${MAX_ATTACHMENTS} files` : 'Join files, images or PDFs'}
        aria-label="Join files"
        className="w-6 h-6 rounded-full flex items-center justify-center text-brand-mute hover:text-brand-text hover:bg-white/[0.06] disabled:opacity-40"
      >
        {uploading > 0 ? <Loader2 size={12} className="animate-spin" /> : <Paperclip size={12} />}
      </button>
      {menu && (
        <div className="absolute bottom-full left-0 z-30 mb-1 w-52 rounded-lg border border-brand-border bg-brand-panel-raised p-1 shadow-elev-2">
          <MenuItem icon={<FolderGit2 size={13} />} label="From the project…"
            onClick={() => { setMenu(false); setPicking(true); }} />
          <MenuItem icon={<Laptop size={13} />} label="From your computer…"
            onClick={() => { setMenu(false); input.current?.click(); }} />
        </div>
      )}
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          // ``e.target.files`` is a FileList; spread it into an array.
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
      {picking && (
        <ProjectFilePicker projectId={projectId} onClose={() => setPicking(false)}
          onPick={(path) => onAdd([{ name: path.split('/').pop() ?? path, path }])} />
      )}
    </div>
  );
}

function MenuItem({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button type="button" onMouseDown={(e) => { e.preventDefault(); onClick(); }}
      className="w-full flex items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12px] text-brand-text hover:bg-brand-accent/15">
      <span className="text-brand-violet">{icon}</span>{label}
    </button>
  );
}

/** Search the checkout's tracked files; a click joins one and keeps the modal open. */
function ProjectFilePicker({ projectId, onClose, onPick }: {
  projectId: string;
  onClose: () => void;
  onPick: (path: string) => void;
}) {
  const api = useApi();
  const [q, setQ] = useState('');
  const [files, setFiles] = useState<string[] | null>(null);
  const [joined, setJoined] = useState<string[]>([]);
  useEffect(() => {
    // Debounce: ask the server 200 ms after the last keystroke; the
    // cleanup cancels the timer (and a stale answer) when ``q`` changes.
    let live = true;
    const timer = setTimeout(() => {
      api.listWorkspaceFiles(projectId, q).then(
        (r) => { if (live) setFiles(r.files); },
        () => { if (live) setFiles([]); },
      );
    }, 200);
    return () => { live = false; clearTimeout(timer); };
  }, [api, projectId, q]);

  return (
    <Modal title="Join project files" subtitle="Read from the checkout on the chat’s branch when you send."
      onClose={onClose} width={480}>
      <label className="flex items-center gap-2 h-8 px-2.5 rounded-md border border-brand-border focus-within:border-brand-accent/60">
        <Search size={12} className="text-brand-mute" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by path"
          className="flex-1 bg-transparent text-[12px] text-brand-text placeholder:text-brand-mute focus:outline-none" />
      </label>
      <ul className="mt-2 space-y-0.5">
        {files === null && <li className="flex justify-center py-4 text-brand-mute"><Loader2 size={14} className="animate-spin" /></li>}
        {files?.length === 0 && <li className="py-3 text-center text-[11px] text-brand-mute">No file matches</li>}
        {files?.map((path) => {
          const done = joined.includes(path);
          return (
            <li key={path}>
              <button type="button" disabled={done}
                onClick={() => { onPick(path); setJoined((j) => [...j, path]); }}
                className="w-full flex items-center gap-2 rounded px-2 py-1 text-left hover:bg-brand-accent/15 disabled:opacity-50">
                <FileCode2 size={12} className="text-brand-mute flex-shrink-0" />
                <code className="font-mono text-[11px] text-brand-text truncate flex-1">{path}</code>
                {done && <span className="text-[10px] text-brand-violet">joined</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}

export function AttachmentChips({ items, onRemove }: {
  items: readonly Joined[];
  onRemove?: (key: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {items.map((a) => {
        const key = attachmentKey(a);
        const Icon = a.path !== undefined ? FileCode2 : FileText;
        return (
          <span key={key} title={a.path ?? `${a.name} (from your computer)`}
            className="inline-flex items-center gap-1 h-5 max-w-[12rem] pl-0.5 pr-1 rounded bg-white/[0.06] text-[10px] text-brand-text">
            {a.preview ? (
              <img src={a.preview} alt="" className="w-4 h-4 rounded-[3px] object-cover flex-shrink-0" />
            ) : (
              <Icon size={10} className={`ml-1 flex-shrink-0 ${a.kind === 'pdf' ? 'text-brand-danger' : 'text-brand-violet'}`} />
            )}
            <span className="truncate font-mono">{a.name}</span>
            {onRemove && (
              <button type="button" onClick={() => onRemove(key)} aria-label={`Remove ${a.name}`}
                className="text-brand-mute hover:text-brand-text">
                <X size={10} />
              </button>
            )}
          </span>
        );
      })}
    </div>
  );
}
