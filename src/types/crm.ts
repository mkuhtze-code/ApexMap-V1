export type WindZone = 'Low' | 'Medium' | 'High' | 'Very High' | 'Extra High';
export type ExposureZone = 'Zone B (Inland)' | 'Zone C (Medium)' | 'Zone D (Severe Marine)' | 'Zone E (Geothermal)';

export type ProjectCategory = 
  | 'Residential Re-Roof'
  | 'New Residential Build'
  | 'Architectural Bespoke'
  | 'Commercial / Industrial'
  | 'Repairs & Maintenance';

export type ExistingRoofType = 
  | 'Corrugated Iron'
  | 'Decramastic / Metal Tile'
  | 'Concrete / Clay Tile'
  | 'Asbestos Super Six / Shingles'
  | 'Membrane / Butynol'
  | 'None (New Build)';

export type RoofingProfile = 
  // Standard Profiled Metal / Long-run
  | 'TRS Corrugate 0.40mm'
  | 'TRS Corrugate 0.55mm'
  | 'TRS Plumbdeck Trapezoidal 0.40mm'
  | 'TRS Plumbdeck Trapezoidal 0.55mm'
  | 'TRS Trimform / Commercial Rib'
  // Architectural Standing Seam & Tray Systems
  | 'Archtech Super Seam 38mm'
  | 'Archtech Super Seam 45mm'
  | 'Archtech Snaplock 25mm'
  | 'Archtech Snaplock 38mm'
  | 'Archtech Angle Seam'
  | 'Archtech Double Angle Seam'
  | 'Archtech Roll Seam / Roll Cap'
  | 'Archtech Interlocking Panels'
  | 'Archtech Weatherboard Step Panels'
  | 'Archtech Flat Lock Panels'
  // Compatibility alias
  | 'TRS Corrugate / Plumbdeck 0.55'
  // Staff-added profile from the pricing catalogue
  | (string & {});

export type CoilMaterial = 
  | 'Kiwicolour® Vitor+ 0.40mm (Residential Long-Run)'
  | 'Kiwicolour® Vitor+ PVDF (The Roofing Store)'
  | 'Kiwicolour® Zenex+ Extreme Coastal (VitorZX)'
  | 'Kiwicolour® Zenex+ Extreme Coastal'
  | 'Duralume® Architectural Alloy'
  | 'UniCote® Lux Architectural Pattern'
  | 'Euramax® Premium Architectural Metal'
  | 'The Roofing Store MagnaFlow®'
  | 'Architectural Copper (0.6mm)'
  | 'Terne-Coated Stainless Steel'
  | 'VMZinc® Anthra-Zinc'
  | 'Weathering Steel (CORTEN)'
  // Staff-added material from the pricing catalogue
  | (string & {});

export type LeadStage = 
  | 'new_inquiry'
  | 'site_measure'
  | 'quoting'
  | 'quote_sent'
  | 'contract_signed'
  | 'in_production'
  | 'won'
  | 'lost';

export interface LeadFollowUpTask {
  id: string;
  title: string;
  assignedTo: string;
  dueDate: string;
  completed: boolean;
  notes?: string;
}

export interface Lead {
  id: string;
  clientName: string;
  companyOrArchitect?: string;
  email: string;
  phone: string;
  projectAddress: string;
  region: string; // Auckland, Queenstown, Wanaka, etc.
  roofAreaM2: number;
  pitchDegrees: number;
  windZone: WindZone;
  exposureZone: ExposureZone;
  profilePreferred: RoofingProfile;
  materialPreferred: CoilMaterial;
  estimatedValueNZD: number;
  stage: LeadStage;
  category?: ProjectCategory;
  existingRoofType?: ExistingRoofType;
  isReRoof?: boolean;
  createdAt: string;
  nextFollowUpDate: string;
  /** How the enquiry reached us. Choices come from CRM tool settings. */
  source?: string;
  notes: string[];
  autoAckSent?: boolean;
  followUpTasks?: LeadFollowUpTask[];
}

export interface MilestoneItem {
  id: string;
  title: string;
  description: string;
  completed: boolean;
  completedAt?: string;
  inspectorName?: string;
  signoffRequired?: boolean;
}

export interface VariationLineItem {
  id: string;
  description: string;
  quantity: number;
  unit: string;
  rateNZD: number;
  /** Signed total ex GST: positive for added work, negative for removed work. */
  totalNZD: number;
  kind: 'add' | 'remove';
}

export interface VariationApprovalRecord {
  version: number;
  name: string;
  email: string;
  approvedAt: string;
  ipAddress?: string;
  userAgent?: string;
  note?: string;
  contentHash?: string;
}

