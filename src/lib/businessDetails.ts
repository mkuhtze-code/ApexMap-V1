import type { BusinessBankAccount, CompanySettings } from './companySettings';
import { DEFAULT_BUSINESS_DETAILS, DEFAULT_PAYMENT_TERMS } from './companySettings';

/**
 * One resolved view of the business details printed on documents.
 * Missing values fall back to the existing safe defaults so old settings
 * and existing quotes never break.
 */
export interface BusinessDocumentBrand {
  tradingName: string;
  legalName: string;
  nzbn: string;
  gstNumber: string;
  gstPercent: number;
  address: string;
  addressLines: string[];
  phone: string;
  email: string;
  /** Custom logo only. Empty means use the existing Archtech logo asset. */
  logoUrl: string;
  hasCustomLogo: boolean;
  bankAccount: BusinessBankAccount;
  bankAccountLines: string[];
  hasBankDetails: boolean;
  paymentTerms: string;
  lbpName: string;
  lbpNumber: string;
  warrantyYears: number;
}

function clean(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function resolveBusinessDocumentBrand(settings: CompanySettings): BusinessDocumentBrand {
  const business = settings.businessDetails || DEFAULT_BUSINESS_DETAILS;
  const profile = settings.companyProfile;
  const tradingName = clean(profile?.tradeName) || 'Archtech Roofing';
  const legalName = clean(business.legalName) || tradingName;
  const address = clean(business.address);
  const addressLines = address
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const logoUrl = clean(business.logoUrl);
  const bank = business.bankAccount || DEFAULT_BUSINESS_DETAILS.bankAccount;
  const bankAccount: BusinessBankAccount = {
    accountName: clean(bank.accountName),
    bankName: clean(bank.bankName),
    branch: clean(bank.branch),
    accountNumber: clean(bank.accountNumber),
    suffix: clean(bank.suffix),
    paymentReference: clean(bank.paymentReference)
  };

  const bankAccountLines: string[] = [];
  if (bankAccount.accountName) {
    bankAccountLines.push(`Account name: ${bankAccount.accountName}`);
  }
  const bankParts = [bankAccount.bankName, bankAccount.branch].filter(Boolean);
  if (bankParts.length > 0) {
    bankAccountLines.push(`Bank: ${bankParts.join(' · ')}`);
  }
  const account = [bankAccount.accountNumber, bankAccount.suffix].filter(Boolean).join(' ');
  if (account) {
    bankAccountLines.push(`Account: ${account}`);
  }
  if (bankAccount.paymentReference) {
    bankAccountLines.push(`Reference: ${bankAccount.paymentReference}`);
  }

  const paymentTerms = clean(business.paymentTerms) || DEFAULT_PAYMENT_TERMS;

  return {
    tradingName,
    legalName,
    nzbn: clean(business.nzbn),
    gstNumber: clean(business.gstNumber),
    gstPercent: settings.commercial?.gstPercent ?? 15,
    address,
    addressLines,
    phone: clean(business.phone),
    email: clean(business.email),
    logoUrl: logoUrl && /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,/i.test(logoUrl)
      ? logoUrl
      : logoUrl,
    hasCustomLogo: Boolean(logoUrl),
    bankAccount,
    bankAccountLines,
    hasBankDetails: bankAccountLines.length > 0,
    paymentTerms,
    lbpName: clean(profile?.lbpSupervisorName),
    lbpNumber: clean(profile?.lbpNumber),
    warrantyYears: profile?.warrantyYears || 10
  };
}

/** Contact line for document headers and footers. Empty parts are omitted. */
export function getBusinessContactLine(brand: BusinessDocumentBrand): string {
  return [brand.phone, brand.email].filter(Boolean).join(' · ');
}

/** NZBN and GST number line. Hidden when both are blank. */
export function getBusinessRegistrationLine(brand: BusinessDocumentBrand): string {
  return [
    brand.nzbn ? `NZBN ${brand.nzbn}` : '',
    brand.gstNumber ? `GST No. ${brand.gstNumber}` : ''
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Single-line address for compact document footers. */
export function getBusinessAddressLine(brand: BusinessDocumentBrand): string {
  return brand.addressLines.join(', ');
}

/** Legal name and registration details for quote, order and PDF footers. */
export function getBusinessFooterIdentity(brand: BusinessDocumentBrand): string {
  return [brand.legalName, getBusinessRegistrationLine(brand)].filter(Boolean).join(' · ');
}

/** Contact and address line for footers. Returns an empty string when unset. */
export function getBusinessFooterContact(brand: BusinessDocumentBrand): string {
  return [getBusinessAddressLine(brand), getBusinessContactLine(brand)]
    .filter(Boolean)
    .join(' · ');
}
