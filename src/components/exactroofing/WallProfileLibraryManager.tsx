import React, { useMemo, useRef, useState } from 'react';
import {
  Building2,
  Check,
  Download,
  FileUp,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  X
} from 'lucide-react';
import type { MasterPricingCatalogue } from '../../types/crm';
import { useAuth } from '../../contexts/AuthContext';
import { canEditPricingCatalogue, ROLE_LABELS } from '../../lib/authority';
import {
  createDefaultWallProfiles,
  DEFAULT_PROFILE_SUPPLIERS,
  DEFAULT_ROOF_PROFILE_IDS,
  normaliseSupplierContact,
  normaliseWallProfile,
  PROFILE_APPLICATION_LABELS,
  PROFILE_APPLICATION_OPTIONS,
  ROOF_FAMILY_LABELS,
  ROOF_FAMILY_OPTIONS,
  WALL_PROFILE_CATEGORY_LABELS,
  WALL_PROFILE_CATEGORY_OPTIONS,
  WALL_PROFILE_FINISH_LABELS,
  WALL_PROFILE_FINISH_OPTIONS,
  type ProfileApplication,
  type RoofProfileFamilyKey,
  type SupplierContact,
  type WallProfile,
  type WallProfileCategory,
  type WallProfileFinish
} from '../../types/wallProfiles';
import {
  ensureDefaultWallProfiles,
  mergeWallProfilesIntoLibrary,
  readProfileSuppliersFromCatalogue,
  readWallProfilesFromCatalogue,
  removeSupplierFromList,
  removeWallProfileFromList,
  setActiveWallProfiles,
  supplierForProfile,
  upsertSupplierInList,
  upsertWallProfileToList,
  writeCachedWallProfiles
} from '../../utils/wallProfileLibrary';
import {
  buildWallProfileCsvTemplate,
  parseWallProfileCsv,
  type WallProfileCsvPreview
} from '../../utils/wallProfileCsv';
import { formatLengthM } from '../../ui/measureFormat';
import { ACTIVE_WALL_ITEM_CLASS, IDLE_WALL_ITEM_CLASS } from './wallSelection';
import {
  Button,
  Card,
  CardHeader,
  Field,
  Input,
  PageHeader,
  Select,
  StatusChip,
  Textarea,
  cn
} from '../../ui/primitives';

interface Props {
  catalogue: MasterPricingCatalogue;
  onUpdateCatalogue: (updated: MasterPricingCatalogue) => void;
}