export interface ProjectVariation {
  id: string;
  /** Stable id shared by all versions of the same variation. */
  groupId?: string;
  variationNumber?: string;
  title: string;
  description: string;
  reason?: string;
  sourceType?: 'job' | 'quote';
  quoteId?: string;
  quoteNumber?: string;
  lines?: VariationLineItem[];
  /** Ex GST signed value, kept for older records and helpers. */
  amountNZD: number;
  gstPercent?: number;
  gstAmountNZD?: number;
  totalIncGstNZD?: number;
  status: 'draft' | 'sent' | 'approved' | 'declined' | 'pending_client';
  version?: number;
  requestedAt: string;
  sentAt?: string;
  viewedAt?: string;
  approvedAt?: string;
  approvedBy?: VariationApprovalRecord;
  declinedAt?: string;
  declinedByName?: string;
  declinedByEmail?: string;
  declinedReason?: string;
  declinedIpAddress?: string;
  clientToken?: string;
  clientManageToken?: string;
  supersedesId?: string;
  supersededById?: string;
  supersededAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SitePhoto {
  id: string;
  url: string;
  caption: string;
  phase: string;
  takenAt: string;
  uploadedBy: string;
  isPublicToClient?: boolean;
  timestamp?: string;
  author?: string;
}

export type JobWorkflowStage = 
  | 'enquiry_measure' 
  | 'quoting' 
  | 'quote_sent' 
  | 'pre_start' 
  | 'active_onsite' 
  | 'qa_snagging' 
  | 'completed';

export interface JobChecklistItem {
  id: string;
  label: string;
  category: 'Pre-Start' | 'Substrate & Framing' | 'Underlay & Thermal' | 'Roll-forming & Trays' | 'Clips & Seaming' | 'Flashings & Penetrations' | 'Safety & Edge Protection' | 'Custom Site Check' | 'Clean Down' | 'Trays & Seaming';
  completed?: boolean;
  status: 'pass' | 'fail' | 'na' | 'pending';
  notes?: string;
  photoUrl?: string;
  completedAt?: string;
  inspectorName?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  required?: boolean;
}

export interface ArchitecturalPlan {
  id: string;
  title: string;
  sheetNumber: string; // e.g. "RC-01", "A-204"
  category: 'Roof Plan' | 'Flashing Details' | 'Penetrations' | 'Elevations' | 'Engineering';
  fileUrl: string;
  revision: string;
  date: string;
  notes?: string;
  author?: string;
  scale?: string;
  scaleCalibration?: {
    knownDistanceMm: number;
    drawingUnits: number;
    mmPerDrawingUnit: number;
    calibratedAt: string;
    calibratedBy: string;
  };
}

export interface TimeEntry {
  id: string;
  projectId: string;
  projectTitle: string;
  foreman: string;
  taskType: 'Site Measure' | 'Tray Rollforming' | 'Standing Seam Installation' | 'Flashing Folding' | 'Council Inspection' | 'Travel & Cartage';
  hours: number;
  date: string;
  billable: boolean;
  notes?: string;
}

export interface JobCostEntry {
  id: string;
  category: 'subcontract' | 'other';
  description: string;
  amountExGstNZD: number;
  date: string;
  supplier?: string;
  notes?: string;
  createdAt?: string;
}

export interface ActivityLogItem {
  id: string;
  entityId: string;
  entityType: 'project' | 'lead';
  type: 'note' | 'call' | 'email' | 'site_visit' | 'variation' | 'milestone' | 'time_logged' | 'status_change' | 'material_order';
  title: string;
  details: string;
  author: string;
  timestamp: string;
}

export interface ProjectVisibilitySettings {
  photos: boolean;
  deliveryDate: boolean;
  installStartDate: boolean;
  estimatedCompletionDate: boolean; // SENSITIVE: Default hidden, staff must explicitly enable
  documents: boolean;
}

export interface ProjectInvoice {
  id: string;
  invoiceNumber: string; // e.g. "INV-2026-041"
  projectId: string;
  quoteId?: string;
  quoteVersion?: number;
  dateIssued: string;
  dueDate: string;
  claimStage: string; // e.g. "Deposit (30%)", "Materials Onsite (40%)", "Tray Installation (20%)", "Practical Completion (10%)"
  amountNZD: number; // Subtotal before GST
  gstNZD: number;
  totalNZD: number;
  status: 'draft' | 'issued' | 'paid' | 'overdue';
  paidAt?: string;
  progressNotes: string;
  lineItems: { description: string; amountNZD: number }[];
}

export interface ProjectProgressNote {
  id: string;
  date: string;
  author: string;
  title: string;
  note: string;
  invoiceId?: string;
  isPublicToClient: boolean;
  photoUrl?: string;
}

export interface ProjectClientDocument {
  id: string;
  name: string;
  category: 'Quote' | 'Plan' | 'Warranty' | 'Compliance' | 'Specification' | 'Invoice';
  fileUrl: string;
  uploadedAt: string;
  uploadedBy: string;
  sharedWithClient: boolean;
  sizeBytes?: number;
}

export type SiteUpdateApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface SiteProgressUpdateSubmission {
  id: string;
  projectId: string;
  projectNumber?: string;
  projectTitle?: string;
  submittedAt: string;
  submittedBy: string; // Site staff name
  
  // Proposed updates from field
  notes?: string;
  photoUrls?: string[];
  proposedProgressPercent?: number;
  proposedStatus?: 'pre_construction' | 'in_progress' | 'snagging' | 'completed' | 'on_hold';
  proposedDeliveryDate?: string;
  proposedInstallStartDate?: string;
  proposedEstimatedCompletionDate?: string;
  
  // Internal Approval Gate State
  approvalStatus: SiteUpdateApprovalStatus;
  reviewedBy?: string; // Project Manager / Admin
  reviewedAt?: string;
  reviewNotes?: string;
  publishedToClient: boolean;
  
  // Edited values if PM revised before publishing
  editedNotes?: string;
  approvedPhotoUrls?: string[];
  approvedProgressPercent?: number;
  approvedDeliveryDate?: string;
  approvedInstallStartDate?: string;
  approvedEstimatedCompletionDate?: string;
}

export interface SalesOrderLine {
  id: string;
  description: string;
  quantity: number;
  unit: string;
  rateNZD: number;
  totalNZD: number;
}

export interface SalesOrderPaymentLine {
  id: string;
  label: string;
  amountNZD: number;
  dueDate?: string;
  notes?: string;
}

export type SalesOrderStatus =
  | 'draft'
  | 'sent'
  | 'accepted'
  | 'in_progress'
  | 'complete'
  | 'cancelled';

export interface ProjectSalesOrder {
  id: string;
  orderNumber: string;
  /** Price book revision used when this order was raised. */
  priceBookRevision?: PriceBookRevisionStamp;
  quoteId?: string;
  quoteNumber?: string;
  projectId?: string;
  clientName: string;
  clientEmail?: string;
  clientPhone?: string;
  siteAddress: string;
  orderDate: string;
  requiredDate?: string;
  notes?: string;
  lines: SalesOrderLine[];
  gstPercent: number;
  subtotalNZD: number;
  gstNZD: number;
  totalNZD: number;
  depositNZD: number;
  depositDueDate?: string;
  paymentSchedule: SalesOrderPaymentLine[];
  status: SalesOrderStatus;
  sentAt?: string;
  sentBy?: string;
  sentTo?: string;
  sentChannel?: string;
  sendNote?: string;
  acceptedAt?: string;
  startedAt?: string;
  completedAt?: string;
  cancelledAt?: string;
  cancelReason?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AcceptedQuoteLine {
  section?: string;
  description: string;
  quantity?: number;
  unit?: string;
  totalNZD: number;
}

/** Client-safe snapshot of the accepted quote, kept with the live job card. */
export interface AcceptedQuoteSnapshot {
  quoteId: string;
  quoteNumber: string;
  version: number;
  totalNZD: number;
  subtotalNZD?: number;
  acceptedAt?: string;
  acceptedByName?: string;
  lines: AcceptedQuoteLine[];
}

export type QuoteRevisionStatus = 'known' | 'revision unknown';
export type JobDataRevisionStatus = 'known' | 'revision unknown';

export interface Project {
  id: string;
  leadId?: string;
  projectNumber: string; // e.g. ARCH-2026-084
  title: string;
  clientName: string;
  clientEmail: string;
  clientPhone?: string;
  architect: string;
  headContractor: string;
  builder?: string;
  siteAddress: string;
  region: string;
  roofAreaM2: number;
  roofPitchDegrees?: number;
  category?: ProjectCategory;
  existingRoofType?: ExistingRoofType;
  isReRoof?: boolean;
  profile: RoofingProfile;
  material: CoilMaterial;
  colorName: string; // e.g. FlaxPod, Titania, Ebony
  windZone: WindZone;
  exposureZone: ExposureZone;
  contractValueNZD: number;
  startDate: string;
  targetCompletionDate: string;
  
