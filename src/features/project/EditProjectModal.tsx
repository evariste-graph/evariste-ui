/**
 * Rename a project and edit its description (``PATCH /user/projects/{id}``).
 *
 * Only the fields that changed are sent. An emptied description is sent
 * as ``null``, which clears it. A name another project uses comes back
 * as 409 and shows under the field.
 */
import { useState } from 'react';

import { useApi, type Project } from '../../api/client';
import { Button } from '../../ui/Button';
import { Modal } from '../../ui/Modal';

export function EditProjectModal({ project, onClose, onSaved }: {
  project: Pick<Project, 'id' | 'name' | 'description'>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const api = useApi();
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nextName = name.trim();
  const nextDescription = description.trim() || null;
  const patch = {
    ...(nextName !== project.name ? { name: nextName } : {}),
    ...(nextDescription !== (project.description || null) ? { description: nextDescription } : {}),
  };
  const dirty = Object.keys(patch).length > 0;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!nextName || !dirty) return;
    setBusy(true);
    setError(null);
    try {
      await api.patchProject(project.id, patch);
      onSaved();
      onClose();
    } catch (ex) {
      const msg = ex instanceof Error ? ex.message : String(ex);
      setError(/already exists|409/.test(msg) ? 'Another project already has this name.' : msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Edit project"
      subtitle="The name shows in the sidebar, the chat and the live link."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            size="sm"
            type="submit"
            form="edit-project"
            loading={busy}
            disabled={!nextName || !dirty}
          >
            Save
          </Button>
        </>
      }
    >
      <form id="edit-project" onSubmit={save} className="space-y-3">
        <label className="block">
          <span className="text-[11px] text-brand-mute">Name</span>
          <input
            autoFocus
            className="input mt-1 w-full"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
            placeholder="Checkout service"
          />
        </label>
        <label className="block">
          <span className="flex justify-between text-[11px] text-brand-mute">
            Description
            <span className="tabular-nums">{description.length}/4000</span>
          </span>
          <textarea
            className="input mt-1 w-full min-h-[96px] py-2 resize-y leading-relaxed"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={4000}
            placeholder="What this product does, who it is for, what lives where."
          />
        </label>
        {error && <p className="text-[12px] text-brand-danger">{error}</p>}
      </form>
    </Modal>
  );
}
