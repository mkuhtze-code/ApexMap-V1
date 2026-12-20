import { 
  Lead, 
  Project, 
  CoilStock, 
  AccessoryStock, 
  Quote, 
  EmailAutomationRule, 
  OutboxEmail,
  SiteVisitInspection,
  TeamMember,
  PlanMarkupAnnotation,
  FlashingPin
} from '../types/crm';
import { SAMPLE_PROJECT_PLANS } from './sampleArchitecturalPlans';
import { WALL_DEMO_MODEL } from './wallDemoModel';
import type { OffcutSiteOverride } from '../types/offcutPlan';

export const MATAKANA_SITE_OVERRIDE: OffcutSiteOverride = {
  startFaceCode: '2A',
  startFaceName: 'West',
  reason:
    'You always want to start with a full sheet. This gives you the best case for starting square and you can set up for the raking better.'
};

export const INITIAL_LEADS: Lead[] = [
  {
    id: 'lead-1',
    clientName: 'Julian & Sarah Vance',
    companyOrArchitect: 'Fearon Hay Architects',
    email: 'julian.vance@nzvance.co.nz',
    phone: '+64 21 892 4110',
    projectAddress: '88 Matakana Valley Road, Matakana Coast',
    region: 'Auckland / Matakana',
    category: 'Architectural Bespoke',
    roofAreaM2: 365,
    pitchDegrees: 4,
    windZone: 'Extra High',
    exposureZone: 'Zone D (Severe Marine)',
    profilePreferred: 'Archtech Super Seam 38mm',
    materialPreferred: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
    estimatedValueNZD: 94500,
    stage: 'quote_sent',
    createdAt: '2026-10-02',
    nextFollowUpDate: '2026-10-16',
    notes: [
      'Architect requested Archtech Super Seam 38mm with 50mm folded barge drip details to conceal gutters.',
      'Wind exposure is Extra High due to ridge topography. Specified 400mm tray centers.',
      'Raw coil supply confirmed with The Roofing Store (Albany branch). Sent interactive quote v2 with 25-year Kiwicolour warranty.'
    ]
  },
];

