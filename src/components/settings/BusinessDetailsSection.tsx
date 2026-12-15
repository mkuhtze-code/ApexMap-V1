import React, { useMemo, useRef, useState } from 'react';
import { Eye, Image as ImageIcon, RefreshCw, Upload, X } from 'lucide-react';
import { ArchtechLogo } from '../ArchtechLogo';
import type { CompanySettings } from '../../lib/companySettings';
import { DEFAULT_PAYMENT_TERMS } from '../../lib/companySettings';
import {
  getBusinessAddressLine,
  getBusinessContactLine,
  getBusinessRegistrationLine,
  resolveBusinessDocumentBrand
} from '../../lib/businessDetails';
import { fileToLogoDataUrl } from '../../lib/logoUpload';

interface BusinessDetailsSectionProps {
  draft: CompanySettings;
  onChange: React.Dispatch<React.SetStateAction<CompanySettings>>;
}

const FieldHelp: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="mt-1 text-[11px] leading-snug text-slate-500">{children}</p>
);

const inputClass =
  'w-full min-h-[44px] sm:min-h-0 px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-800';

export const BusinessDetailsSection: React.FC<BusinessDetailsSectionProps> = ({
  draft,
  onChange
}) => {
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const business = draft.businessDetails;
  const brand = useMemo(() => resolveBusinessDocumentBrand(draft), [draft]);

  const updateBusiness = (patch: Partial<CompanySettings['businessDetails']>) =>
    onChange((c) => ({
      ...c,
      businessDetails: { ...c.businessDetails, ...patch }
    }));

  const updateBank = (patch: Partial<CompanySettings['businessDetails']['bankAccount']>) =>
    onChange((c) => ({
      ...c,
      businessDetails: {
        ...c.businessDetails,
        bankAccount: { ...c.businessDetails.bankAccount, ...patch }
      }
    }));

  const updateCommercial = (patch: Partial<CompanySettings['commercial']>) =>
    onChange((c) => ({ ...c, commercial: { ...c.commercial, ...patch } }));

  const updateProposal = (patch: Partial<CompanySettings['proposal']>) =>
    onChange((c) => ({ ...c, proposal: { ...c.proposal, ...patch } }));

  const handleLogoFile = async (file?: File) => {
    if (!file) return;
    setLogoBusy(true);
    setLogoError(null);
    try {
      const dataUrl = await fileToLogoDataUrl(file);
      updateBusiness({ logoUrl: dataUrl });
    } catch (error) {
      setLogoError(error instanceof Error ? error.message : 'Could not read the logo image.');
    } finally {
      setLogoBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
        <div className="font-semibold text-slate-900">Business details on every document</div>
        <div className="text-slate-500 leading-relaxed">
          These details print on quotes, proposals, orders and PDFs. Blank fields are hidden and
          safe defaults are used. Each value is stored once: GST rate in commercial settings,
          quote validity in commercial settings and quote terms in proposal settings.
        </div>
      </div>

      {/* Identity */}
      <div className="space-y-3">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Business identity
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Trading name *</label>
            <input
              type="text"
              value={draft.companyProfile.tradeName}
              onChange={(e) =>
                onChange((c) => ({
                  ...c,
                  companyProfile: { ...c.companyProfile, tradeName: e.target.value }
                }))
              }
              className={inputClass}
            />
            <FieldHelp>
              Default: Archtech Roofing. Used in document headers, proposal cover and PDF titles.
            </FieldHelp>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Company legal name</label>
            <input
              type="text"
              value={business.legalName}
              onChange={(e) => updateBusiness({ legalName: e.target.value })}
              placeholder={draft.companyProfile.tradeName || 'Archtech Roofing'}
              className={inputClass}
            />
            <FieldHelp>
              Default: blank, falls back to the trading name. Printed in document footers and tax
              lines.
            </FieldHelp>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">NZBN</label>
            <input
              type="text"
              inputMode="numeric"
              value={business.nzbn}
              onChange={(e) => updateBusiness({ nzbn: e.target.value })}
              placeholder="13 digits"
              className={`${inputClass} font-mono tabular-nums`}
            />
            <FieldHelp>
              Default: blank. Printed as the NZBN line on quotes and orders. Hidden when blank.
            </FieldHelp>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">GST number</label>
            <input
              type="text"
              value={business.gstNumber}
              onChange={(e) => updateBusiness({ gstNumber: e.target.value })}
              placeholder="GST number"
              className={`${inputClass} font-mono`}
            />
            <FieldHelp>
              Default: blank. Printed beside GST lines on tax documents. Hidden when blank.
            </FieldHelp>
          </div>
        </div>
      </div>

      {/* Logo */}
      <div className="space-y-3 pt-3 border-t border-slate-200">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Logo
        </div>
        <div className="flex flex-col sm:flex-row gap-3 sm:items-start">
          <div className="w-full sm:w-44 h-24 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center p-2 shrink-0 overflow-hidden">
            {brand.logoUrl ? (
              <img
                src={brand.logoUrl}
                alt={brand.tradingName}
                className="max-h-full max-w-full object-contain"
              />
            ) : (
              <ArchtechLogo variant="dark" className="h-8 w-auto max-w-full" />
            )}
          </div>
          <div className="flex-1 space-y-2 min-w-0">
            <div className="flex flex-wrap gap-2">
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/jpg,image/webp,image/svg+xml"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  void handleLogoFile(file);
                }}
              />
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                disabled={logoBusy}
                className="min-h-[40px] px-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {logoBusy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                <span>{logoBusy ? 'Preparing logo...' : 'Upload logo'}</span>
              </button>
              {brand.logoUrl && (
                <button
                  type="button"
                  onClick={() => updateBusiness({ logoUrl: '' })}
                  className="min-h-[40px] px-3 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Use Archtech logo</span>
                </button>
              )}
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Or paste a logo URL
              </label>
              <input
                type="url"
                value={business.logoUrl.startsWith('data:') ? '' : business.logoUrl}
                onChange={(e) => updateBusiness({ logoUrl: e.target.value })}
                placeholder="https://example.co.nz/logo.png"
                className={inputClass}
              />
            </div>
            <FieldHelp>
              Default: existing Archtech logo. Upload PNG, JPG, SVG or WebP (compressed to a small
              data URL) or paste an https link. PDFs use the logo when it is a PNG or JPG.
            </FieldHelp>
            {logoError && <p className="text-[11px] text-rose-600">{logoError}</p>}
          </div>
        </div>
      </div>

      {/* Contact */}
      <div className="space-y-3 pt-3 border-t border-slate-200">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Contact &amp; address
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Phone</label>
            <input
              type="tel"
              value={business.phone}
              onChange={(e) => updateBusiness({ phone: e.target.value })}
              placeholder="+64 21 000 0000"
              className={`${inputClass} font-mono tabular-nums`}
            />
            <FieldHelp>Default: blank. Printed on customer and supplier documents.</FieldHelp>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Email</label>
            <input
              type="email"
              value={business.email}
              onChange={(e) => updateBusiness({ email: e.target.value })}
              placeholder="office@example.co.nz"
              className={inputClass}
            />
            <FieldHelp>Default: blank. Printed with the phone number on documents.</FieldHelp>
          </div>
          <div className="sm:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1">Address</label>
            <textarea
              rows={2}
              value={business.address}
              onChange={(e) => updateBusiness({ address: e.target.value })}
              placeholder="Street, suburb, city, postcode"
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-800"
            />
            <FieldHelp>Default: blank. Printed in document headers and footers.</FieldHelp>
          </div>
        </div>
      </div>

      {/* Bank account */}
      <div className="space-y-3 pt-3 border-t border-slate-200">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Bank account for payment details
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Optional. Hidden on documents when blank. Prints on quote acceptance and payment
            instructions, sales orders and invoices.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Account name</label>
            <input
              type="text"
              value={business.bankAccount.accountName}
              onChange={(e) => updateBank({ accountName: e.target.value })}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Bank / branch</label>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                aria-label="Bank name"
                value={business.bankAccount.bankName}
                onChange={(e) => updateBank({ bankName: e.target.value })}
                placeholder="Bank"
                className={inputClass}
              />
              <input
                type="text"
                aria-label="Branch"
                value={business.bankAccount.branch}
                onChange={(e) => updateBank({ branch: e.target.value })}
                placeholder="Branch"
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Account number</label>
            <div className="grid grid-cols-[1fr_6rem] gap-2">
              <input
                type="text"
                aria-label="Account number"
                value={business.bankAccount.accountNumber}
                onChange={(e) => updateBank({ accountNumber: e.target.value })}
                placeholder="00-0000-0000000"
                className={`${inputClass} font-mono tabular-nums`}
              />
              <input
                type="text"
                aria-label="Suffix"
                value={business.bankAccount.suffix}
                onChange={(e) => updateBank({ suffix: e.target.value })}
                placeholder="Suffix"
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Payment reference</label>
            <input
              type="text"
              value={business.bankAccount.paymentReference}
              onChange={(e) => updateBank({ paymentReference: e.target.value })}
              placeholder="e.g. Quote number"
              className={inputClass}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1">Default payment terms</label>
            <textarea
              rows={2}
              value={business.paymentTerms}
              onChange={(e) => updateBusiness({ paymentTerms: e.target.value })}
              placeholder={DEFAULT_PAYMENT_TERMS}
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-800"
            />
            <FieldHelp>
              Default: {DEFAULT_PAYMENT_TERMS} Printed on payment schedules, sales orders and
              invoices.
            </FieldHelp>
          </div>
        </div>
      </div>

      {/* Commercial values stored once elsewhere */}
      <div className="space-y-3 pt-3 border-t border-slate-200">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Quote defaults
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Stored once in commercial and proposal settings. Editing here changes the same value.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">GST rate (%)</label>
            <input
              type="number"
              min={0}
              max={50}
              step={0.5}
              value={draft.commercial.gstPercent}
              onChange={(e) => updateCommercial({ gstPercent: Number(e.target.value) })}
              className={inputClass}
            />
            <FieldHelp>Default: 15%. Used by existing GST helpers on every quote and document.</FieldHelp>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Default quote validity (days)
            </label>
            <input
              type="number"
              min={1}
              max={365}
              step={1}
              value={draft.commercial.quoteValidityDays}
              onChange={(e) => updateCommercial({ quoteValidityDays: Number(e.target.value) })}
              className={inputClass}
            />
            <FieldHelp>Default: 30 days. Sets valid until on new quotes.</FieldHelp>
          </div>
          <div className="sm:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1">
              Default quote terms (one per line)
            </label>
            <textarea
              rows={4}
              value={draft.proposal.terms}
              onChange={(e) => updateProposal({ terms: e.target.value })}
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 text-xs focus:outline-none focus:border-slate-800"
            />
            <FieldHelp>
              Default: existing terms of trade text. Printed on new proposals and quotes.
            </FieldHelp>
          </div>
        </div>
      </div>

      {/* Preview */}
      <div className="pt-3 border-t border-slate-200 space-y-2">
        <button
          type="button"
          onClick={() => setShowPreview((v) => !v)}
          aria-expanded={showPreview}
          className="min-h-[40px] px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5" />
          <span>{showPreview ? 'Hide header preview' : 'Preview header'}</span>
        </button>
        {showPreview && (
          <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-3">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-2.5">
              <div className="flex items-center gap-3 min-w-0">
                {brand.logoUrl ? (
                  <img
                    src={brand.logoUrl}
                    alt={brand.tradingName}
                    className="h-8 w-auto max-w-[140px] object-contain"
                  />
                ) : (
                  <ArchtechLogo variant="light" className="h-8 w-auto max-w-[140px]" />
                )}
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 truncate">
                    {brand.tradingName}
                  </div>
                  <div className="text-[10px] text-slate-500 truncate">
                    {getBusinessRegistrationLine(brand) || 'NZBN and GST number hidden when blank'}
                  </div>
                </div>
              </div>
              <div className="text-right text-[9px] text-slate-500 shrink-0">
                <div className="font-mono font-bold text-slate-900">QT-1042</div>
                <div>Proposal preview</div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px] text-slate-600">
              <div>
                <div className="font-semibold text-slate-500 uppercase tracking-wider text-[9px]">
                  Footer identity
                </div>
                <div>{brand.legalName}</div>
                <div>{getBusinessRegistrationLine(brand) || 'No NZBN or GST number set'}</div>
                <div>{getBusinessAddressLine(brand) || 'No address set'}</div>
                <div>{getBusinessContactLine(brand) || 'No phone or email set'}</div>
              </div>
              <div>
                <div className="font-semibold text-slate-500 uppercase tracking-wider text-[9px]">
                  Payment lines
                </div>
                {brand.hasBankDetails ? (
                  brand.bankAccountLines.map((line) => <div key={line}>{line}</div>)
                ) : (
                  <div>Bank details hidden until set.</div>
                )}
                <div className="mt-1">{brand.paymentTerms}</div>
                <div className="mt-1">
                  GST {brand.gstPercent}% · Valid {draft.commercial.quoteValidityDays} days
                </div>
              </div>
            </div>
            <div className="text-[10px] text-slate-500 border-t border-slate-100 pt-2 flex items-center gap-1.5">
              <ImageIcon className="w-3 h-3 shrink-0" />
              <span>
                Preview only. Save changes to update quotes, orders and PDFs. Defaults shown:
                legal name falls back to trading name; bank lines hide when blank.
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