  // High-Trust Visibility Controls (Default: estimated completion hidden)
  visibilitySettings?: ProjectVisibilitySettings;
  deliveryMethodId?: string;
  rollFormDueDate?: string;
  siteAccessNote?: string;
  deliveryDate?: string;
  installStartDate?: string;
  estimatedCompletionDate?: string;
  clientAccountActivated?: boolean;
  clientPortalToken?: string;
  currentAcceptedQuoteId?: string;
  /** Accepted scope and total, copied when the quote opens the live job card. */
  acceptedQuoteSnapshot?: AcceptedQuoteSnapshot;

  // Running Financials & Client Invoices
  invoices?: ProjectInvoice[];
  publicProgressNotes?: ProjectProgressNote[];
  clientDocuments?: ProjectClientDocument[];

  // Site Staff Approval Gate submissions
  siteUpdateSubmissions?: SiteProgressUpdateSubmission[];

  progressPercent: number;
  status: 'pre_construction' | 'in_progress' | 'snagging' | 'completed' | 'on_hold';
  jobStage?: JobWorkflowStage;
  milestones: MilestoneItem[];
  customChecklist?: JobChecklistItem[];
  architecturalPlans?: ArchitecturalPlan[];
  plans?: ArchitecturalPlan[];
  variations: ProjectVariation[];
  photos: SitePhoto[];
  sitePhotos?: SitePhoto[];
  timeEntries?: TimeEntry[];
  /** Hand-added subcontractor and other job costs, GST exclusive. */
  jobCostEntries?: JobCostEntry[];
  activityFeed?: ActivityLogItem[];
  allocatedCoilId?: string;
  ps3Status: 'pending' | 'drafted' | 'lodged_with_council' | 'approved';
  siteMeetings?: SiteMeetingRecord[];
  siteMeasures?: SiteMeasureRecord[];
  siteSurvey?: SiteMeasureRecord;
  snaggingItems?: SnaggingItem[];
  materialOrders?: OnsiteMaterialOrder[];
  salesOrders?: ProjectSalesOrder[];
  fieldSchedule?: SiteScheduleEvent[];
  siteTasks?: SiteTask[];
  flashingProfiles?: FlashingProfile[];
  flashingPins?: FlashingPin[];
  planMarkupAnnotations?: PlanMarkupAnnotation[];
  roofPlanModel?: any;
  /** Stage 1 job data move: set when quote versions are only in projects.metadata. */
  quoteRevisionStatus?: QuoteRevisionStatus;
  /** Stage 2 job data move: set when plans or orders are only in projects.metadata. */
  layoutPlanRevisionStatus?: JobDataRevisionStatus;
  salesOrdersRevisionStatus?: JobDataRevisionStatus;
  purchaseOrdersRevisionStatus?: JobDataRevisionStatus;
  /** Stage 3 job data move: set when activity, invoices or surveys are only in projects.metadata. */
  activityLogRevisionStatus?: JobDataRevisionStatus;
  invoicesRevisionStatus?: JobDataRevisionStatus;
  siteSurveyRevisionStatus?: JobDataRevisionStatus;
  /** Per-job site override, such as a start face chosen for site conditions. */
  siteOverride?: import('./offcutPlan').OffcutSiteOverride;
  roofMapFacets?: any[];
  /** Set when the roof model is cleared, so the Measure screen opens blank. */
  roofModelClearedAt?: string;
  aerialGeocode?: {
    lat: number;
    lng: number;
    formattedAddress: string;
    sourceAddressQuery?: string;
    placeId?: string;
    granularity?: string;
    source?: 'google_geocode' | 'linz_address' | 'nominatim_nz' | 'pin_manual';
    cachedAt: string;
  };
  driveFolderId?: string;
  driveFolderUrl?: string;
  /** Single job assignment: one person or one named crew. */
  assignedProfileId?: string;
  assignedCrewId?: string;
  createdBy?: string;
  colourConfirmedAt?: string;
  colourConfirmationNote?: string;
  portalMessages?: ClientPortalMessage[];
}

export interface ClientPortalMessage {
  id: string;
  senderType: 'client' | 'staff';
  senderName: string;
  message: string;
  createdAt: string;
  category?: 'question' | 'variation' | 'colour_confirm' | 'site_update';
  photoDataUrl?: string;
  photoCaption?: string;
}

export interface CoilStock {
  id: string;
  coilNumber: string;
  material: CoilMaterial;
  colorName: string;
  colorHex: string;
  thicknessMm: number;
  slitWidthMm: number;
  totalLinearMetres: number;
  allocatedLinearMetres: number;
  weightKg: number;
  locationBay: string;
  supplier: string;
  batchDate: string;
  minThresholdMetres: number;
}

export interface AccessoryStock {
  id: string;
  name: string;
  category: 'Clips & Fixings' | 'Underlay & Membranes' | 'Flashings' | 'Fasteners' | 'Gutters & Downpipes';
  unit: string;
  quantityOnHand: number;
  minStockLevel: number;
  unitCostNZD: number;
  specification: string;
}

// ----------------------------------------------------
// DYNAMIC PRICING SUITE & CATALOGUE MODELS
// ----------------------------------------------------

export type FlashingGirthTier = 
  | '0-150mm' 
  | '151-300mm' 
  | '301-450mm' 
  | '451-600mm' 
  | '601-900mm' 
  | '901-1200mm';

export type FlashingType = 
  | 'Ridge Cap Vent' 
  | 'Barge Flashing / Roll' 
  | 'Valley Gutter' 
  | 'Apron / Abutment Flashing' 
  | 'Parapet Capping' 
  | 'Drip Edge / Eaves Starter' 
  | 'Window Head / Jamb Flashing' 
  | 'Custom Internal Box Gutter' 
  | 'Chimney / Penetration Saddle';

export type AccessDifficulty = 'Single Storey Easy' | 'Two Storey Standard' | 'Three Storey / Cliffside / Complex' | 'Alpine Slope Access' | 'Island Barge Cartage';

// 1. Roll-formed & Folded Roof / Wall Cladding Zones
export interface ScopeZoneItem {
  id: string;
  title: string; // e.g. "Main Gable Roof Pitch", "North Facade Cladding"
  application: 'Roofing' | 'Wall Cladding';
  profile: RoofingProfile;
  material: CoilMaterial;
  colorName: string;
  areaM2: number;
  trayPanWidthMm: number; // e.g. 300, 450, 510
  calculatedLinearMetres: number; // areaM2 / (trayPanWidthMm / 1000)
  ratePerLm: number; // priced per linear metre
  totalNZD: number;
  pitchDegrees: number;
  notes?: string;
}

// 2. Flashings Line Items by Girth Tiers (priced per lm)
export interface FlashingLineItem {
  id: string;
  name: string; // e.g. "North Ridge Vent Flashing"
  type: FlashingType;
  girthTier: FlashingGirthTier;
  material: CoilMaterial;
  lengthLm: number;
  quantityLm?: number;
  foldsCount: number; // standard 3 folds included
  baseRatePerLm: number;
  extraFoldRatePerLm: number;
  calculatedRatePerLm: number;
  manualRateOverride?: number; // optional custom $/lm override
  totalNZD: number;
  notes?: string;
}

// 3. Hardware, Fixings & Underlay Items
export interface HardwareLineItem {
  id: string;
  name: string;
  category: 'Clips & Fixings' | 'Underlay & Membranes' | 'Fasteners' | 'Gutters & Downpipes' | 'Consumables & Sundries';
  quantity: number;
  unit: string;
  unitCostNZD: number;
  sellRateNZD: number;
  totalNZD: number;
  supplier?: string;
  itemCode?: string;
  notes?: string;
}

// 4. Freight, Cartage & Logistics Items
export interface FreightLineItem {
  id: string;
  description: string; // e.g. "The Roofing Store HIAB Crane Delivery - Auckland Metro"
  carrier: string; // e.g. "The Roofing Store Logistics", "Mainfreight", "Specialist Hiab Transport"
  unit: string; // "trip", "load", "pallet", "tonne", "lump sum"
  quantity: number;
  costNZD: number;
  sellRateNZD: number;
  totalNZD: number;
  notes?: string;
}

// 5. Labour Pricing Matrix Calculation
export interface LabourMatrixCalculation {
  id: string;
  title: string;
  application: 'Roofing' | 'Wall Cladding';
  profile: RoofingProfile;
  basis: 'm2' | 'lm' | 'hours' | 'lump_sum';
  quantity: number;
  baseRate: number;
  pitchMultiplier: number;
  accessMultiplier: number;
  windMultiplier: number;
  effectiveRate: number;
  totalNZD: number;
}

// Pricing Catalogue Master Definitions
export interface ProfileMaterialPrice {
  id: string;
  profile: RoofingProfile;
  material: CoilMaterial;
  pricePerLm: number; // wholesale / base roll-formed price per linear metre
  defaultPanWidthMm: number;
}

export interface FlashingGirthMatrixItem {
  id: string;
  girthTier: FlashingGirthTier;
  material: CoilMaterial;
  pricePerLm: number; // base folded price per linear metre for 3 standard folds
  extraFoldCostPerLm: number; // per fold over 3
  maxGirthMm?: number;
  fabricationRatePerLm?: number;
  coilCostPerLm?: number;
}

export interface LabourMatrixRule {
  id: string;
  profile: RoofingProfile;
  application: 'Roofing' | 'Wall Cladding';
  baseRatePerM2: number;
  baseRatePerLm: number;
  pitchFactors: {
    lowPitch3to10: number; // e.g. 1.0
    standardPitch11to25: number; // e.g. 1.05
    steepPitch26to35: number; // e.g. 1.25
    extremePitchOver35: number; // e.g. 1.50
    verticalCladding: number; // e.g. 1.35
  };
  accessFactors: {
    singleStorey: number; // 1.0
    twoStorey: number; // 1.15
    threeStoreyOrCliff: number; // 1.35
  };
}

export interface HardwareCatalogueItem {
  id: string;
  name: string;
  category: 'Clips & Fixings' | 'Underlay & Membranes' | 'Fasteners' | 'Gutters & Downpipes' | 'Consumables & Sundries';
  unit: string;
  defaultCostNZD: number;
  defaultSellRateNZD: number;
  specification: string;
}

export type PriceBookCategory = 
  | 'Roll-Formed Profiles'
  | 'Folded Flashings'
  | 'Clips & Fixings'
  | 'Underlay & Membranes'
  | 'Fasteners'
  | 'Gutters & Downpipes'
  | 'Consumables & Sundries'
  | 'Freight & Cartage'
  | 'Labour & Compliance';

export interface PriceBookItem {
  id: string;
  itemCode: string;
  name: string;
  category: PriceBookCategory;
  supplier: string; // "The Roofing Store", "Kiwi Steel", "Archtech Workshop", "Thermakraft", etc.
  unit: string;
  costPriceNZD: number;
  defaultMarkupPercent: number;
  sellPriceNZD: number;
  profile?: RoofingProfile;
  material?: CoilMaterial;
  girthTier?: FlashingGirthTier;
  specification?: string;
  isCustom?: boolean;
}

export interface PriceBookRevisionStamp {
  revision: number;
  date: string;
  label: string;
}

export interface MasterPricingCatalogue {
  lastUpdatedDate?: string;
  /** Simple revision number, raised when the back office changes price book rows. */
  priceBookRevision?: number;
  priceBookUpdatedAt?: string;
  priceBookRevisionDate?: string;
  trayProfiles?: any[];
  coilMaterials?: any[];
  /** Supplier and profile library (roof and wall). Stored in the same shared row: no migration. */
  wallProfiles?: import('./wallProfiles').WallProfile[];
  /** Suppliers for the profile library. Optional additive field. */
  profileSuppliers?: import('./wallProfiles').SupplierContact[];
  profileMaterialPrices: ProfileMaterialPrice[];
  flashingGirthMatrix: FlashingGirthMatrixItem[];
  labourMatrixRules: LabourMatrixRule[];
  hardwareCatalogue: HardwareCatalogueItem[];
  priceBook: PriceBookItem[];
}

export interface QuoteUpgradeOption {
  id: string;
  title: string;
  description: string;
  additionalCostNZD: number;
  selected: boolean;
}

export interface QuoteLineItem {
  id: string;
  category: string;
  description: string;
  quantity: number;
  unit: string;
  rateNZD: number;
  totalNZD: number;
}

export interface QuoteCategoryMarkups {
  materials: number; // e.g. 15%
  flashings: number; // e.g. 15%
  hardware: number;  // e.g. 20%
  freight: number;   // e.g. 10%
  labour: number;    // e.g. 25%
}

export interface SpreadsheetRow {
  id: string;
  sectionId: string;
  /** Built-in placeholder price only: no real row in the shared price book. */
  noPrice?: boolean;
  priceNote?: string;
  itemCode?: string;
  description: string;
  category: string;
  quantity: number;
  unit: string;
  wastagePercent: number;
  unitCostNZD: number;
  markupPercent: number;
  unitSellNZD: number;
  totalNZD: number;
  formula?: string;
  notes?: string;
  supplier?: string;
  isOptionalUpgrade?: boolean;
  /** True when a takeoff or system kit filled this row. */
  autoFilled?: boolean;
  autoSource?: string;