export const INITIAL_PROJECTS: Project[] = [
  {
    id: 'proj-1',
    projectNumber: 'ARCH-2026-041',
    title: 'Matakana Coastal Ridge Residence',
    clientName: 'Julian & Sarah Vance',
    clientEmail: 'julian.vance@nzvance.co.nz',
    architect: 'Fearon Hay Architects',
    headContractor: 'Cook Brothers Construction',
    siteAddress: '88 Matakana Valley Road, Matakana Coast',
    region: 'Auckland / Matakana',
    roofAreaM2: 365,
    profile: 'Archtech Super Seam 38mm',
    material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
    colorName: 'Slate Grey / FlaxPod (PVDF)',
    windZone: 'Extra High',
    exposureZone: 'Zone D (Severe Marine)',
    contractValueNZD: 94500,
    startDate: '2026-09-15',
    targetCompletionDate: '2026-11-20',
    deliveryDate: '2026-09-20',
    installStartDate: '2026-09-24',
    estimatedCompletionDate: '2026-11-20',
    clientAccountActivated: true,
    clientPortalToken: 'sec_tok_proj1_matakana_vance',
    currentAcceptedQuoteId: 'quote-01-v2',
    siteOverride: MATAKANA_SITE_OVERRIDE,
    visibilitySettings: {
      photos: true,
      deliveryDate: true,
      installStartDate: true,
      estimatedCompletionDate: false, // Core Rule: default hidden, staff explicitly enables it
      documents: true
    },
    invoices: [
      {
        id: 'inv-01',
        invoiceNumber: 'INV-2026-018',
        projectId: 'proj-1',
        quoteId: 'quote-01-v2',
        quoteVersion: 2,
        dateIssued: '2026-09-23',
        dueDate: '2026-10-07',
        claimStage: 'Deposit (30%)',
        amountNZD: 24652.17,
        gstNZD: 3697.83,
        totalNZD: 28350.00,
        status: 'paid',
        paidAt: '2026-09-25',
        progressNotes: 'Initial deposit payment confirmed. Coil allocation secured with The Roofing Store and slit widths scheduled in factory.',
        lineItems: [
          { description: 'Deposit for materials, master coil reservation & scheduling (30%)', amountNZD: 24652.17 }
        ]
      },
      {
        id: 'inv-02',
        invoiceNumber: 'INV-2026-029',
        projectId: 'proj-1',
        quoteId: 'quote-01-v2',
        quoteVersion: 2,
        dateIssued: '2026-10-12',
        dueDate: '2026-10-26',
        claimStage: 'Materials Onsite & Substrate (40%)',
        amountNZD: 32869.57,
        gstNZD: 4930.43,
        totalNZD: 37800.00,
        status: 'paid',
        paidAt: '2026-10-18',
        progressNotes: 'HIAB crane delivery of The Roofing Store 0.55mm MagnaFlow coils to site. Structural ply substrate flatness and moisture probe verified at 14.2% MC (compliant). Absorbent synthetic underlay laid.',
        lineItems: [
          { description: 'Progress Claim: Coil delivery to site, substrate survey sign-off & underlay application (40%)', amountNZD: 32869.57 }
        ]
      },
      {
        id: 'inv-03',
        invoiceNumber: 'INV-2026-041',
        projectId: 'proj-1',
        quoteId: 'quote-01-v2',
        quoteVersion: 2,
        dateIssued: '2026-10-28',
        dueDate: '2026-11-12',
        claimStage: 'Tray Installation & Seaming (20%)',
        amountNZD: 16434.78,
        gstNZD: 2465.22,
        totalNZD: 18900.00,
        status: 'issued',
        progressNotes: 'Continuous tray roll-forming completed. Standing seam pans mechanically locked with thermal expansion clips. Wall flashings underway.',
        lineItems: [
          { description: 'Progress Claim: Standing seam roll-forming and pan installation (20%)', amountNZD: 16434.78 }
        ]
      }
    ],
    clientDocuments: [
      {
        id: 'doc-01',
        name: 'ARCH-Q-2026-092-v2_Accepted_Specification.pdf',
        category: 'Quote',
        fileUrl: '#',
        uploadedAt: '2026-09-18',
        uploadedBy: 'Marcus Kuhtze',
        sharedWithClient: true,
        sizeBytes: 1420000
      },
      {
        id: 'doc-02',
        name: 'The_Roofing_Store_MagnaFlow_25Yr_Warranty.pdf',
        category: 'Warranty',
        fileUrl: '#',
        uploadedAt: '2026-10-15',
        uploadedBy: 'Marcus Kuhtze',
        sharedWithClient: true,
        sizeBytes: 890000
      },
      {
        id: 'doc-03',
        name: 'Substrate_Moisture_Verification_Cert_SURV-041.pdf',
        category: 'Compliance',
        fileUrl: '#',
        uploadedAt: '2026-10-22',
        uploadedBy: 'Tane Williams',
        sharedWithClient: true,
        sizeBytes: 450000
      }
    ],
    progressPercent: 68,
    status: 'in_progress',
    jobStage: 'active_onsite',
    allocatedCoilId: 'coil-01',
    ps3Status: 'drafted',
    siteUpdateSubmissions: [
      {
        id: 'sub-01',
        projectId: 'proj-1',
        projectNumber: 'ARCH-2026-041',
        projectTitle: 'Matakana Coastal Ridge Residence',
        submittedAt: '2026-11-02T14:30:00Z',
        submittedBy: 'Tane Williams (Site Foreman)',
        notes: 'Standing seam tray installation completed on North Gable wing. All expansion clips torqued flush. Started flashing upstands at chimney cricket.',
        proposedProgressPercent: 82,
        proposedStatus: 'in_progress',
        photoUrls: [
          'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1200&q=80'
        ],
        approvalStatus: 'pending',
        publishedToClient: false
      },
      {
        id: 'sub-02',
        projectId: 'proj-1',
        projectNumber: 'ARCH-2026-041',
        projectTitle: 'Matakana Coastal Ridge Residence',
        submittedAt: '2026-10-28T09:15:00Z',
        submittedBy: 'Tane Williams (Site Foreman)',
        notes: 'Substrate moisture test passed at 14.2% MC. Absorbent synthetic underlay fixed across all hips.',
        proposedProgressPercent: 68,
        approvalStatus: 'approved',
        reviewedBy: 'Marcus Kuhtze (Project Manager)',
        reviewedAt: '2026-10-28T11:00:00Z',
        reviewNotes: 'Verified and approved for client transparency.',
        publishedToClient: true,
        photoUrls: [
          'https://images.unsplash.com/photo-1513694203232-719a280e022f?auto=format&fit=crop&w=1200&q=80'
        ]
      }
    ],
    siteSurvey: {
      id: 'survey-proj-1',
      projectId: 'proj-1',
      surveyNumber: 'SURV-2026-041',
      date: '2026-10-22',
      dateSurveyed: '2026-10-22',
      surveyorName: 'Marcus Kuhtze (LBP BP114820)',
      surveyor: 'Marcus Kuhtze (LBP BP114820)',
      pitchDeg: 15,
      roofPitchDegrees: 15,
      substrateType: '17.5mm CD Plywood',
      moistureContentPercent: 14.2,
      signedOff: true,
      notes: 'Substrate moisture checked with digital pin probe across 12 grid points. All <16% (NZBC compliant). Structural ply fixings confirmed at 150mm edge centers.',
      substrateChecklist: {
        plyThicknessOk: true,
        purlinSpacingOk: true,
        moistureCompliant: true,
        fallVerified: true,
        underlayClearanceOk: true,
        antiPondingBoardsOk: true
      },
      lineItems: [
        {
          id: 'sml-1',
          code: 'FL-RIDGE-01',
          title: 'Main Ridge Cap (Ventilated)',
          name: 'Main Ridge Cap (Ventilated)',
          category: 'Ridge',
          measuredLengthMm: 24000,
          slopeLengthMm: 24000,
          count: 1,
          profileId: 'preset-ventilated-ridge',
          girthTier: '301-450mm',
          notes: 'Includes perforated TRS insect mesh insert and foam eaves fillers.'
        },
        {
          id: 'sml-2',
          code: 'FL-BARGE-01',
          title: 'North & South Rake Barges',
          name: 'North & South Rake Barges',
          category: 'Barge',
          measuredLengthMm: 12500,
          slopeLengthMm: 12940,
          count: 2,
          profileId: 'preset-barge-roll',
          girthTier: '151-300mm',
          notes: 'True rafter slope measured at 15° pitch (12.94m per side).'
        },
        {
          id: 'sml-3',
          code: 'FL-APRON-01',
          title: 'Upper Storey Wall Abutment Apron',
          name: 'Upper Storey Wall Abutment Apron',
          category: 'Apron',
          measuredLengthMm: 18200,
          slopeLengthMm: 18200,
          count: 1,
          profileId: 'preset-apron-kick',
          girthTier: '301-450mm',
          notes: 'NZBC E2/AS1 150mm upstand with hemmed drip edge.'
        },
        {
          id: 'sml-4',
          code: 'SS-TRAY-PAN',
          title: 'Archtech Super Seam 38mm Tray Run (North Pitch)',
          name: 'Archtech Super Seam 38mm Tray Run (North Pitch)',
          category: 'Tray',
          measuredLengthMm: 14200,
          slopeLengthMm: 14700,
          count: 42,
          profileId: 'super-seam-38',
          girthTier: '451-600mm',
          notes: '42 pans at 450mm centers. 14.70m roll-formed pans with 25mm lower end fold.'
        },
        {
          id: 'sml-5',
          code: 'FL-EAVES-01',
          title: 'Concealed Eaves Drip Flashing Cleat',
          name: 'Concealed Eaves Drip Flashing Cleat',
          category: 'Eaves',
          measuredLengthMm: 24000,
          slopeLengthMm: 24000,
          count: 1,
          profileId: 'preset-eaves-cleat',
          girthTier: '151-300mm',
          notes: 'Continuous 0.75mm galvanized anchor cleat fixed to fascia.'
        }
      ]
    },
    architecturalPlans: SAMPLE_PROJECT_PLANS,
    flashingPins: [
      {
        id: 'pin-1',
        projectId: 'proj-1',
        planId: 'plan-rc-01',
        profileId: 'preset-apron-kick',
        profileName: 'E2/AS1 Roof-to-Wall Apron Flashing',
        label: 'FL-01 (Apron)',
        lengthLm: 12.0,
        quantity: 4,
        xPercent: 51.5,
        yPercent: 32.5,
        girthTier: '301-450mm',
        material: 'Kiwicolour® Vitor+ PVDF',
        colorName: 'FlaxPod',
        notes: 'North elevation roof-to-timber cladding junction with 150mm upstand.',
        createdAt: '2026-10-22',
        createdBy: 'Marcus Kuhtze (LBP)'
      },
      {
        id: 'pin-2',
        projectId: 'proj-1',
        planId: 'plan-rc-01',
        profileId: 'preset-ventilated-ridge',
        profileName: 'Architectural Ventilated Ridge Cap',
        label: 'FL-02 (Ridge)',
        lengthLm: 12.0,
        quantity: 4,
        xPercent: 31.5,
        yPercent: 42.4,
        girthTier: '301-450mm',
        material: 'Kiwicolour® Vitor+ PVDF',
        colorName: 'FlaxPod',
        notes: 'Continuous ridge cap with air baffles and micro-mesh insect seal.',
        createdAt: '2026-10-22',
        createdBy: 'Marcus Kuhtze (LBP)'
      }
    ],
    planMarkupAnnotations: [
      {
        id: 'markup-1',
        planId: 'plan-rc-01',
        projectId: 'proj-1',
        type: 'dimension',
        calibratedLengthMm: 6000,
        payload: {
          points: [{ x: 0.1167, y: 0.7412 }, { x: 0.3167, y: 0.7412 }],
          label: 'Grid A–B Datum',
          tool: 'measure'
        },
        createdAt: '2026-10-20',
        createdBy: 'Marcus Kuhtze'
      },
      {
        id: 'markup-2',
        planId: 'plan-rc-01',
        projectId: 'proj-1',
        type: 'cloud',
        calibratedAreaM2: 74.54,
        pitchDegrees: 5,
        payload: {
          points: [
            { x: 0.1167, y: 0.1412 },
            { x: 0.5167, y: 0.1412 },
            { x: 0.5167, y: 0.4235 },
            { x: 0.1167, y: 0.4235 }
          ],
          label: 'Zone 1: North Pitch (Super Seam 38mm @ 5°)',
          tool: 'area'
        },
        createdAt: '2026-10-21',
        createdBy: 'Marcus Kuhtze'
      }
    ],
    timeEntries: [
      {
        id: 'te-101',
        projectId: 'proj-1',
        projectTitle: 'Matakana Coastal Ridge Residence',
        foreman: 'Tane Williams',
        taskType: 'Standing Seam Installation',
        hours: 6.5,
        date: '2026-10-24',
        billable: true,
        notes: 'Fixed 42 tray pans along north pitch with TRS 316 stainless sliding clips.'
      },
      {
        id: 'te-102',
        projectId: 'proj-1',
        projectTitle: 'Matakana Coastal Ridge Residence',
        foreman: 'Marcus Kuhtze',
        taskType: 'Council Inspection',
        hours: 2.0,
        date: '2026-10-22',
        billable: true,
        notes: 'Pre-seam council framing & underlay check passed with Auckland Council inspector.'
      },
      {
        id: 'te-103',
        projectId: 'proj-1',
        projectTitle: 'Matakana Coastal Ridge Residence',
        foreman: 'Wiremu Henare',
        taskType: 'Tray Rollforming',
        hours: 4.5,
        date: '2026-10-09',
        billable: true,
        notes: 'Mobile rollformer onsite outputting 365m² Kiwicolour Vitor+ 450mm trays.'
      }
    ],
    activityFeed: [
      {
        id: 'act-1',
        entityId: 'proj-1',
        entityType: 'project',
        type: 'site_visit',
        title: 'Site Visit & Tray Seaming Audit',
        details: 'Checked clip spacing at 400mm centers. Wind conditions 18km/h, moisture 13.8%.',
        author: 'Marcus Kuhtze (LBP)',
        timestamp: '2026-10-25 14:30'
      },
      {
        id: 'act-2',
        entityId: 'proj-1',
        entityType: 'project',
        type: 'variation',
        title: 'Variation #2 Submitted: Sump Box & Weir',
        details: 'Requested client approval for $2,200 heavy gauge aluminum internal box gutter upgrade.',
        author: 'Marcus Kuhtze',
        timestamp: '2026-10-12 11:15'
      },
      {
        id: 'act-3',
        entityId: 'proj-1',
        entityType: 'project',
        type: 'call',
        title: 'Call with Cook Brothers PM (Hamish)',
        details: 'Confirmed scaffold handrail drops on West elevation are cleared for Friday.',
        author: 'Tane Williams',
        timestamp: '2026-10-10 09:20'
      },
      {
        id: 'act-4',
        entityId: 'proj-1',
        entityType: 'project',
        type: 'milestone',
        title: 'Milestone Completed: Roll-forming Finished',
        details: '365m² custom tray pans roll-formed in Vitor+ Slate.',
        author: 'Wiremu Henare',
        timestamp: '2026-10-09 16:45'
      }
    ],
    milestones: [
      {
        id: 'm-1',
        title: 'Pre-Start Architectural Review (Archtech & TRS)',
        description: 'Verify architectural junction details, minimum falls, and flashing lap clearances.',
        completed: true,
        completedAt: '2026-09-18',
        inspectorName: 'Marcus Kuhtze',
        signoffRequired: true
      },
      {
        id: 'm-2',
        title: 'Substrate & Plywood Moisture Inspection',
        description: '19mm CD structural ply tested at 14.2% moisture content (compliant with <18% standard).',
        completed: true,
        completedAt: '2026-09-28',
        inspectorName: 'Tane Williams (Site Foreman)',
        signoffRequired: true
      },
      {
        id: 'm-3',
        title: 'The Roofing Store Synthetic Breather Underlay',
        description: 'Thermoplastic synthetic underlay mechanically fixed with 150mm taped overlaps.',
        completed: true,
        completedAt: '2026-10-04',
        inspectorName: 'Tane Williams',
        signoffRequired: false
      },
      {
        id: 'm-4',
        title: 'Archtech Super Seam 38mm Tray Roll-forming',
        description: 'Custom 450mm tray pans roll-formed in Kiwicolour Vitor+ PVDF steel.',
        completed: true,
        completedAt: '2026-10-09',
        inspectorName: 'Wiremu Henare (Machine Lead)',
        signoffRequired: false
      },
      {
        id: 'm-5',
        title: 'Super Seam Tray Fixing & Sliding Clips',
        description: 'TRS 316 stainless sliding clips fixed at 400mm centers to withstand Extra High wind suction.',
        completed: false,
        signoffRequired: true
      },
      {
        id: 'm-6',
        title: 'Architectural Flashings & Penetration Dressings',
        description: 'Hand-folded internal box gutters, custom ventilated ridge cap and chimney upstands.',
        completed: false,
        signoffRequired: true
      },
      {
        id: 'm-7',
        title: 'Quality Assurance Final Punch List (SiteWise Green)',
        description: 'Visual seam alignment audit, swarf removal, and scratch check.',
        completed: false,
        signoffRequired: true
      },
      {
        id: 'm-8',
        title: 'Archtech PS3 Producer Statement & Handover',
        description: 'LBP signoff issued for council Code Compliance Certificate (CCC).',
        completed: false,
        signoffRequired: true
      }
    ],
    variations: [
      {
        id: 'var-1',
        title: 'Additional Skylight Trimming & Apron Flashing Detail',
        description: 'Architect added a 1200x800mm Velux architectural roof window over main master ensuite.',
        amountNZD: 1850,
        status: 'approved',
        requestedAt: '2026-10-05',
        approvedAt: '2026-10-07'
      },
      {
        id: 'var-2',
        title: 'Concealed Rainwater Sump Box & Overflow Upgrade',
        description: 'Heavy gauge 0.8mm folded marine aluminum sump with secondary weir overflow for high rainfall events.',
        amountNZD: 2200,
        status: 'pending_client',
        requestedAt: '2026-10-12'
      }
    ],
    photos: [
      {
        id: 'p-1',
        url: 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1200&q=80',
        caption: 'North pavilion Archtech Super Seam layout showing crisp tray alignment',
        phase: 'Super Seam Installation',
        takenAt: '2026-10-11',
        uploadedBy: 'Tane Williams'
      },
      {
        id: 'p-2',
        url: 'https://images.unsplash.com/photo-1513694203232-719a280e022f?auto=format&fit=crop&w=1200&q=80',
        caption: 'The Roofing Store underlay membrane verification and ridge ventilation',
        phase: 'Underlay Membrane',
        takenAt: '2026-10-04',
        uploadedBy: 'Marcus Kuhtze'
      }
    ]
  },
];

