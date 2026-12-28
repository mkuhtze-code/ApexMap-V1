import React, { useEffect, useMemo, useState } from 'react';
import { Check, Pencil, Plus, Trash2, Users, X } from 'lucide-react';
import type { CrewRecord, DirectoryPerson } from '../lib/teamTypes';
import type { CrewResult } from '../lib/teamTypes';

interface Props {
  open: boolean;
  crews: CrewRecord[];
  people: DirectoryPerson[];
  canManage: boolean;
  onClose: () => void;
  onCreate: (name: string, memberIds: string[]) => Promise<CrewResult>;
  onEdit: (id: string, name: string, memberIds: string[]) => Promise<CrewResult>;
  onRemove: (id: string) => Promise<{ ok: boolean; error?: string }>;
}

export const CrewManagerSheet: React.FC<Props> = ({
  open,
  crews,
  people,
  canManage,
  onClose,
  onCreate,
  onEdit,
  onRemove
}) => {
  const [editingId, setEditingId] = useState<string | 'new' | null>(null);
  const [name, setName] = useState('');
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);

  const staff = useMemo(
    () =>
      people
        .filter((person) => person.role !== 'client')
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [people]
  );
  const nameById = useMemo(() => {
    const map = new Map<string, string>();
    people.forEach((person) => map.set(person.id, person.fullName));
    return map;
  }, [people]);

  useEffect(() => {
    if (!open) {
      setEditingId(null);
      setName('');
      setMemberIds([]);
      setBusy(false);
      setError(null);
      setPendingRemoveId(null);
      setRemoveBusy(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const startNew = () => {
    setEditingId('new');
    setName('');
    setMemberIds([]);
    setError(null);
    setPendingRemoveId(null);
  };

  const startEdit = (crew: CrewRecord) => {
    setEditingId(crew.id);
    setName(crew.name);
    setMemberIds([...crew.memberIds]);
    setError(null);
    setPendingRemoveId(null);
  };

  const toggleMember = (id: string) => {
    setMemberIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canManage || !editingId) return;
    setBusy(true);
    setError(null);
    const res =
      editingId === 'new'
        ? await onCreate(name, memberIds)
        : await onEdit(editingId, name, memberIds);
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Unable to save the crew.');
      return;
    }
    setEditingId(null);
    setName('');
    setMemberIds([]);
  };

  const handleRemove = async (id: string) => {
    if (!canManage) return;
    setRemoveBusy(true);
    setError(null);
    const res = await onRemove(id);
    setRemoveBusy(false);
    if (!res.ok) {
      setError(res.error || 'Unable to remove the crew.');
      return;
    }
    setPendingRemoveId(null);
    if (editingId === id) setEditingId(null);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Crews"
      className="fixed inset-0 z-[80] bg-ink/65 flex items-end sm:items-center justify-center sm:p-4 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto rounded-t-lg sm:rounded-lg bg-surface border border-line "
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sticky top-0 z-10 bg-surface border-b border-line px-4 py-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-cobalt shrink-0" />
              <h2 className="text-sm font-bold text-ink">Crews</h2>
            </div>
            <p className="text-xs text-muted mt-0.5">
              Rename a crew, change its people, or remove it.
            </p>
            <p className="text-xs text-muted mt-0.5">Who can edit: Owner / Admin and PM</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close crews"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-muted hover:text-ink hover:bg-raised cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3 space-y-3 text-xs">
          {!canManage ? (
            <div className="rounded-lg border border-line bg-paper px-3 py-2.5 text-xs text-muted">
              Only Owner / Admin and PM can change crews.
            </div>
          ) : editingId === null ? (
            <>
              <button
                type="button"
                onClick={startNew}
                className="w-full min-h-[42px] rounded-lg bg-cobalt text-white font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                New crew
              </button>

              {crews.length === 0 ? (
                <div className="rounded-xl border border-line bg-surface px-3 py-4 text-center text-muted">
                  No crews yet. Make a named group of people when you need one.
                </div>
              ) : (
                <div className="rounded-xl border border-line bg-surface divide-y divide-line overflow-hidden">
                  {crews.map((crew) => {
                    const names = crew.memberIds
                      .map((id) => nameById.get(id))
                      .filter((value): value is string => Boolean(value));
                    const confirming = pendingRemoveId === crew.id;
                    return (
                      <div key={crew.id} className="px-3 py-2.5 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[13px] font-semibold text-ink truncate">
                              {crew.name}
                            </div>
                            <div className="text-xs text-muted truncate">
                              {names.length > 0 ? names.join(', ') : 'No people yet'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => startEdit(crew)}
                              aria-label={`Edit ${crew.name}`}
                              className="min-h-[36px] min-w-[36px] rounded-lg border border-line text-ink-2 inline-flex items-center justify-center cursor-pointer hover:bg-raised"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingRemoveId(crew.id)}
                              aria-label={`Remove ${crew.name}`}
                              className="min-h-[36px] min-w-[36px] rounded-lg border border-line text-danger inline-flex items-center justify-center cursor-pointer hover:bg-danger/10"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        {confirming && (
                          <div className="rounded-lg border border-danger/30 bg-danger/10 p-2.5 space-y-2">
                            <div className="text-xs text-danger">
                              Remove {crew.name}? Jobs assigned to this crew become unassigned.
                            </div>
                            <div className="flex gap-2 justify-end">
                              <button
                                type="button"
                                onClick={() => setPendingRemoveId(null)}
                                className="min-h-[36px] px-3 rounded-lg border border-line text-ink-2 font-semibold cursor-pointer"
                              >
                                Keep
                              </button>
                              <button
                                type="button"
                                disabled={removeBusy}
                                onClick={() => handleRemove(crew.id)}
                                className="min-h-[36px] px-3 rounded-lg bg-danger text-white font-semibold disabled:opacity-50 cursor-pointer"
                              >
                                {removeBusy ? 'Removing...' : 'Remove crew'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <form onSubmit={handleSave} className="space-y-2.5">
              <div>
                <label className="block text-xs font-semibold text-ink-2 mb-1">
                  Crew name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="e.g. Site Crew A"
                  className="w-full min-h-[42px] px-3 rounded-lg border border-line bg-surface text-sm text-ink focus:outline-none focus:border-cobalt"
                />
              </div>
              <div>
                <div className="text-xs font-semibold text-ink-2 mb-1">
                  People in this crew
                </div>
                {staff.length === 0 ? (
                  <div className="rounded-lg border border-line bg-paper px-3 py-2 text-xs text-muted">
                    No active staff yet.
                  </div>
                ) : (
                  <div className="max-h-48 overflow-y-auto rounded-lg border border-line bg-surface divide-y divide-line">
                    {staff.map((person) => {
                      const checked = memberIds.includes(person.id);
                      return (
                        <button
                          key={person.id}
                          type="button"
                          onClick={() => toggleMember(person.id)}
                          className={`w-full min-h-[42px] px-2.5 py-1.5 flex items-center gap-2 text-left cursor-pointer ${
                            checked ? 'bg-cobalt/10' : 'hover:bg-raised'
                          }`}
                        >
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-cobalt border-cobalt text-white'
                                : 'border-line bg-surface'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </span>
                          <span className="text-[12px] text-ink truncate">{person.fullName}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              {error && (
                <div className="rounded-lg border border-danger/30 bg-danger/10 px-2.5 py-2 text-xs text-danger">
                  {error}
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="min-h-[40px] px-3 rounded-lg border border-line text-ink-2 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[40px] px-3 rounded-lg bg-cobalt text-white font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'Saving...' : editingId === 'new' ? 'Save crew' : 'Save changes'}
                </button>
              </div>
            </form>
          )}

          {editingId === null && error && (
            <div className="rounded-lg border border-danger/30 bg-danger/10 px-2.5 py-2 text-xs text-danger">
              {error}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