  // Dynamic Pricing Matrix link & variables
  isMatrixItem?: boolean;
  matrixType?: 'tray' | 'flashing' | 'rainwater' | 'fixed';
  profile?: RoofingProfile;
  material?: CoilMaterial;
  panSizeMm?: number;
  panSizeBand?: string;
  gaugeBand?: string;
  flashingType?: FlashingType;
  girthTier?: FlashingGirthTier;
  foldsCount?: number;
  rainwaterType?: 'spouting' | 'downpipe' | 'rainhead' | 'accessory';
  rainwaterProfile?: string;
  fixedItemLookupId?: string;
}

export interface DynamicPricingMatrixState {
  lastUpdated: string;
  updatedBy: string;
  trayProfiles: ProfilePricingDefState[];
  coilMaterials: MaterialPricingDefState[];
  flashingTypes: FlashingTypePricingDefState[];
  flashingGirthTiers: Record<FlashingGirthTier, number>;
  auditLog: PricingMatrixAuditEntry[];
}

export interface ProfilePricingDefState {
  profile: RoofingProfile;
  baseFormingRatePerLm: number;
  upstandAllowanceMm: number;
  supportedPanSizesMm: number[];
  defaultPanSizeMm: number;
  application: 'Roofing' | 'Wall Cladding' | 'Roofing & Wall';
}

export interface MaterialPricingDefState {
  material: CoilMaterial;
  code: string;
  gaugeBand: '0.55mm' | '0.70mm' | '0.80mm' | '0.90mm' | '0.6mm';
  baseFlatSheetRatePerM2: number;
  materialFactor: number;
  extraFoldCostPerLm: number;
  warrantyYears: number;
  supplier: string;
}

export interface FlashingTypePricingDefState {
  type: FlashingType;
  complexityBaseRatePerLm: number;
  standardFolds: number;
}

export interface PricingMatrixAuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  details: string;
  affectedQuotesCount?: number;
}

export interface SpreadsheetSection {
  id: string;
  title: string;
  colorTag: string;
  collapsed?: boolean;
  sectionType?: 'roof' | 'wall_cladding' | 'flashings' | 'rainwater' | 'hardware' | 'underlay' | 'labour' | 'custom';
  totalM2?: number; // Total m² defined for this scope area (e.g. 285 m² for roof, 140 m² for cladding)
  defaultMaterial?: CoilMaterial; // Universal section material that populates line items
  defaultProfile?: RoofingProfile; // Universal section profile
  defaultPanSizeMm?: number; // Universal section pan width
  defaultColor?: string;
}

export interface OneDriveFolderMapping {
  category: 'Quotes' | 'Drawings' | 'SitePhotos' | 'Compliance' | 'SupplierOrders';
  title: string;
  folderPattern: string;
  autoSync: boolean;
  syncedFilesCount: number;
  lastSyncedAt?: string;
}

export interface OneDriveFileItem {
  id: string;
  fileName: string;
  folderPath: string;
  category: string;
  fileSizeBytes: number;
  extension: 'xlsx' | 'pdf' | 'csv' | 'dwg' | 'jpg';
  uploadedAt: string;
  webUrl: string;
  status: 'synced' | 'pending' | 'uploading';
}

export interface OneDriveConfig {
  connected: boolean;
  accountEmail?: string;
  tenantName?: string;
  rootFolderPath: string;
  autoSyncOnQuoteSave: boolean;
  mappings: OneDriveFolderMapping[];
  recentFiles: OneDriveFileItem[];
  lastSyncTimestamp?: string;
}

export type QuoteStatus = 
  | 'draft' 
  | 'sent' 
  | 'viewed' 
  | 'viewed_by_client' 
  | 'expired' 
  | 'accepted' 
  | 'declined' 
  | 'superseded' 
  | 'cancelled';

export type ClientQuoteReplyKind =
  | 'question'
  | 'photo'
  | 'change_request'
  | 'pricing_request'
  | 'decline'
  | 'colour_confirmation';

export interface ClientQuoteReply {
  id: string;
  kind: ClientQuoteReplyKind;
  message: string;
  authorName?: string;
  authorEmail?: string;
  createdAt: string;
  version: number;
  ipAddress?: string;
  photoName?: string;
  photoDataUrl?: string;
}

export interface QuoteAuditEntry {
  id: string;
  timestamp: string;
  action: 
    | 'created' 
    | 'sent' 
    | 'viewed' 
    | 'accepted' 
    | 'declined' 
    | 'expired' 
    | 'superseded' 
    | 'recalculated_matrix' 
    | 'material_switched' 
    | 'manual_override' 
    | 'amendment_requested' 
    | 'pricing_requested';
  actor: string;
  actorType: 'staff' | 'client' | 'system';
  details: string;
  versionNumber: number;
  ipAddress?: string;
}

export interface Quote {
  id: string;
  projectId?: string;
  leadId?: string;
  title?: string;
  quoteNumber: string;
  baseQuoteNumber?: string; // e.g. "Q-1049"
  version?: number; // 1, 2, 3...
  versionLabel?: string; // e.g. "v1.0 Initial", "v2.0 MagnaFlow Spec"
  revision?: string; // e.g. "Rev A", "Rev B", "Rev C (Final)"
  