// Always-available demo job: a 14m x 8m gabled house with wall cladding built,
// a weatherboard wall with a window and a vertical tray wall with a door.
// Open it in Measure and use 3D, or the Walls view, to check the render.
{
  INITIAL_PROJECTS.push({
    id: 'proj-wall-demo',
    projectNumber: 'DEMO-WALL-001',
    title: 'Wall Render Demo — Gabled House (Weatherboard + Tray)',
    clientName: 'Demo Client',
    clientEmail: 'demo@archtech.local',
    architect: 'Archtech Demo',
    headContractor: 'Archtech Demo',
    siteAddress: '1 Demo Way, Snells Beach',
    region: 'Auckland / Rodney',
    roofAreaM2: 123.6,
    profile: 'Corrugate',
    material: '0.55mm ColorCote',
    colorName: 'FlaxPod',
    windZone: 'Medium',
    exposureZone: 'Zone C (Medium)',
    contractValueNZD: 0,
    startDate: '2026-01-01',
    targetCompletionDate: '2026-12-31',
    ps3Status: 'pending',
    status: 'pre_construction',
    jobStage: 'enquiry_measure',
    progressPercent: 0,
    invoices: [],
    clientDocuments: [],
    currentAcceptedQuoteId: undefined,
    clientPortalToken: undefined,
    allocatedCoilId: undefined,
    photos: [],
    variations: [],
    milestones: [],
    siteUpdateSubmissions: [],
    roofPlanModel: WALL_DEMO_MODEL
  });
}

