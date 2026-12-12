/**
 * Supplier register.
 *
 * Suppliers own one or more branches. A branch carries the commercial facts a
 * quote needs: lead time and freight. Staff edit the register in Settings; the
 * values are saved with the company settings so every device sees them.
 */

export interface SupplierBranch {
  id: string;
  /** Name used on material orders, e.g. "The Roofing Store (Albany)". */
  name: string;
  region: string;
  leadTimeDays: number;
  freightNZD: number;
  /** Freight is free at or above this goods value. 0 means never free. */
  freeFreightOverNZD: number;
  pickup: boolean;
}

export interface Supplier {
  id: string;
  name: string;
  active: boolean;
  branches: SupplierBranch[];
}

export const DEFAULT_SUPPLIERS: Supplier[] = [
  {
    id: 'sup-trs',
    name: 'The Roofing Store',
    active: true,
    branches: [
      {
        id: 'br-trs-albany',
        name: 'The Roofing Store (Albany)',
        region: 'Auckland',
        leadTimeDays: 2,
        freightNZD: 320,
        freeFreightOverNZD: 6000,
        pickup: true
      },
      {
        id: 'br-trs-east-tamaki',
        name: 'The Roofing Store (East Tamaki)',
        region: 'Auckland',
        leadTimeDays: 2,
        freightNZD: 320,
        freeFreightOverNZD: 6000,
        pickup: true
      },
      {
        id: 'br-trs-highbrook',
        name: 'The Roofing Store (Highbrook)',
        region: 'Auckland',
        leadTimeDays: 3,
        freightNZD: 340,
        freeFreightOverNZD: 6000,
        pickup: true
      },
      {
        id: 'br-trs-hamilton',
        name: 'The Roofing Store (Hamilton)',
        region: 'Waikato / Hamilton',
        leadTimeDays: 4,
        freightNZD: 420,
        freeFreightOverNZD: 7500,
        pickup: true
      }
    ]
  },
  {
    id: 'sup-archtech-workshop',
    name: 'Archtech Workshop',
    active: true,
    branches: [
      {
        id: 'br-archtech-workshop',
        name: 'Archtech Workshop (Folded Flashings)',
        region: 'Auckland',
        leadTimeDays: 5,
        freightNZD: 0,
        freeFreightOverNZD: 0,
        pickup: true
      }
    ]
  }
];

function toBranchName(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function toNumber(value: unknown, fallback: number, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function normalizeBranch(input: unknown, index: number): SupplierBranch | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Partial<SupplierBranch>;
  const name = toBranchName(raw.name);
  if (!name) return null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `br-custom-${index}-${name.replace(/\W+/g, '-').toLowerCase()}`,
    name,
    region: toBranchName(raw.region),
    leadTimeDays: Math.round(toNumber(raw.leadTimeDays, 2, 0, 365)),
    freightNZD: toNumber(raw.freightNZD, 0, 0, 100000),
    freeFreightOverNZD: toNumber(raw.freeFreightOverNZD, 0, 0, 1000000),
    pickup: Boolean(raw.pickup)
  };
}

export function normalizeSuppliers(input: unknown): Supplier[] {
  if (!Array.isArray(input)) return DEFAULT_SUPPLIERS.map((s) => ({ ...s, branches: s.branches.map((b) => ({ ...b })) }));

  const seenBranchNames = new Set<string>();
  const suppliers: Supplier[] = [];

  input.forEach((rawSupplier, supplierIndex) => {
    if (!rawSupplier || typeof rawSupplier !== 'object') return;
    const raw = rawSupplier as Partial<Supplier>;
    const name = toBranchName(raw.name);
    if (!name) return;
    const branches: SupplierBranch[] = [];
    (Array.isArray(raw.branches) ? raw.branches : []).forEach((rawBranch, branchIndex) => {
      const branch = normalizeBranch(rawBranch, branchIndex);
      if (!branch) return;
      const key = branch.name.toLowerCase();
      if (seenBranchNames.has(key)) return;
      seenBranchNames.add(key);
      branches.push(branch);
    });
    suppliers.push({
      id: typeof raw.id === 'string' && raw.id ? raw.id : `sup-custom-${supplierIndex}`,
      name,
      active: raw.active !== false,
      branches
    });
  });

  return suppliers.length > 0 ? suppliers : DEFAULT_SUPPLIERS.map((s) => ({ ...s, branches: s.branches.map((b) => ({ ...b })) }));
}

/** Branch names for order dropdowns, in register order. */
export function supplierBranchNames(suppliers: Supplier[], opts?: { activeOnly?: boolean }): string[] {
  const activeOnly = opts?.activeOnly !== false;
  return suppliers
    .filter((supplier) => (activeOnly ? supplier.active : true))
    .flatMap((supplier) => supplier.branches.map((branch) => branch.name.trim()))
    .filter(Boolean);
}

export function findSupplierBranch(
  suppliers: Supplier[],
  branchName: string
): { supplier: Supplier; branch: SupplierBranch } | null {
  for (const supplier of suppliers) {
    const branch = supplier.branches.find((b) => b.name === branchName);
    if (branch) return { supplier, branch };
  }
  return null;
}

/** Freight for a branch at a given goods value. */
export function freightForBranch(branch: SupplierBranch, goodsValueNZD: number): number {
  if (branch.pickup && branch.freightNZD === 0) return 0;
  if (branch.freeFreightOverNZD > 0 && goodsValueNZD >= branch.freeFreightOverNZD) return 0;
  return Math.max(0, branch.freightNZD);
}

/** Lead days for a named branch, or null when the branch is unknown. */
export function leadDaysForBranch(suppliers: Supplier[], branchName: string | undefined): number | null {
  if (!branchName) return null;
  const match = findSupplierBranch(suppliers, branchName);
  return match ? match.branch.leadTimeDays : null;
}

/** Freight for a named branch and goods value, or null when the branch is unknown. */
export function freightForBranchName(
  suppliers: Supplier[],
  branchName: string | undefined,
  goodsValueNZD: number
): number | null {
  if (!branchName) return null;
  const match = findSupplierBranch(suppliers, branchName);
  return match ? freightForBranch(match.branch, goodsValueNZD) : null;
}

/** Human label for a branch lead time, e.g. "3 business days". */
export function formatBranchLead(branch: SupplierBranch | null | undefined): string {
  if (!branch) return '';
  if (branch.leadTimeDays === 0) return 'Same day';
  return `${branch.leadTimeDays} business day${branch.leadTimeDays === 1 ? '' : 's'}`;
}