  // Immutability & Status
  status: QuoteStatus;
  isLocked?: boolean; // True once accepted or superseded (cannot be edited silently)
  issueDate?: string;
  validUntil?: string; // 30-day validity from issueDate
  clientToken?: string; // Secure unique link token
  clientManageToken?: string; // Staff-only key that allows the server copy to change
  
  // Versioning linkage
  supersededById?: string;
  supersedesId?: string;
  supersededReason?: string;
  supersededAt?: string;

  // Acceptance & Audit
  acceptedBy?: {
    name: string;
    email: string;
    timestamp: string;
    ipAddress?: string;
    notes?: string;
    signatureUrl?: string;
  };
  declinedReason?: string;
  // Reply and follow-up clock state. These are stored outside the issued offer
  // content so adding a reply never creates a new quote version.
  sentAt?: string;
  followUpDays?: number;
  followUpDueDate?: string;
  followUpOwner?: string;
  nextAction?: string;
  lastContactAt?: string;
  lastContactNote?: string;
  clientReplies?: ClientQuoteReply[];
  clientAmendmentRequest?: string | {
    requestedAt: string;
    message: string;
    type: 'pricing' | 'amendment';
  };
  auditTrail?: QuoteAuditEntry[];

  clientName: string;
  clientEmail: string;
  clientPhone: string;
  architect: string;
  siteAddress: string;
  region: string;
  windZone: WindZone;
  exposureZone: ExposureZone;
  accessDifficulty: AccessDifficulty;
  