export const INITIAL_COIL_STOCK: CoilStock[] = [
  {
    id: 'coil-01',
    coilNumber: 'TRS-KC-9812',
    material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
    colorName: 'FlaxPod / CB01 (PVDF)',
    colorHex: '#272a2b',
    thicknessMm: 0.55,
    slitWidthMm: 450,
    totalLinearMetres: 1350,
    allocatedLinearMetres: 880,
    weightKg: 2950,
    locationBay: 'Bay TRS-01 (Archtech Auckland Hub)',
    supplier: 'The Roofing Store Ltd (East Tamaki Branch)',
    batchDate: '2026-08-14',
    minThresholdMetres: 300
  },
];

export const INITIAL_ACCESSORY_STOCK: AccessoryStock[] = [];

export const INITIAL_QUOTES: Quote[] = [
  {
    id: 'quote-01-v2',
    projectId: 'proj-1',
    quoteNumber: 'ARCH-Q-2026-092-v2',
    baseQuoteNumber: 'ARCH-Q-2026-092',
    version: 2,
    versionLabel: 'v2.0 (Agreed MagnaFlow Specification)',
    revision: 'Rev B',
    status: 'accepted',
    isLocked: true,
    issueDate: '2026-09-18',
    validUntil: '2026-10-18',
    clientToken: 'sec_q01v2_matakana_accepted',
    supersedesId: 'quote-01-v1',
    clientName: 'Julian & Sarah Vance',
    clientEmail: 'julian.vance@nzvance.co.nz',
    clientPhone: '+64 21 892 4110',
    architect: 'Fearon Hay Architects',
    siteAddress: '88 Matakana Valley Road, Matakana Coast',
    region: 'Auckland / Matakana',
    windZone: 'Extra High',
    exposureZone: 'Zone D (Severe Marine)',
    accessDifficulty: 'Two Storey Standard',

    // Section 1: Roofing & Wall Cladding Zones (Priced per lm & m²)
    scopeZones: [
      {
        id: 'sz-1',
        title: 'Main Gable & Clerestory Roof',
        application: 'Roofing',
        profile: 'Archtech Super Seam 38mm',
        material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
        colorName: 'FlaxPod / Slate',
        areaM2: 285,
        trayPanWidthMm: 450,
        calculatedLinearMetres: 633.3,
        ratePerLm: 34.50,
        totalNZD: 21848.85,
        pitchDegrees: 4,
        notes: 'Continuous tray pans up to 14m length with concealed thermal expansion clips.'
      },
      {
        id: 'sz-2',
        title: 'North & West Coastal Wall Cladding',
        application: 'Wall Cladding',
        profile: 'Archtech Interlocking Panels',
        material: 'The Roofing Store MagnaFlow®',
        colorName: 'MagnaFlow Slate Grey',
        areaM2: 80,
        trayPanWidthMm: 300,
        calculatedLinearMetres: 266.7,
        ratePerLm: 36.50,
        totalNZD: 9734.55,
        pitchDegrees: 90,
        notes: '25mm shadow reveal joint with secret fastener fixings.'
      }
    ],

    // Section 2: Architectural Flashings Matrix (Priced per lm by Girth Tier)
    flashings: [
      {
        id: 'fl-1',
        name: 'Ventilated Ridge Cap Flashing',
        type: 'Ridge Cap Vent',
        girthTier: '301-450mm',
        material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
        lengthLm: 34,
        foldsCount: 3,
        baseRatePerLm: 39.00,
        extraFoldRatePerLm: 0,
        calculatedRatePerLm: 39.00,
        totalNZD: 1326.00
      },
      {
        id: 'fl-2',
        name: 'Concealed Barge & Eaves Drip Flashing',
        type: 'Barge Flashing / Roll',
        girthTier: '151-300mm',
        material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
        lengthLm: 48,
        foldsCount: 4,
        baseRatePerLm: 28.50,
        extraFoldRatePerLm: 3.00,
        calculatedRatePerLm: 31.50,
        totalNZD: 1512.00
      },
      {
        id: 'fl-3',
        name: 'Heavy Duty Parapet Transition Capping',
        type: 'Parapet Capping',
        girthTier: '451-600mm',
        material: 'The Roofing Store MagnaFlow®',
        lengthLm: 22,
        foldsCount: 4,
        baseRatePerLm: 64.00,
        extraFoldRatePerLm: 4.00,
        calculatedRatePerLm: 68.00,
        totalNZD: 1496.00
      },
      {
        id: 'fl-4',
        name: 'Workshop Fabricated Internal Box Gutter',
        type: 'Custom Internal Box Gutter',
        girthTier: '601-900mm',
        material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
        lengthLm: 26,
        foldsCount: 5,
        baseRatePerLm: 74.00,
        extraFoldRatePerLm: 10.00,
        calculatedRatePerLm: 84.00,
        totalNZD: 2184.00
      },
      {
        id: 'fl-5',
        name: 'Window Head & Penetration Dressings',
        type: 'Window Head / Jamb Flashing',
        girthTier: '0-150mm',
        material: 'The Roofing Store MagnaFlow®',
        lengthLm: 36,
        foldsCount: 3,
        baseRatePerLm: 24.50,
        extraFoldRatePerLm: 0,
        calculatedRatePerLm: 24.50,
        totalNZD: 882.00
      }
    ],

    // Section 3: Hardware, Fixings & Underlay Catalogue Items
    hardwareItems: [
      {
        id: 'hwi-1',
        name: 'TRS Super Seam 316 Stainless Sliding Expansion Clips',
        category: 'Clips & Fixings',
        quantity: 4,
        unit: 'boxes (500 pcs)',
        unitCostNZD: 185.00,
        sellRateNZD: 245.00,
        totalNZD: 980.00
      },
      {
        id: 'hwi-2',
        name: 'TRS Fixed Base Clips (Wind Suction Restraint)',
        category: 'Clips & Fixings',
        quantity: 3,
        unit: 'boxes (500 pcs)',
        unitCostNZD: 140.00,
        sellRateNZD: 185.00,
        totalNZD: 555.00
      },
      {
        id: 'hwi-3',
        name: 'TRS Vapour-Permeable Synthetic Breather Underlay',
        category: 'Underlay & Membranes',
        quantity: 8,
        unit: 'rolls (50m²)',
        unitCostNZD: 210.00,
        sellRateNZD: 295.00,
        totalNZD: 2360.00
      },
      {
        id: 'hwi-4',
        name: 'Kiwicolour Color-Matched EPDM Washer Screws (Class 4)',
        category: 'Fasteners',
        quantity: 3,
        unit: 'tubs (1000 pcs)',
        unitCostNZD: 95.00,
        sellRateNZD: 135.00,
        totalNZD: 405.00
      },
      {
        id: 'hwi-5',
        name: 'High-Performance MS Polymer Architectural Sealant',
        category: 'Consumables & Sundries',
        quantity: 18,
        unit: 'cartridges',
        unitCostNZD: 16.50,
        sellRateNZD: 26.00,
        totalNZD: 468.00
      }
    ],

    // Section 4: Labour Pricing Matrix
    labourItems: [
      {
        id: 'lbi-1',
        title: 'Roofing Tray Installation & Seaming (Super Seam 38mm)',
        application: 'Roofing',
        profile: 'Archtech Super Seam 38mm',
        basis: 'm2',
        quantity: 285,
        baseRate: 44.00,
        pitchMultiplier: 1.05,
        accessMultiplier: 1.15,
        windMultiplier: 1.10,
        effectiveRate: 58.44,
        totalNZD: 16655.40
      },
      {
        id: 'lbi-2',
        title: 'Architectural Wall Cladding Fixing (Interlocking Panels)',
        application: 'Wall Cladding',
        profile: 'Archtech Interlocking Panels',
        basis: 'm2',
        quantity: 80,
        baseRate: 58.00,
        pitchMultiplier: 1.0,
        accessMultiplier: 1.20,
        windMultiplier: 1.05,
        effectiveRate: 73.08,
        totalNZD: 5846.40
      },
      {
        id: 'lbi-3',
        title: 'Specialist Flashing Dressings, Box Gutters & Penetrations',
        application: 'Roofing',
        profile: 'Archtech Super Seam 38mm',
        basis: 'lm',
        quantity: 166,
        baseRate: 22.00,
        pitchMultiplier: 1.0,
        accessMultiplier: 1.15,
        windMultiplier: 1.0,
        effectiveRate: 25.30,
        totalNZD: 4199.80
      },
      {
        id: 'lbi-4',
        title: 'SiteWise Green Safety Protocol, Scaffold Tag & Job Handover Signoff',
        application: 'Roofing',
        profile: 'Archtech Super Seam 38mm',
        basis: 'lump_sum',
        quantity: 1,
        baseRate: 3850.00,
        pitchMultiplier: 1.0,
        accessMultiplier: 1.0,
        windMultiplier: 1.0,
        effectiveRate: 3850.00,
        totalNZD: 3850.00
      }
    ],

    // Section 5: Upgrades
    upgrades: [
      {
        id: 'up-1',
        title: 'Upgrade to Kiwicolour® Zenex+ Extreme Coastal Alloy',
        description: 'Ultimate marine corrosion resistance from The Roofing Store with 25-year coastal durability guarantee.',
        additionalCostNZD: 4800,
        selected: false
      },
      {
        id: 'up-2',
        title: 'Archtech Integrated Hidden Box Gutters with Sump Weirs',
        description: 'Completely concealed architectural eavesline with 0.8mm stainless box gutters and emergency overflows.',
        additionalCostNZD: 3450,
        selected: true
      },
      {
        id: 'up-3',
        title: 'Acoustic Sound-Dampening Decibel Strip Under Pans',
        description: 'Reduces rain noise impact on low-pitch bedroom wing by up to 14dB.',
        additionalCostNZD: 1850,
        selected: false
      }
    ],

    // Fallbacks
    roofAreaM2: 365,
    profile: 'Archtech Super Seam 38mm',
    material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
    colorName: 'FlaxPod / Slate',

    // Section 6: Freight & Logistics
    freightItems: [
      {
        id: 'frt-1',
        description: 'The Roofing Store HIAB Crane Delivery (Matakana Valley Site)',
        carrier: 'The Roofing Store Logistics',
        unit: 'trip',
        quantity: 1,
        costNZD: 380.00,
        sellRateNZD: 450.00,
        totalNZD: 450.00,
        notes: 'Direct delivery to site with 14m boom crane reach for scaffolding drop.'
      },
      {
        id: 'frt-2',
        description: 'Coil Pallet Return & Recyclable Packaging Clearance',
        carrier: 'The Roofing Store Logistics',
        unit: 'trip',
        quantity: 1,
        costNZD: 180.00,
        sellRateNZD: 215.00,
        totalNZD: 215.00,
        notes: 'Timber cradle recovery.'
      }
    ],

    // Totals & Markup
    materialTotalNZD: 31583.40,
    flashingsTotalNZD: 7400.00,
    hardwareTotalNZD: 4768.00,
    freightTotalNZD: 665.00,
    labourTotalNZD: 30551.60,

    costTotalNZD: 64280.00,
    markupAmountNZD: 17123.00,
    markupPercent: 20.0,
    marginPercent: 16.7,
    markupMode: 'overall',
    categoryMarkups: {
      materials: 20.0,
      flashings: 20.0,
      hardware: 25.0,
      freight: 15.0,
      labour: 20.0
    },

    subtotalNZD: 82168.00,
    gstNZD: 12325.20,
    totalNZD: 94500.00,

    createdAt: '2026-09-18',
    expiresAt: '2026-10-18',
    clientSignature: 'Julian Vance',
    signedAt: '2026-09-22',
    acceptedBy: {
      name: 'Julian Vance',
      email: 'julian.vance@nzvance.co.nz',
      timestamp: '2026-09-22T10:45:00Z',
      notes: 'Accepted via digital portal link. Authorized to proceed with 30% deposit invoice.',
      signatureUrl: 'Julian Vance'
    },
    auditTrail: [
      {
        id: 'aud-01-v2-acc',
        timestamp: '2026-09-22T10:45:00Z',
        action: 'accepted',
        actor: 'Julian Vance (Client)',
        actorType: 'client',
        details: 'Quote accepted for $94,500.00 NZD. Immutable version locked. Client portal account activated.',
        versionNumber: 2
      },
      {
        id: 'aud-01-v2-view',
        timestamp: '2026-09-19T08:21:00Z',
        action: 'viewed',
        actor: 'Julian Vance (Client)',
        actorType: 'client',
        details: 'Quote viewed via secure client token link.',
        versionNumber: 2
      },
      {
        id: 'aud-01-v2-crt',
        timestamp: '2026-09-18T10:00:00Z',
        action: 'created',
        actor: 'Marcus Kuhtze (Staff)',
        actorType: 'staff',
        details: 'Version 2 created replacing v1.0. Upgraded to MagnaFlow alloy per client request.',
        versionNumber: 2
      }
    ]
  },

  // 1b. PROJECT 1: VERSION 1 (SUPERSEDED)
  {
    id: 'quote-01-v1',
    projectId: 'proj-1',
    quoteNumber: 'ARCH-Q-2026-092-v1',
    baseQuoteNumber: 'ARCH-Q-2026-092',
    version: 1,
    versionLabel: 'v1.0 (Initial Standard Spec)',
    revision: 'Rev A',
    status: 'superseded',
    isLocked: true,
    issueDate: '2026-09-02',
    validUntil: '2026-10-02',
    createdAt: '2026-09-02',
    expiresAt: '2026-10-02',
    clientToken: 'sec_q01v1_matakana_initial',
    supersededById: 'quote-01-v2',
    supersededAt: '2026-09-18',
    supersededReason: 'Client requested upgrade to The Roofing Store MagnaFlow® severe marine alloy and ventilated ridge system per architect recommendation.',
    clientName: 'Julian & Sarah Vance',
    clientEmail: 'julian.vance@nzvance.co.nz',
    clientPhone: '+64 21 892 4110',
    architect: 'Fearon Hay Architects',
    siteAddress: '88 Matakana Valley Road, Matakana Coast',
    region: 'Auckland / Matakana',
    windZone: 'Extra High',
    exposureZone: 'Zone D (Severe Marine)',
    accessDifficulty: 'Two Storey Standard',
    roofAreaM2: 365,
    profile: 'Archtech Super Seam 38mm',
    material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
    colorName: 'FlaxPod / Slate',
    scopeZones: [
      {
        id: 'sz-1-v1',
        title: 'Main Gable Roof Trays (Standard Vitor+)',
        application: 'Roofing',
        profile: 'Archtech Super Seam 38mm',
        material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
        colorName: 'FlaxPod / Slate',
        areaM2: 285,
        trayPanWidthMm: 450,
        calculatedLinearMetres: 633.3,
        ratePerLm: 31.00,
        totalNZD: 19632.30,
        pitchDegrees: 15
      }
    ],
    flashings: [],
    hardwareItems: [],
    freightItems: [],
    labourItems: [],
    upgrades: [],
    materialTotalNZD: 28400.00,
    flashingsTotalNZD: 6200.00,
    hardwareTotalNZD: 4100.00,
    freightTotalNZD: 600.00,
    labourTotalNZD: 28200.00,
    costTotalNZD: 59000.00,
    markupAmountNZD: 17700.00,
    markupPercent: 20.0,
    marginPercent: 16.7,
    subtotalNZD: 76000.00,
    gstNZD: 11400.00,
    totalNZD: 87400.00,
    auditTrail: [
      {
        id: 'aud-01-v1-sup',
        timestamp: '2026-09-18T09:12:00Z',
        action: 'superseded',
        actor: 'Marcus Kuhtze (Staff)',
        actorType: 'staff',
        details: 'Superseded by Version 2 (ARCH-Q-2026-092-v2). MagnaFlow upgrade requested.',
        versionNumber: 1
      },
      {
        id: 'aud-01-v1-crt',
        timestamp: '2026-09-02T14:30:00Z',
        action: 'created',
        actor: 'Marcus Kuhtze (Staff)',
        actorType: 'staff',
        details: 'Initial proposal drafted and issued to Julian & Sarah Vance.',
        versionNumber: 1
      }
    ]
  },


];

