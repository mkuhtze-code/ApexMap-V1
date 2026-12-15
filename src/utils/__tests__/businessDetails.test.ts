import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import type { Project } from '../../types/crm';
import {
  DEFAULT_PAYMENT_TERMS,
  getBusinessDetails,
  getDefaults,
  normalizeCompanySettings,
  validateCompanySettings
} from '../../lib/companySettings';
import {
  getBusinessContactLine,
  getBusinessFooterContact,
  getBusinessFooterIdentity,
  getBusinessRegistrationLine,
  resolveBusinessDocumentBrand
} from '../../lib/businessDetails';
import { embedPdfBrandLogo, getPdfBrandFooterLines } from '../pdfBranding';
import { generateCrewJobPackPdf } from '../crewJobPackPdf';
import { generateFlashingShopPackPdf } from '../flashingShopPackPdf';

const ONE_PIXEL_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

async function main() {
  // 1. Defaults keep safe existing branding when business details are absent
  const defaults = getDefaults();
  const defaultBrand = resolveBusinessDocumentBrand(defaults);
  assert.equal(defaultBrand.tradingName, 'Archtech Roofing');
  assert.equal(defaultBrand.legalName, 'Archtech Roofing');
  assert.equal(defaultBrand.hasCustomLogo, false);
  assert.equal(defaultBrand.hasBankDetails, false);
  assert.equal(defaultBrand.paymentTerms, DEFAULT_PAYMENT_TERMS);
  assert.equal(getBusinessRegistrationLine(defaultBrand), '');
  assert.equal(getBusinessContactLine(defaultBrand), '');
  assert.equal(getBusinessFooterContact(defaultBrand), '');

  // 2. Old settings without businessDetails normalize cleanly (no schema change)
  const legacy = normalizeCompanySettings({
    companyProfile: { tradeName: 'Legacy Roofing' }
  });
  assert.equal(legacy.businessDetails.legalName, '');
  assert.equal(legacy.businessDetails.bankAccount.accountName, '');
  assert.equal(legacy.businessDetails.paymentTerms, DEFAULT_PAYMENT_TERMS);
  const legacyBrand = resolveBusinessDocumentBrand(legacy);
  assert.equal(legacyBrand.tradingName, 'Legacy Roofing');
  assert.equal(legacyBrand.legalName, 'Legacy Roofing');

  // 3. Partial businessDetails deep-merge preserves other settings
  const custom = normalizeCompanySettings({
    companyProfile: { tradeName: 'Kauri Roof Co', warrantyYears: 15 },
    commercial: { gstPercent: 15, quoteValidityDays: 45 },
    proposal: { terms: '50% deposit. Balance on completion.' },
    businessDetails: {
      legalName: 'Kauri Roofing Limited',
      nzbn: '9429 0000 0000 1',
      gstNumber: '123-456-789',
      address: '12 Kauri Street\nAlbany\nAuckland 0632',
      phone: '09 555 0100',
      email: 'office@kauriroof.co.nz',
      paymentTerms: 'Payment due 7 days after invoice.',
      bankAccount: {
        accountName: 'Kauri Roofing Ltd',
        bankName: 'ANZ',
        branch: 'Albany',
        accountNumber: '01-0000-0000000',
        suffix: '00',
        paymentReference: 'Invoice number'
      }
    }
  });
  const details = getBusinessDetails(custom);
  assert.equal(details.legalName, 'Kauri Roofing Limited');
  assert.equal(details.bankAccount.bankName, 'ANZ');
  assert.equal(details.paymentTerms, 'Payment due 7 days after invoice.');
  assert.equal(custom.schedule.dayStart, defaults.schedule.dayStart);
  assert.equal(custom.commercial.quoteValidityDays, 45);
  assert.equal(custom.companyProfile.warrantyYears, 15);

  const brand = resolveBusinessDocumentBrand(custom);
  assert.equal(brand.tradingName, 'Kauri Roof Co');
  assert.equal(brand.gstPercent, 15);
  assert.equal(brand.warrantyYears, 15);
  assert.equal(getBusinessRegistrationLine(brand), 'NZBN 9429 0000 0000 1 · GST No. 123-456-789');
  assert.equal(getBusinessContactLine(brand), '09 555 0100 · office@kauriroof.co.nz');
  assert.equal(getBusinessFooterIdentity(brand), 'Kauri Roofing Limited · NZBN 9429 0000 0000 1 · GST No. 123-456-789');
  assert.equal(
    getBusinessFooterContact(brand),
    '12 Kauri Street, Albany, Auckland 0632 · 09 555 0100 · office@kauriroof.co.nz'
  );
  assert.equal(brand.hasBankDetails, true);
  assert.equal(brand.bankAccountLines.length, 4);
  assert.ok(brand.bankAccountLines.includes('Account: 01-0000-0000000 00'));

  // 4. Validation: email, NZBN, logo type and size
  assert.equal(validateCompanySettings(custom).ok, true);
  const badEmail = normalizeCompanySettings({
    businessDetails: { email: 'not-an-email' }
  });
  assert.ok(validateCompanySettings(badEmail).errors.some((e) => e.includes('email')));
  const badNzbn = normalizeCompanySettings({
    businessDetails: { nzbn: '12345' }
  });
  assert.ok(validateCompanySettings(badNzbn).errors.some((e) => e.includes('NZBN')));
  const spacedNzbn = normalizeCompanySettings({
    businessDetails: { nzbn: '9429-0000-0000-1' }
  });
  assert.equal(validateCompanySettings(spacedNzbn).ok, true);
  const badLogo = normalizeCompanySettings({
    businessDetails: { logoUrl: 'javascript:alert(1)' }
  });
  assert.ok(validateCompanySettings(badLogo).errors.some((e) => e.includes('Logo')));
  const bigLogo = normalizeCompanySettings({
    businessDetails: { logoUrl: `data:image/png;base64,${'A'.repeat(210000)}` }
  });
  assert.ok(validateCompanySettings(bigLogo).errors.some((e) => e.includes('too large')));

  // 5. Logo URL is carried as a custom brand value; blank stays fallback
  const withLogo = normalizeCompanySettings({
    businessDetails: { logoUrl: 'https://example.co.nz/logo.png' }
  });
  assert.equal(resolveBusinessDocumentBrand(withLogo).hasCustomLogo, true);
  assert.equal(resolveBusinessDocumentBrand(withLogo).logoUrl, 'https://example.co.nz/logo.png');
  assert.equal(
    resolveBusinessDocumentBrand(normalizeCompanySettings({ businessDetails: { logoUrl: '' } })).hasCustomLogo,
    false
  );

  // 6. PDF helper: raster data URL embeds; SVG/link/invalid data URL falls back to text
  const doc = await PDFDocument.create();
  const embedded = await embedPdfBrandLogo(
    doc,
    resolveBusinessDocumentBrand(normalizeCompanySettings({ businessDetails: { logoUrl: ONE_PIXEL_PNG } }))
  );
  assert.ok(embedded, 'PNG data URL logo should embed in a PDF');
  assert.equal(embedded?.aspectRatio, 1);
  assert.equal(
    await embedPdfBrandLogo(
      doc,
      resolveBusinessDocumentBrand(normalizeCompanySettings({ businessDetails: { logoUrl: 'https://example.co.nz/logo.svg' } }))
    ),
    null,
    'URL logos use text fallback in PDFs'
  );
  assert.equal(
    await embedPdfBrandLogo(
      doc,
      resolveBusinessDocumentBrand(normalizeCompanySettings({ businessDetails: { logoUrl: 'data:image/png;base64,***' } }))
    ),
    null,
    'Bad data URLs never throw or break PDFs'
  );
  const footerLines = getPdfBrandFooterLines(brand);
  assert.equal(footerLines.length, 2);
  assert.ok(footerLines[0].includes('Kauri Roofing Limited'));
  assert.ok(footerLines[1].includes('office@kauriroof.co.nz'));

  // 7. Crew job pack PDF accepts brand details and a custom PNG logo
  const emptyProject = {
    id: 'proj-brand-test',
    projectNumber: 'JOB-BRAND-1',
    title: 'Brand PDF Test',
    clientName: 'Test Client',
    siteAddress: '1 Test Road',
    roofPlanModel: {}
  } as unknown as Project;
  const brandWithPng = resolveBusinessDocumentBrand(
    normalizeCompanySettings({
      companyProfile: { tradeName: 'Kauri Roof Co' },
      businessDetails: {
        legalName: 'Kauri Roofing Limited',
        nzbn: '9429000000001',
        address: '12 Kauri Street\nAuckland',
        phone: '09 555 0100',
        email: 'office@kauriroof.co.nz',
        logoUrl: ONE_PIXEL_PNG
      }
    })
  );
  const crewBytes = await generateCrewJobPackPdf({
    project: emptyProject,
    generatedBy: 'Tester',
    brand: brandWithPng
  });
  assert.equal(new TextDecoder().decode(crewBytes.slice(0, 5)), '%PDF-');
  const crewParsed = await PDFDocument.load(crewBytes);
  assert.ok(crewParsed.getPageCount() >= 1);

  // 8. Flashing shop pack PDF accepts brand details (text fallback when logo is a URL)
  const flashingBytes = await generateFlashingShopPackPdf({
    projectNumber: 'JOB-BRAND-1',
    projectTitle: 'Brand PDF Test',
    clientName: 'Test Client',
    siteAddress: '1 Test Road',
    brand: resolveBusinessDocumentBrand(
      normalizeCompanySettings({
        businessDetails: {
          legalName: 'Kauri Roofing Limited',
          address: '12 Kauri Street\nAuckland',
          phone: '09 555 0100',
          email: 'office@kauriroof.co.nz'
        }
      })
    ),
    profiles: [],
    lines: []
  });
  assert.equal(new TextDecoder().decode(flashingBytes.slice(0, 5)), '%PDF-');

  console.log('businessDetails tests passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