  // Dynamic scope sections
  scopeZones: ScopeZoneItem[];
  flashings: FlashingLineItem[];
  hardwareItems: HardwareLineItem[];
  freightItems: FreightLineItem[];
  labourItems: LabourMatrixCalculation[];
  upgrades: QuoteUpgradeOption[];

  /** Price book revision this quote was priced on. */
  priceBookRevision?: PriceBookRevisionStamp;

  // Excel-grade spreadsheet grid rows & sections
  spreadsheetSections?: SpreadsheetSection[];
  spreadsheetRows?: SpreadsheetRow[];
  quoteSections?: SpreadsheetSection[];
  quoteRows?: SpreadsheetRow[];
  oneDriveSyncStatus?: 'synced' | 'pending' | 'not_synced';
  oneDriveFolderUrl?: string;

  // Fallbacks & compatibility line items
  items?: QuoteLineItem[];
  /** Supplier branch whose freight and lead time apply to this quote. */
  supplierBranch?: string;
  supplierLeadDays?: number;
  roofAreaM2: number;
  profile: RoofingProfile;
  material: CoilMaterial;
  colorName: string;

  // Commercial totals & Markup
  materialCostNZD?: number;
  materialTotalNZD: number;
  
  flashingsCostNZD?: number;
  flashingsTotalNZD: number;
  
  hardwareCostNZD?: number;
  hardwareTotalNZD: number;
  
  freightCostNZD?: number;
  freightTotalNZD: number;
  
  labourCostNZD?: number;
  labourTotalNZD: number;

  costTotalNZD?: number; // wholesale cost
  markupAmountNZD?: number;
  markupPercent: number; // e.g. 15%
  marginPercent: number; // gross margin % (e.g. 13%)
  markupMode?: 'overall' | 'category';
  categoryMarkups?: QuoteCategoryMarkups;

  subtotalNZD: number;
  gstNZD: number;
  totalNZD: number;

  createdAt: string;
  expiresAt: string;
  clientSignature?: string;
  signedAt?: string;
  notes?: string;
  roofPlanModel?: any;
  lastTakeoffAppliedAt?: string;
  lastTakeoffSource?: 'takeoff' | 'system-kit' | 'manual';
  appliedSystemKit?: {
    id: string;
    name: string;
    version: string;
    rulesVersion: string;
    appliedAt: string;
    facts: Record<string, number | string | undefined>;
  };

  // Project Scope & Classification (All Profiled Metal Roofing)
  category?: ProjectCategory;
  existingRoofType?: ExistingRoofType;
  isReRoof?: boolean;
  scaffoldingRequired?: boolean;
  purlinScrewDown?: boolean;