export const INITIAL_EMAIL_RULES: EmailAutomationRule[] = [];

export const INITIAL_OUTBOX: OutboxEmail[] = [
  {
    id: 'out-1',
    ruleTitle: 'Post-Quote 48h Follow-up & Spec Review',
    recipientEmail: 'julian.vance@nzvance.co.nz',
    recipientName: 'Julian Vance',
    subject: 'Archtech Roofing Specification Follow-up - Matakana Coastal Ridge',
    body: 'Kia ora Julian,\n\nI hope your week is going well. We sent through the comprehensive architectural proposal and wind zone engineering notes for Matakana Coastal Ridge...',
    sentAt: '2026-10-04 09:30',
    status: 'opened'
  },
];

export const INITIAL_SITE_INSPECTIONS: SiteVisitInspection[] = [
  {
    id: 'insp-1',
    projectId: 'proj-1',
    projectTitle: 'Matakana Coastal Ridge Residence',
    siteAddress: '88 Matakana Valley Road, Matakana Coast',
    inspector: 'Marcus Kuhtze (Archtech LBP 114820)',
    date: '2026-10-12',
    weatherCondition: 'Fine, 18°C, Light NW Breeze',
    windSpeedKmh: 14,
    plywoodMoisturePercent: 13.8,
    checklist: {
      substrateFlatness: true,
      plyMoistureCompliant: true,
      minimumFallVerified: true,
      underlayTensionAndLaps: true,
      expansionClipsCorrectlySpaced: true,
      penetrationUpstandsCompliant: true,
      fallProtectionCertified: true
    },
    notes: 'Substrate moisture is 13.8% (well below 18% limit). Valley gutter pans laid with 150mm laps. Sliding clips from The Roofing Store verified on east pitch.',
    punchListItems: [
      'Ensure temporary edge flashing is weighed down over weekend rain front',
      'Double check soft zinc dressing around plumber solar pipe penetration'
    ]
  }
];

export const INITIAL_TEAM_MEMBERS: TeamMember[] = [
  {
    id: 'team-1',
    name: 'Marcus Kuhtze',
    role: 'Managing Director (LBP)',
    accessLayer: 'full',
    lbpNumber: 'BP 114820 (Roofing & Cladding)',
    phone: '+64 21 555 0192',
    email: 'marcus@archtech.co.nz',
    authority: {
      canSignPS3: true,
      canApproveMilestones: true,
      canOrderMaterials: true,
      canConductSiteMeetings: true,
      canLogMeasures: true,
      canManageSnagging: true,
      canEditAuthorities: true
    },
    activeOnSite: true
  },
];