function slugId(prefix: string, text: string): string {
  const clean = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${prefix}-${clean || Date.now().toString(36)}`;
}

function listToText(list: number[] | undefined): string {
  return (list || []).join(', ');
}

function textToList(text: string): number[] {
  return Array.from(
    new Set(
      text
        .split(/[,;|\s]+/)
        .map((v) => Number(v))
        .filter((n) => Number.isFinite(n) && n >= 300 && n <= 20000)
        .map((n) => Math.round(n))
    )
  ).sort((a, b) => a - b);
}

function OnOffButton({
  label,
  on,
  disabled,
  onChange,
  testId,
  hint
}: {
  label: string;
  on: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  testId?: string;
  hint?: string;
}) {
  return (
    <div>
      <div className="text-xs font-semibold leading-4 text-ink-2">{label}</div>
      <div className="mt-1.5 flex items-center gap-1.5">
        <Button
          size="sm"
          variant={on ? 'primary' : 'secondary'}
          disabled={disabled}
          data-testid={testId ? `${testId}-on` : undefined}
          onClick={() => onChange(true)}
        >
          On
        </Button>
        <Button
          size="sm"
          variant={!on ? 'primary' : 'secondary'}
          disabled={disabled}
          data-testid={testId ? `${testId}-off` : undefined}
          onClick={() => onChange(false)}
        >
          Off
        </Button>
        <span className="ml-1 text-xs text-muted">{on ? 'Yes' : 'No'}</span>
      </div>
      {hint ? <p className="mt-1 text-xs leading-4 text-muted">{hint}</p> : null}
    </div>
  );
}

export const WallProfileLibraryManager: React.FC<Props> = ({ catalogue, onUpdateCatalogue }) => {
  const { activeRole } = useAuth();
  const canEdit = canEditPricingCatalogue(activeRole);
  const fileRef = useRef<HTMLInputElement>(null);

  const profiles = useMemo(() => readWallProfilesFromCatalogue(catalogue), [catalogue]);
  const suppliers = useMemo(() => readProfileSuppliersFromCatalogue(catalogue), [catalogue]);
  const priceBook = catalogue.priceBook || [];

  const [supplierDraft, setSupplierDraft] = useState<SupplierContact | null>(null);
  const [supplierError, setSupplierError] = useState('');
  const [draft, setDraft] = useState<WallProfile | null>(null);
  const [showMore, setShowMore] = useState(false);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);
  const [formError, setFormError] = useState('');
  const [message, setMessage] = useState('');
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [preview, setPreview] = useState<WallProfileCsvPreview | null>(null);
  const [importText, setImportText] = useState('');

  const persist = (nextProfiles: WallProfile[], nextSuppliers: SupplierContact[] = suppliers) => {
    const cleanProfiles = ensureDefaultWallProfiles(nextProfiles).map((p) => normaliseWallProfile(p));
    const cleanSuppliers = nextSuppliers.map((s) => normaliseSupplierContact(s));
    writeCachedWallProfiles(cleanProfiles);
    setActiveWallProfiles(cleanProfiles);
    onUpdateCatalogue({
      ...catalogue,
      wallProfiles: cleanProfiles,
      profileSuppliers: cleanSuppliers
    });
  };

  // ---------------- Suppliers ----------------

  const startNewSupplier = () => {
    if (!canEdit) return;
    setSupplierError('');
    setMessage('');
    setSupplierDraft(
      normaliseSupplierContact({
        id: `sup-${Date.now().toString(36)}`,
        name: '',
        contactName: '',
        phone: '',
        email: '',
        address: '',
        notes: '',
        isDefault: false
      })
    );
  };

  const startEditSupplier = (supplier: SupplierContact) => {
    if (!canEdit) return;
    setSupplierError('');
    setMessage('');
    setSupplierDraft({ ...supplier });
  };

  const saveSupplier = () => {
    if (!supplierDraft) return;
    const name = supplierDraft.name.trim();
    if (!name) {
      setSupplierError('Enter the supplier name first.');
      return;
    }
    const existed = suppliers.find((s) => s.id === supplierDraft.id);
    const clean = normaliseSupplierContact({ ...supplierDraft, name });
    const nextSuppliers = upsertSupplierInList(suppliers, clean);
    // Keep the supplier name on its profiles in step when the supplier is renamed.
    const nextProfiles = profiles.map((p) =>
      p.supplierId === clean.id || (existed && p.supplier.toLowerCase() === existed.name.toLowerCase())
        ? { ...p, supplierId: clean.id, supplier: clean.name }
        : p
    );
    persist(nextProfiles, nextSuppliers);
    setSupplierDraft(null);
    setSupplierError('');
    setMessage(`Saved supplier ${clean.name}.`);
  };

  const removeSupplier = (supplier: SupplierContact) => {
    if (!canEdit) return;
    const used = profiles.filter(
      (p) => supplierForProfile(p, suppliers)?.id === supplier.id
    );
    if (used.length > 0) {
      setMessage(
        `${supplier.name} still has ${used.length} profile${used.length === 1 ? '' : 's'}. Move or remove those profiles first.`
      );
      return;
    }
    persist(profiles, removeSupplierFromList(suppliers, supplier.id));
    setMessage(`Removed supplier ${supplier.name}.`);
  };

  // ---------------- Profiles ----------------

  const startNewProfile = (supplier?: SupplierContact) => {
    if (!canEdit) return;
    const base =
      createDefaultWallProfiles().find((p) => p.id === DEFAULT_ROOF_PROFILE_IDS.corrugate) ||
      createDefaultWallProfiles()[0];
    const chosen = supplier || suppliers[0];
    const next: WallProfile = normaliseWallProfile({
      ...base,
      id: `wp-${Date.now().toString(36)}`,
      name: '',
      supplier: chosen?.name || '',
      supplierId: chosen?.id,
      application: 'both',
      stockLengthsMm: [],
      priceBookItemIds: [],
      note: '',
      isSample: false,
      isDefault: false,
      roofFamily: 'corrugate',
      hiddenFixing: false,
      layRule: 'long_run',
      backLayAllowed: true,
      turn180Allowed: false,
      kerfMm: 3,
      minKeepLengthMm: 300,
      minKeepWidthMm: 300
    });
    setDraft(next);
    setShowMore(false);
    setFormError('');
    setMessage('');
  };

  const startEditProfile = (profile: WallProfile) => {
    if (!canEdit) return;
    setDraft({ ...profile, priceBookItemIds: [...(profile.priceBookItemIds || [])] });
    setShowMore(false);
    setFormError('');
    setMessage('');
  };

  const updateDraft = (patch: Partial<WallProfile>) => {
    setDraft((curr) => (curr ? { ...curr, ...patch } : curr));
  };

  const setHiddenFixing = (on: boolean) => {
    updateDraft({
      hiddenFixing: on,
      layRule: on ? 'hidden_fixing' : 'long_run',
      backLayAllowed: on ? false : true,
      ...(on ? { turn180Allowed: false } : {})
    });
  };

  const saveDraft = () => {
    if (!draft) return;
    const name = draft.name.trim();
    if (!name) {
      setFormError('Enter a profile name first.');
      return;
    }
    if (!(draft.coverWidthMm > 0)) {
      setFormError('Cover width must be more than 0 mm.');
      return;
    }
    const chosenSupplier = draft.supplierId
      ? suppliers.find((s) => s.id === draft.supplierId)
      : suppliers.find(
          (s) => s.name.toLowerCase() === (draft.supplier || '').trim().toLowerCase()
        );
    const clean = normaliseWallProfile({
      ...draft,
      name,
      supplier: chosenSupplier?.name || draft.supplier || '',
      supplierId: chosenSupplier?.id,
      isDefault: false
    });
    const next = upsertWallProfileToList(profiles, clean);
    persist(next);
    setDraft(null);
    setFormError('');
    setMessage(`Saved ${clean.name}. The Roof lay plan uses the new values now.`);
  };

  const removeProfile = (profile: WallProfile) => {
    if (!canEdit) return;
    if (profile.isDefault) {
      setMessage('Default profiles stay in the library. You can edit them instead.');
      return;
    }
    const next = removeWallProfileFromList(profiles, profile.id);
    persist(next);
    if (draft?.id === profile.id) setDraft(null);
    setConfirmRemoveId(null);
    setMessage(`Removed ${profile.name}.`);
  };

  const restoreDefaults = () => {
    if (!canEdit) return;
    const defaults = createDefaultWallProfiles();
    const existingIds = new Set(profiles.map((p) => p.id));
    const added = defaults.filter((p) => !existingIds.has(p.id));
    persist([...profiles, ...added], DEFAULT_PROFILE_SUPPLIERS.map(normaliseSupplierContact));
    setMessage(
      added.length > 0
        ? 'Restored the missing starter profiles and default suppliers. Edited defaults stay as you set them.'
        : 'All starter profiles are already in the library. Edited defaults stay as you set them.'
    );
  };

  // ---------------- CSV import ----------------

  const downloadTemplate = () => {
    const text = buildWallProfileCsvTemplate();
    if (typeof document === 'undefined') return;
    const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'supplier-profile-template.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleCsvText = (text: string) => {
    setImportText(text);
    setPreview(text.trim().length > 0 ? parseWallProfileCsv(text) : null);
  };

  const handleFile = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    handleCsvText(text);
  };

  const confirmImport = () => {
    if (!preview || !canEdit) return;
    const incoming = preview.rows
      .filter((r) => r.profile && r.status !== 'error')
      .map((r) => r.profile!)
      .filter((p): p is WallProfile => Boolean(p));
    if (incoming.length === 0) {
      setMessage('Nothing to import. Fix the rows marked as errors and preview again.');
      return;
    }
    // Create any supplier named in the file that is not in the library yet.
    let nextSuppliers = [...suppliers];
    const withSuppliers = incoming.map((p) => {
      const name = (p.supplier || '').trim();
      if (!name) return { ...p, supplierId: undefined };
      const hit = nextSuppliers.find((s) => s.name.toLowerCase() === name.toLowerCase());
      if (hit) return { ...p, supplierId: hit.id, supplier: hit.name };
      const created = normaliseSupplierContact({
        id: slugId('sup', name),
        name,
        notes: 'Added from a profile CSV import.'
      });
      nextSuppliers = [...nextSuppliers, created];
      return { ...p, supplierId: created.id, supplier: created.name };
    });
    const merged = mergeWallProfilesIntoLibrary(profiles, withSuppliers);
    persist(merged.profiles, nextSuppliers);
    setMessage(
      `Imported ${incoming.length} profile${incoming.length === 1 ? '' : 's'}: ${merged.added} new, ${merged.updated} updated.`
    );
    setPreview(null);
    setImportText('');
    if (fileRef.current) fileRef.current.value = '';
  };

  // ---------------- Grouping by supplier ----------------

  const groups = useMemo(() => {
    const out: Array<{ supplier?: SupplierContact; profiles: WallProfile[] }> = suppliers.map(
      (supplier) => ({
        supplier,
        profiles: profiles.filter((p) => supplierForProfile(p, suppliers)?.id === supplier.id)
      })
    );
    const loose = profiles.filter((p) => !supplierForProfile(p, suppliers));
    if (loose.length > 0) out.push({ profiles: loose });
    return out;
  }, [profiles, suppliers]);

  const importableCount = preview ? preview.okCount + preview.warningCount : 0;
  const linkedCount = (profile: WallProfile) => (profile.priceBookItemIds || []).length;

  return (
    <div className="space-y-4" data-testid="supplier-profile-library">
      <PageHeader
        title="Walls & profiles"
        description="What it does: keeps the wall and roof profiles that Measure, the roof engine and the offcut pool read. Needs: a supplier, a profile name and a cover width. Next: pick the profile in Wall Elevation or the Roof lay screen."
        actions={
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <Button variant="secondary" size="sm" onClick={downloadTemplate}>
              <Download className="h-3.5 w-3.5" />
              CSV template
            </Button>
            {canEdit ? (
              <>
                <Button variant="primary" size="sm" onClick={startNewSupplier} data-testid="add-supplier">
                  <Building2 className="h-3.5 w-3.5" />
                  Add supplier
                </Button>
                <Button variant="secondary" size="sm" onClick={() => startNewProfile()} data-testid="add-profile">
                  <Plus className="h-3.5 w-3.5" />
                  Add profile
                </Button>
                <Button variant="ghost" size="sm" onClick={restoreDefaults}>
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restore starters
                </Button>
              </>
            ) : null}
          </div>
        }
      />

      <div
        className="rounded-lg border border-line bg-surface px-3.5 py-2.5 text-xs leading-5 text-ink-2"
        data-testid="wall-profile-purpose"
      >
        <span className="font-bold text-ink">Wall profiles.</span> A profile sets cover width, fixing rule and keep sizes for every wall face. Needs a name and a cover width; the rest starts safe. Next: choose a profile in Wall Elevation.
      </div>

      {!canEdit ? (
        <Card className="border-warning/40">
          <p className="text-xs font-semibold text-ink-2">
            Your role ({ROLE_LABELS[activeRole]}) can pick profiles but not change the library. Ask
            an Admin to add or edit suppliers and profiles.
          </p>
        </Card>
      ) : null}

      {message ? (
        <div
          className="rounded-md border border-line bg-raised px-3 py-2 text-xs font-semibold text-ink-2"
          data-testid="library-message"
        >
          {message}
        </div>
      ) : null}

      {/* Supplier form */}
      {supplierDraft ? (
        <Card className="border-cobalt/40" data-testid="supplier-form">
          <CardHeader
            title={suppliers.some((s) => s.id === supplierDraft.id) ? 'Edit supplier' : 'Add supplier'}
            meta="Name and contact details. Profiles sit under their supplier."
            action={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSupplierDraft(null);
                  setSupplierError('');
                }}
                aria-label="Close supplier form"
              >
                <X className="h-4 w-4" />
              </Button>
            }
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Supplier name" required error={supplierError || undefined}>
              <Input
                data-testid="supplier-name"
                value={supplierDraft.name}
                onChange={(e) => setSupplierDraft({ ...supplierDraft, name: e.target.value })}
                placeholder="For example: Roofing Direct"
              />
            </Field>
            <Field label="Contact person">
              <Input
                value={supplierDraft.contactName}
                onChange={(e) => setSupplierDraft({ ...supplierDraft, contactName: e.target.value })}
                placeholder="Name of rep"
              />
            </Field>
            <Field label="Phone">
              <Input
                type="tel"
                value={supplierDraft.phone}
                onChange={(e) => setSupplierDraft({ ...supplierDraft, phone: e.target.value })}
                placeholder="021 000 0000"
              />
            </Field>
            <Field label="Email">
              <Input
                type="email"
                value={supplierDraft.email}
                onChange={(e) => setSupplierDraft({ ...supplierDraft, email: e.target.value })}
                placeholder="sales@supplier.co.nz"
              />
            </Field>
            <Field label="Address">
              <Input
                value={supplierDraft.address}
                onChange={(e) => setSupplierDraft({ ...supplierDraft, address: e.target.value })}
                placeholder="Branch or yard address"
              />
            </Field>
            <Field label="Notes">
              <Input
                value={supplierDraft.notes}
                onChange={(e) => setSupplierDraft({ ...supplierDraft, notes: e.target.value })}
                placeholder="Account number or lead time"
              />
            </Field>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="primary" onClick={saveSupplier} data-testid="save-supplier">
              <Check className="h-4 w-4" />
              Save supplier
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setSupplierDraft(null);
                setSupplierError('');
              }}
            >
              Cancel
            </Button>
          </div>
        </Card>
      ) : null}

      {/* Profile form */}
      {draft ? (
        <Card className="border-cobalt/40" data-testid="profile-form">
          <CardHeader
            title="Wall details"
            meta={`${profiles.some((p) => p.id === draft.id) ? 'Edit profile' : 'New profile'}. Required: name and cover width. The rest starts from safe default values.`}
            action={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setDraft(null);
                  setFormError('');
                }}
                aria-label="Close profile form"
              >
                <X className="h-4 w-4" />
              </Button>
            }
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Profile name" required>
              <Input
                data-testid="profile-name"
                value={draft.name}
                onChange={(e) => updateDraft({ name: e.target.value })}
                placeholder="For example: Corrugate 762"
              />
            </Field>
            <Field label="Supplier">
              <Select
                data-testid="profile-supplier"
                value={draft.supplierId || ''}
                onChange={(e) => {
                  const hit = suppliers.find((s) => s.id === e.target.value);
                  updateDraft({ supplierId: hit?.id, supplier: hit?.name || '' });
                }}
              >
                <option value="">No supplier</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Use on" hint="Roof, wall, or both.">
              <Select
                data-testid="profile-application"
                value={draft.application}
                onChange={(e) => updateDraft({ application: e.target.value as ProfileApplication })}
              >
                {PROFILE_APPLICATION_OPTIONS.map((a) => (
                  <option key={a} value={a}>
                    {PROFILE_APPLICATION_LABELS[a]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Roof family" hint="Used to pick this profile on a roof job.">
              <Select
                data-testid="profile-roof-family"
                value={draft.roofFamily || ''}
                disabled={draft.application === 'wall'}
                onChange={(e) =>
                  updateDraft({
                    roofFamily: (e.target.value || undefined) as RoofProfileFamilyKey | undefined
                  })
                }
              >
                <option value="">Not a roof profile</option>
                {ROOF_FAMILY_OPTIONS.map((f) => (
                  <option key={f} value={f}>
                    {ROOF_FAMILY_LABELS[f]}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Cover width (mm)" required>
              <Input
                type="number"
                inputMode="decimal"
                data-testid="profile-cover"
                value={draft.coverWidthMm}
                onChange={(e) => updateDraft({ coverWidthMm: Number(e.target.value) })}
              />
            </Field>
            <Field label="Stock or coil lengths (mm)" hint="Comma list, e.g. 4800, 6000. Leave blank to form to cut length.">
              <Input
                data-testid="profile-stock"
                value={listToText(draft.stockLengthsMm)}
                onChange={(e) => updateDraft({ stockLengthsMm: textToList(e.target.value) })}
                placeholder="Blank = cut to length"
              />
            </Field>
            <Field label="Colour name">
              <Input
                data-testid="profile-colour-name"
                value={draft.colourName}
                onChange={(e) => updateDraft({ colourName: e.target.value })}
              />
            </Field>
            <Field label="Colour code">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="inline-block h-10 w-10 shrink-0 rounded-md border border-line-strong"
                  style={{ backgroundColor: draft.colourHex }}
                />
                <Input
                  value={draft.colourHex}
                  onChange={(e) => updateDraft({ colourHex: e.target.value })}
                  placeholder="#3b3f3e"
                />
              </div>
            </Field>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 rounded-md border border-line bg-raised p-3 sm:grid-cols-2 lg:grid-cols-4">
            <OnOffButton
              label="Hidden fixing"
              on={draft.hiddenFixing}
              onChange={setHiddenFixing}
              testId="profile-hidden-fixing"
              hint="On: first full sheet at one end, one direction, no back-lay."
            />
            <Field label="Lay rule" hint="Follows the hidden fixing switch.">
              <Select
                data-testid="profile-lay-rule"
                value={draft.hiddenFixing ? 'hidden_fixing' : 'long_run'}
                onChange={(e) => setHiddenFixing(e.target.value === 'hidden_fixing')}
              >
                <option value="long_run">Long-run</option>
                <option value="hidden_fixing">Hidden-fixing</option>
              </Select>
            </Field>
            <OnOffButton
              label="Back-lay allowed"
              on={!draft.hiddenFixing && draft.backLayAllowed}
              disabled={draft.hiddenFixing}
              onChange={(on) => updateDraft({ backLayAllowed: on })}
              testId="profile-back-lay"
              hint={draft.hiddenFixing ? 'Always off for hidden fixing.' : 'Back-lay from a full sheet.'}
            />
            <OnOffButton
              label="180 ° turn allowed"
              on={draft.turn180Allowed && !draft.hiddenFixing}
              disabled={draft.hiddenFixing}
              onChange={(on) => updateDraft({ turn180Allowed: on })}
              testId="profile-turn-180"
              hint={draft.hiddenFixing ? 'Always off for hidden fixing.' : 'Turn a remnant end for end.'}
            />
            <Field label="Kerf per cut (mm)">
              <Input
                type="number"
                inputMode="decimal"
                step="0.1"
                data-testid="profile-kerf"
                value={draft.kerfMm}
                onChange={(e) => updateDraft({ kerfMm: Number(e.target.value) })}
              />
            </Field>
            <Field label="Minimum keep length (mm)">
              <Input
                type="number"
                inputMode="decimal"
                data-testid="profile-min-keep-length"
                value={draft.minKeepLengthMm}
                onChange={(e) => updateDraft({ minKeepLengthMm: Number(e.target.value) })}
              />
            </Field>
            <Field label="Minimum keep width (mm)">
              <Input
                type="number"
                inputMode="decimal"
                data-testid="profile-min-keep-width"
                value={draft.minKeepWidthMm}
                onChange={(e) => updateDraft({ minKeepWidthMm: Number(e.target.value) })}
              />
            </Field>
            <Field label="Price book links">
              <div className="rounded-md border border-line-strong bg-surface p-2">
                {priceBook.length === 0 ? (
                  <p className="text-xs text-muted">No price book rows yet.</p>
                ) : (
                  <div className="max-h-36 space-y-1 overflow-y-auto" data-testid="profile-price-links">
                    {priceBook.map((item) => {
                      const linked = (draft.priceBookItemIds || []).includes(item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            const curr = draft.priceBookItemIds || [];
                            updateDraft({
                              priceBookItemIds: linked
                                ? curr.filter((id) => id !== item.id)
                                : [...curr, item.id]
                            });
                          }}
                          className={cn(
                            'flex min-h-[36px] w-full items-center gap-2 rounded border px-2 py-1 text-left text-xs',
                            linked
                              ? 'border-cobalt bg-cobalt-tint text-ink'
                              : 'border-line bg-surface text-ink-2 hover:bg-raised'
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border',
                              linked ? 'border-cobalt bg-cobalt text-white' : 'border-line-strong'
                            )}
                          >
                            {linked ? <Check className="h-3 w-3" /> : null}
                          </span>
                          <span className="min-w-0 flex-1 truncate">
                            {item.name}
                            {item.supplier ? ` · ${item.supplier}` : ''}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
                <p className="mt-1 text-xs text-muted">
                  {linkedCount(draft)} linked. Tap to link or unlink a price book row.
                </p>
              </div>
            </Field>
          </div>

          <div className="mt-3">
            <Button variant="secondary" size="sm" onClick={() => setShowMore((v) => !v)}>
              {showMore ? 'Hide wall and quote details' : 'More wall and quote details'}
            </Button>
          </div>

          {showMore ? (
            <div className="mt-3 grid grid-cols-1 gap-3 border-t border-line pt-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Category">
                <Select
                  value={draft.category}
                  onChange={(e) => updateDraft({ category: e.target.value as WallProfileCategory })}
                >
                  {WALL_PROFILE_CATEGORY_OPTIONS.map((c) => (
                    <option key={c} value={c}>
                      {WALL_PROFILE_CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Wall direction">
                <Select
                  value={draft.direction}
                  onChange={(e) =>
                    updateDraft({ direction: e.target.value === 'vertical' ? 'vertical' : 'horizontal' })
                  }
                >
                  <option value="horizontal">Horizontal</option>
                  <option value="vertical">Vertical</option>
                </Select>
              </Field>
              <Field label="Thickness (mm)">
                <Input
                  type="number"
                  step="0.1"
                  value={draft.sheetThicknessMm}
                  onChange={(e) => updateDraft({ sheetThicknessMm: Number(e.target.value) })}
                />
              </Field>
              <Field label="Course height (mm)">
                <Input
                  type="number"
                  value={draft.courseHeightMm}
                  onChange={(e) => updateDraft({ courseHeightMm: Number(e.target.value) })}
                />
              </Field>
              <Field label="End lap (mm)">
                <Input
                  type="number"
                  value={draft.endLapMm}
                  onChange={(e) => updateDraft({ endLapMm: Number(e.target.value) })}
                />
              </Field>
              <Field label="Rib height (mm)">
                <Input
                  type="number"
                  value={draft.ribHeightMm}
                  onChange={(e) => updateDraft({ ribHeightMm: Number(e.target.value) })}
                />
              </Field>
              <Field label="Rib centres (mm)">
                <Input
                  type="number"
                  value={draft.ribCentresMm}
                  onChange={(e) => updateDraft({ ribCentresMm: Number(e.target.value) })}
                />
              </Field>
              <Field label="Finish">
                <Select
                  value={draft.finish}
                  onChange={(e) => updateDraft({ finish: e.target.value as WallProfileFinish })}
                >
                  {WALL_PROFILE_FINISH_OPTIONS.map((f) => (
                    <option key={f} value={f}>
                      {WALL_PROFILE_FINISH_LABELS[f]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Price per lm (NZD)">
                <Input
                  type="number"
                  step="0.01"
                  value={draft.pricePerLm}
                  onChange={(e) => updateDraft({ pricePerLm: Number(e.target.value) })}
                />
              </Field>
              <Field label="Flashing per lm (NZD)">
                <Input
                  type="number"
                  step="0.01"
                  value={draft.flashingRatePerLm}
                  onChange={(e) => updateDraft({ flashingRatePerLm: Number(e.target.value) })}
                />
              </Field>
              <Field label="Batten rate per lm (NZD)">
                <Input
                  type="number"
                  step="0.01"
                  value={draft.battenRatePerLm}
                  onChange={(e) => updateDraft({ battenRatePerLm: Number(e.target.value) })}
                />
              </Field>
              <Field label="Cavity rate per m² (NZD)">
                <Input
                  type="number"
                  step="0.01"
                  value={draft.cavityRatePerM2}
                  onChange={(e) => updateDraft({ cavityRatePerM2: Number(e.target.value) })}
                />
              </Field>
              <Field label="Cavity depth (mm)">
                <Input
                  type="number"
                  value={draft.cavityDepthMm}
                  onChange={(e) => updateDraft({ cavityDepthMm: Number(e.target.value) })}
                />
              </Field>
              <Field label="Batten width (mm)">
                <Input
                  type="number"
                  value={draft.battenWidthMm}
                  onChange={(e) => updateDraft({ battenWidthMm: Number(e.target.value) })}
                />
              </Field>
              <Field label="Batten depth (mm)">
                <Input
                  type="number"
                  value={draft.battenDepthMm}
                  onChange={(e) => updateDraft({ battenDepthMm: Number(e.target.value) })}
                />
              </Field>
              <Field label="Batten centres (mm)">
                <Input
                  type="number"
                  value={draft.battenCentresMm}
                  onChange={(e) => updateDraft({ battenCentresMm: Number(e.target.value) })}
                />
              </Field>
              <Field label="Fixings per m²">
                <Input
                  type="number"
                  step="0.1"
                  value={draft.fixingsPerM2}
                  onChange={(e) => updateDraft({ fixingsPerM2: Number(e.target.value) })}
                />
              </Field>
              <Field label="Waste allowance (%)">
                <Input
                  type="number"
                  step="0.5"
                  value={draft.wasteAllowancePercent}
                  onChange={(e) => updateDraft({ wasteAllowancePercent: Number(e.target.value) })}
                />
              </Field>
              <Field label="Underlay">
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant={draft.underlay !== false ? 'primary' : 'secondary'}
                    onClick={() => updateDraft({ underlay: true })}
                  >
                    On
                  </Button>
                  <Button
                    size="sm"
                    variant={draft.underlay === false ? 'primary' : 'secondary'}
                    onClick={() => updateDraft({ underlay: false })}
                  >
                    Off
                  </Button>
                </div>
              </Field>
              <Field label="Notes" className="sm:col-span-2 lg:col-span-4">
                <Textarea
                  rows={2}
                  value={draft.note || ''}
                  onChange={(e) => updateDraft({ note: e.target.value })}
                  placeholder="Anything the team should know about this profile."
                  className="min-h-[64px]"
                />
              </Field>
            </div>
          ) : null}

          {formError ? (
            <p className="mt-3 text-xs font-semibold text-danger" role="alert" data-testid="profile-form-error">
              {formError}
            </p>
          ) : null}

          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="primary" onClick={saveDraft} data-testid="save-profile">
              <Check className="h-4 w-4" />
              Save profile
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setDraft(null);
                setFormError('');
              }}
            >
              Cancel
            </Button>
          </div>
        </Card>
      ) : null}

      {/* Walls: suppliers with their wall profiles */}
      <div className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-bold text-ink">Walls</h2>
          <span className="text-xs text-muted">Select a profile row to mark it active. Edit opens Wall details.</span>
        </div>
        {groups.map((group) => {
          const sup = group.supplier;
          const key = sup?.id || 'unassigned';
          return (
            <Card key={key} data-testid={`supplier-group-${key}`}>
              <div className="flex flex-col gap-2 border-b border-line pb-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-sm font-semibold text-ink">
                      {sup?.name || 'Unassigned profiles'}
                    </h3>
                    {sup?.isDefault ? <StatusChip tone="neutral">starter</StatusChip> : null}
                    <span className="text-xs text-muted">
                      {group.profiles.length} profile{group.profiles.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  {sup ? (
                    <p className="mt-1 break-words text-xs leading-5 text-muted">
                      {[sup.contactName, sup.phone, sup.email, sup.address]
                        .filter(Boolean)
                        .join(' · ') || 'No contact details yet.'}
                      {sup.notes ? ` — ${sup.notes}` : ''}
                    </p>
                  ) : (
                    <p className="mt-1 text-xs text-muted">
                      These profiles have no supplier. Edit a profile to pick one.
                    </p>
                  )}
                </div>
                {canEdit ? (
                  <div className="flex flex-wrap gap-1.5">
                    {sup ? (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => startEditSupplier(sup)}
                          data-testid={`edit-supplier-${sup.id}`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit supplier
                        </Button>
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => startNewProfile(sup)}
                          data-testid={`add-profile-${sup.id}`}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add profile
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => removeSupplier(sup)}
                          aria-label={`Remove supplier ${sup.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {group.profiles.length === 0 ? (
                <p className="pt-3 text-xs text-muted">
                  No profiles under this supplier yet. Use Add profile.
                </p>
              ) : (
                <div className="divide-y divide-line">
                  {group.profiles.map((p) => {
                    const active = activeProfileId === p.id;
                    return (
                    <div
                      key={p.id}
                      role="button"
                      tabIndex={0}
                      aria-current={active ? 'true' : undefined}
                      onClick={() => setActiveProfileId(p.id)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          setActiveProfileId(p.id);
                        }
                      }}
                      className={`flex flex-col gap-2 rounded-r-md py-3 pl-2.5 pr-1 sm:flex-row sm:items-start sm:justify-between ${
                        active ? ACTIVE_WALL_ITEM_CLASS : IDLE_WALL_ITEM_CLASS
                      }`}
                      data-testid={`profile-row-${p.id}`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            aria-hidden="true"
                            className="inline-block h-3.5 w-3.5 shrink-0 rounded-sm border border-line-strong"
                            style={{ backgroundColor: p.colourHex }}
                          />
                          <span className="text-sm font-semibold text-ink">{p.name}</span>
                          {p.isDefault ? <StatusChip tone="neutral">default</StatusChip> : null}
                          {p.isSample ? <StatusChip tone="due">sample</StatusChip> : null}
                          <StatusChip tone="neutral">
                            {PROFILE_APPLICATION_LABELS[p.application]}
                          </StatusChip>
                          {p.hiddenFixing ? (
                            <StatusChip tone="info">hidden fixing</StatusChip>
                          ) : null}
                        </div>
                        <p className="mt-1 break-words text-xs leading-5 text-muted">
                          Cover {formatLengthM(p.coverWidthMm / 1000)} · kerf {formatLengthM(p.kerfMm / 1000)} · min keep{' '}
                          {formatLengthM(p.minKeepLengthMm / 1000)} × {formatLengthM(p.minKeepWidthMm / 1000)} ·{' '}
                          {p.stockLengthsMm.length > 0
                            ? `stock ${p.stockLengthsMm.map((mm) => formatLengthM(mm / 1000)).join(' / ')}`
                            : 'cut to length'}{' '}
                          · {p.colourName} ·{' '}
                          {p.hiddenFixing
                            ? 'hidden fixing, no back-lay'
                            : p.backLayAllowed
                            ? 'back-lay allowed'
                            : 'no back-lay'}
                          {p.turn180Allowed ? ' · 180° turn allowed' : ''}
                          {linkedCount(p) > 0 ? ` · ${linkedCount(p)} price book link${linkedCount(p) === 1 ? '' : 's'}` : ''}
                        </p>
                      </div>
                      {canEdit ? (
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => startEditProfile(p)}
                            data-testid={`edit-profile-${p.id}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                          {confirmRemoveId === p.id ? (
                            <>
                              <Button
                                size="sm"
                                variant="danger"
                                onClick={() => removeProfile(p)}
                                data-testid={`confirm-remove-${p.id}`}
                              >
                                Remove
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setConfirmRemoveId(null)}
                              >
                                Cancel
                              </Button>
                            </>
                          ) : (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={p.isDefault}
                              title={
                                p.isDefault
                                  ? 'Default profiles stay in the library. Edit it instead.'
                                  : 'Remove profile'
                              }
                              onClick={() => setConfirmRemoveId(p.id)}
                              data-testid={`remove-profile-${p.id}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Remove
                            </Button>
                          )}
                        </div>
                      ) : null}
                    </div>
                    );
                  })}
                </div>
              )}
            </Card>
          );
        })}
      </div>

      {/* CSV import */}
      <Card data-testid="profile-csv-import">
        <CardHeader
          title="Import supplier profiles (CSV)"
          meta="Download the template, fill your rows, preview here, then import. Bad rows stay out and keep a plain reason."
          action={
            canEdit ? (
              <label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-md border border-line-strong bg-surface px-3 text-xs font-semibold text-ink hover:bg-raised md:h-8">
                <FileUp className="h-3.5 w-3.5" />
                Choose CSV
                <input
                  ref={fileRef}
                  type="file"
                  accept=".csv,text/csv,text/plain"
                  className="hidden"
                  data-testid="csv-file"
                  onChange={(e) => void handleFile(e.target.files?.[0] || null)}
                />
              </label>
            ) : null
          }
        />

        {canEdit ? (
          <Field label="Or paste CSV rows" hint="Header row plus one profile per line. Preview shows every row before anything saves.">
            <Textarea
              value={importText}
              data-testid="csv-text"
              onChange={(e) => handleCsvText(e.target.value)}
              placeholder="name,supplier,cover_width_mm,stock_lengths_mm,kerf_mm,hidden_fixing,roof_family"
              className="min-h-[96px] font-mono text-xs"
            />
          </Field>
        ) : null}

        {preview ? (
          <div className="mt-3 space-y-2" data-testid="csv-preview">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <StatusChip tone="done">{preview.okCount} ready</StatusChip>
              <StatusChip tone="due">{preview.warningCount} with warnings</StatusChip>
              <StatusChip tone="blocked">{preview.errorCount} cannot import</StatusChip>
              <span className="text-muted">
                Columns found: {preview.headersFound.join(', ') || 'none'}
              </span>
            </div>
            {preview.missingColumns.length > 0 ? (
              <p className="text-xs font-semibold text-danger">
                Missing required columns: {preview.missingColumns.join(', ')}
              </p>
            ) : null}
            <div className="space-y-1.5">
              {preview.rows.map((row) => (
                <div
                  key={`pv-${row.line}`}
                  className={cn(
                    'rounded-md border px-2.5 py-2 text-xs',
                    row.status === 'ok'
                      ? 'border-line bg-raised'
                      : row.status === 'warning'
                      ? 'border-warning/40 bg-raised'
                      : 'border-danger/40 bg-danger-tint/40'
                  )}
                  data-testid={`csv-row-${row.line}`}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-muted">Line {row.line}</span>
                    <span className="font-semibold text-ink">{row.name}</span>
                    <StatusChip
                      tone={
                        row.status === 'ok' ? 'done' : row.status === 'warning' ? 'due' : 'blocked'
                      }
                    >
                      {row.status === 'ok' ? 'ready' : row.status === 'warning' ? 'warning' : 'error'}
                    </StatusChip>
                    {row.profile ? (
                      <span className="text-muted">
                        Cover {formatLengthM(row.profile.coverWidthMm / 1000)} ·{' '}
                        {row.profile.hiddenFixing ? 'hidden fixing' : 'long-run'} ·{' '}
                        {row.profile.stockLengthsMm.length > 0
                          ? `stock ${row.profile.stockLengthsMm.map((mm) => formatLengthM(mm / 1000)).join(' / ')}`
                          : 'cut to length'}
                      </span>
                    ) : null}
                  </div>
                  {row.messages.length > 0 ? (
                    <ul className="mt-1 space-y-0.5 text-xs leading-4 text-ink-2">
                      {row.messages.map((m, i) => (
                        <li key={i}>{m}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ))}
            </div>
            {canEdit ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  onClick={confirmImport}
                  disabled={importableCount === 0}
                  data-testid="csv-import-confirm"
                >
                  <Check className="h-4 w-4" />
                  Import {importableCount} profile{importableCount === 1 ? '' : 's'}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setPreview(null);
                    setImportText('');
                    if (fileRef.current) fileRef.current.value = '';
                  }}
                >
                  Cancel
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </Card>
    </div>
  );
};