  // Proposal Presentation & Customization
  proposalTemplate?: 'architectural' | 'residential_reroof' | 'commercial_tender' | 'modern_minimal';
  proposalDetailLevel?: 'holistic' | 'itemized_rates' | 'itemized_no_rates' | 'section_summary';
  proposalInclusions?: string[];
  proposalExclusions?: string[];
  proposalCoverLetter?: string;
  proposalPaymentMilestones?: { stage: string; percentage: number; description: string }[];
}

export interface EmailAutomationRule {
  id: string;
  title: string;
  triggerEvent: 
    | 'quote_sent_48h'
    | 'quote_expiring_7d'
    | 'site_measure_completed'
    | 'milestone_substrate_ready'
    | 'project_qa_completed';
  subjectTemplate: string;
  bodyTemplate: string;
  enabled: boolean;
  delayHours: number;
  sendCount: number;
}

export interface OutboxEmail {
  id: string;
  ruleTitle: string;
  recipientEmail: string;
  recipientName: string;
  subject: string;
  body: string;
  sentAt: string;
  status: 'delivered' | 'opened' | 'clicked';
}

export interface SiteVisitInspection {
  id: string;
  projectId: string;
  projectTitle: string;
  projectAddress?: string;
  siteAddress?: string;
  inspector?: string;
  inspectorName?: string;
  date: string;
  weatherCondition: string;
  windSpeedKmh?: number;
  plywoodMoisturePercent?: number;
  moisturePercent?: number;
  items?: JobChecklistItem[];
  checklist?: JobChecklistItem[] | {
    substrateFlatness: boolean;
    plyMoistureCompliant: boolean;
    minimumFallVerified: boolean;
    underlayTensionAndLaps: boolean;
    expansionClipsCorrectlySpaced: boolean;
    penetrationUpstandsCompliant: boolean;
    fallProtectionCertified: boolean;
  };
  passed?: boolean;
  notes: string;
  punchList?: string[];
  punchListItems?: string[];
  photos?: any[];
  signoffSignature?: string;
}

// ----------------------------------------------------
// UNIVERSAL ON-SITE FIELD HUB & AUTHORITY MODELS
// ----------------------------------------------------

export type AccessLayer = 'light' | 'standard' | 'full' | 'office';

export type TeamRole = 
  | 'Managing Director (LBP)' 
  | 'Site Foreman' 
  | 'Machine / Rollforming Lead' 
  | 'Installer / Tradesman' 
  | 'Apprentice' 
  | 'Project Coordinator';

export interface FieldAuthority {
  canSignPS3: boolean;
  canApproveMilestones: boolean;
  canOrderMaterials: boolean;
  canConductSiteMeetings: boolean;
  canLogMeasures: boolean;
  canManageSnagging: boolean;
  canEditAuthorities: boolean;
}

export interface TeamMember {
  id: string;
  name: string;
  role: TeamRole;
  accessLayer?: AccessLayer;
  lbpNumber?: string;
  phone: string;
  email: string;
  authority: FieldAuthority;
  activeOnSite?: boolean;
}

export interface SiteMeetingRecord {
  id: string;
  projectId: string;
  date: string;
  time: string;
  attendees: {
    architect?: string;
    builder?: string;
    client?: string;
    archtechLead: string;
    others?: string;
  };
  meetingType: 'Pre-Start Coordination' | 'Architectural Detail Review' | 'Progress & Snag Walk' | 'Council Inspection Alignment';
  notes: string;
  actionItems: {
    id: string;
    action: string;
    assignedTo: string;
    dueDate: string;
    completed: boolean;
  }[];
  signedOffBy?: string;
}

export interface SiteMeasureLineItem {
  id: string;
  name?: string; // e.g. "North Ridge Line", "Barge Rake Left", "Chimney Apron Upstand"
  title?: string;
  code?: string;
  reference?: string;
  category: 'Ridge' | 'Barge' | 'Eaves' | 'Valley' | 'Apron' | 'Parapet' | 'Penetration' | 'Wall Cladding' | 'Cladding' | 'Custom' | 'Tray';
  lengthMm?: number;
  measuredLengthMm?: number;
  planLengthMm?: number;
  pitchDegrees?: number;
  slopeLengthMm?: number; // Calculated true slope length if pitch is applied
  count?: number;
  girthTier?: FlashingGirthTier;
  profileId?: string;
  method?: 'tape_manual' | 'laser_edm' | 'calibrated_drawing' | 'calculated' | 'estimate' | 'laser' | 'tape' | 'plan';
  linkedFlashingProfileId?: string;
  linkedFlashingPresetId?: string;
  notes?: string;
  photoUrl?: string;
}

export interface SubstrateChecklist {
  plywoodThicknessMm?: number; // e.g. 17mm or 19mm CD structural
  substrateType?: string;
  moistureContentPercent?: number; // NZBC standard requires <18%
  timberMoisturePercent?: number;
  isCompliantMoisture?: boolean;
  moistureCompliant?: boolean;
  expansionGapsChecked?: boolean; // 2mm to 3mm expansion joints
  fastenerFlushChecked?: boolean; // Screws countersunk flush
  cavityBattensChecked?: boolean;
  ventilationCavityChecked?: boolean;
  underlayType?: string;
  underlayLapsTaped?: boolean;
  underlayTapedLapsChecked?: boolean;
  plyThicknessOk?: boolean;
  purlinSpacingOk?: boolean;
  fallVerified?: boolean;
  underlayClearanceOk?: boolean;
  antiPondingBoardsOk?: boolean;
  notes?: string;
}

export interface SiteMeasureRecord {
  id: string;
  projectId: string;
  surveyNumber?: string;
  measuredBy?: string;
  surveyor?: string;
  surveyorName?: string;
  date: string;
  dateSurveyed?: string;
  status?: 'draft' | 'reviewed' | 'approved';
  ridgeLengthLm?: number;
  eavesLengthLm?: number;
  bargeLengthLm?: number;
  valleyLengthLm?: number;
  roofPitchDegrees?: number;
  pitchDeg?: number;
  substrateType?: string;
  moistureContentPercent?: number;
  signedOff?: boolean;
  notes?: string;
  panTrayCount?: number;
  longestTrayLm?: number;
  laserScanCompleted?: boolean;
  substrateMoisturePercent?: number;
  flashingGirthNotes?: string;
  customNotes?: string;
  lineItems?: SiteMeasureLineItem[];
  substrateChecklist?: SubstrateChecklist;
  weatherConditions?: string;
  signedOffBy?: string;
  signedOffAt?: string;
  approvedBy?: string;
  approvedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SnaggingItem {
  id: string;
  projectId: string;
  title: string;
  location: string;
  severity: 'Critical (Water Ingress Risk)' | 'Moderate (Aesthetic / Flashing)' | 'Minor (Clean / Scuff)';
  reportedBy: string;
  assignedTo: string;
  createdAt: string;
  photoUrl?: string;
  status: 'Open' | 'In Progress' | 'Resolved & Verified';
  resolutionNotes?: string;
  resolvedAt?: string;
  notes?: string;
}

export type PurchaseOrderStatus =
  | 'Draft'
  | 'Ready to send'
  | 'Sent'
  | 'Part received'
  | 'Received'
  | 'Cancelled';

export interface PurchaseOrderReceiptLine {
  itemId: string;
  itemDescription: string;
  unit: string;
  quantity: number;
  invoiceUnitCostNZD?: number;
}

export interface PurchaseOrderReceipt {
  id: string;
  receivedAt: string;
  receivedBy: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  lines: PurchaseOrderReceiptLine[];
  /** Cost ex GST for this receipt, from received quantity x invoice unit cost. */
  subtotalExGst: number;
  gst: number;
  totalIncGst: number;
  /** True when a received line has no entered invoice unit cost. */
  costPending: boolean;
}

export interface OnsiteMaterialOrder {
  id: string;
  orderNumber: string;
  /** Price book revision used when this order was raised. */
  priceBookRevision?: PriceBookRevisionStamp;
  projectId: string;
  projectNumber: string;
  orderedBy: string;
  supplier: string;
  orderDate: string;
  requiredByDate?: string;
  notes?: string;
  urgency: 'Standard Delivery' | 'Urgent Same-Day HIAB' | 'Foreman Branch Collection';
  items: {
    id: string;
    itemDescription: string;
    category: string;
    quantity: number;
    unit: string;
    /** Buy rate for one unit, GST exclusive. */
    rateNZD?: number;
    /** Quantity x rate, GST exclusive. */
    lineTotalNZD?: number;
    urgencyReason?: string;
    /** Real supplier invoice cost for one unit, GST exclusive. */
    invoiceUnitCostNZD?: number;
  }[];
  deliverySiteAddress: string;
  /** Where the supplier delivers: the job site or the Archtech yard. */
  deliveryDestination?: 'site' | 'yard';
  deliveryAddress?: string;
  /** GST rate applied to this PO, copied from the GST setting when saved. */
  gstPercent?: number;
  status: 'Draft' | 'Ready to send' | 'Sent' | 'Part received' | 'Received' | 'Cancelled' | 'Sent to The Roofing Store' | 'Dispatched / In Transit' | 'Received On Site';
  /** Send evidence recorded by staff. */
  sentAt?: string;
  sentBy?: string;
  sentChannel?: string;
  sentTo?: string;
  sentNote?: string;
  cancelledAt?: string;
  cancelledBy?: string;
  cancelReason?: string;
  /** Receipts recorded as goods arrive. Each receipt is counted once. */
  receipts?: PurchaseOrderReceipt[];
  deliveryEta?: string;
  /** Supplier invoice number recorded when the order is received. */
  invoiceNumber?: string;
  /** Date printed on the supplier invoice. */
  invoiceDate?: string;
  /** Sum of quantity x invoice unit cost, GST exclusive. */
  invoiceCostNZD?: number;
  receivedAt?: string;
  receivedBy?: string;
  /** Where the order came from: saved take-off counts or a manual/express line. */
  sourceKind?: 'model' | 'manual';
  /** Fingerprint of the exact current take-off lines when the order was written. */
  sourceFingerprint?: string;
  /** Saved model / rule revision when the order was written. */
  sourceRevision?: string;
  /** Exact order lines captured from current take-off counts. */
  sourceLines?: {
    key: string;
    category: string;
    description: string;
    quantity: number;
    unit: string;
  }[];
  /** ISO time when the source snapshot was captured. */
  sourceCapturedAt?: string;
  /** Required reason for manual or express lines. */
  manualReason?: string;
  /** Branch lead time in days, from the supplier register. */
  leadTimeDays?: number;
  /** Branch freight for this order, from the supplier register. */
  freightNZD?: number;
  trspoReference?: string;
  /** Legacy blob totals kept for old records; new totals are computed from items. */
  subtotalExGst?: number;
  gst?: number;
  totalIncGst?: number;
}

export interface SiteScheduleEvent {
  id: string;
  projectId: string;
  title: string;
  date: string;
  type: 'Scaffold Inspection' | 'HIAB Crane Delivery' | 'Rollforming Start' | 'Underlay Dry-In' | 'Council Inspection' | 'PS3 Handover';
  crewAssigned: string[];
  notes?: string;
}


// ----------------------------------------------------
// ONSITE COMMUNICATION LAYER + FLASHING MARKUP
// ----------------------------------------------------

export interface SiteTask {
  id: string;
  projectId: string;
  title: string;
  description?: string;
  status: 'open' | 'done';
  assignedTo?: string;
  createdBy: string;
  createdAt: string;
  completedAt?: string;
  completedBy?: string;
  priority?: 'normal' | 'high';
}

export type FlashingSegmentKind = 'leg' | 'open_hem' | 'closed_hem' | 'crush_fold' | 'drip' | 'return' | 'hem' | 'safety_fold';
/** Canonical persisted values are 'outside' | 'inside'; 'left' | 'right' are accepted only for legacy migration. */
export type PaintSide = 'outside' | 'inside' | 'left' | 'right';
export type CanonicalPaintSide = 'outside' | 'inside';

export type FlashingEndTreatmentType = 'square' | 'mitre_left_45' | 'mitre_right_45' | 'stop_end' | 'kick_out';

export interface FlashingEndTreatment {
  type: FlashingEndTreatmentType;
  angleDeg?: number;
  turnMm?: number;
  label?: string;
}

export interface SegmentTaper {
  startWidthMm: number;
  endWidthMm: number;
}

export interface FlashingSegment {
  id: string;
  lengthMm: number;
  /** Unified per-segment taper definition (start/end width mm); null or omitted when parallel. */
  taper?: SegmentTaper | null;
  /** @deprecated Legacy finish-end width; normalized to `taper` on load. */
  endLengthMm?: number;
  angleDeg: number; // interior bend angle after this segment (0 = straight continuation / crush fold)
  /** Signed turn direction for reconstructing the drawn outline; omitted on legacy profiles. */
  turnDirection?: -1 | 1;
  kind: FlashingSegmentKind;
  hemGapMm?: number;
  /** Guards measured site leg length against accidental edit/drift. */
  locked?: boolean;
}

export interface FlashingProfile {
  id: string;
  name: string;
  segments: FlashingSegment[];
  /** Exact drawn outline in millimetres relative to the first point (Y positive upward). */
  geometryPointsMm?: { x: number; y: number }[];
  /** Direction of the first drawn leg in degrees; fallback for legacy profiles without geometryPointsMm. */
  startHeadingDeg?: number;
  material?: string;
  materialKey?: string;
  thicknessMm?: number;
  insideRadiusMm?: number;
  kFactor?: number;
  colorName?: string;
  /** Single source of truth for finished/weathered face ('outside' | 'inside') */
  paintSide?: PaintSide;
  /** Optional profile-level taper summary derived from segment tapers */
  taper?: {
    enabled: boolean;
    startBlankWidthMm?: number;
    endBlankWidthMm?: number;
  };
  notes?: string;
  tags?: string[];
  libraryScope?: 'company' | 'job';
  endTreatments?: {
    left?: FlashingEndTreatment;
    right?: FlashingEndTreatment;
  };
  isTemplate?: boolean;
  category?: string;
  developedLengthMm?: number;
  developedBlankWidthMm?: number;
  totalBendDeductionMm?: number;
  girthTier?: FlashingGirthTier;
  recommendedSlitWidthMm?: number;
  totalRunLm?: number;
  pieceLengthLm?: number;
  pieceCount?: number;
  status?: 'draft' | 'approved' | 'in_production';
  linkedProjectId?: string;
  linkedMarkupId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FlashingPin {
  id: string;
  projectId: string;
  planId?: string; // ArchitecturalPlan id
  profileId: string;
  profileName?: string;
  label: string;
  lengthLm: number;
  quantity: number;
  xPercent: number; // 0–100 position on plan
  yPercent: number;
  girthTier?: FlashingGirthTier;
  material?: string;
  colorName?: string;
  notes?: string;
  createdAt: string;
  createdBy: string;
}

export interface PlanMarkupAnnotation {
  id: string;
  planId: string;
  projectId: string;
  type: 'dimension' | 'arrow' | 'text' | 'cloud' | 'freehand' | 'pin';
  payload: Record<string, unknown>;
  calibratedLengthMm?: number;
  calibratedAreaM2?: number;
  pitchDegrees?: number;
  linkedFlashingPinId?: string;
  category?: string;
  isLocked?: boolean;
  createdAt: string;
  createdBy: string;
}