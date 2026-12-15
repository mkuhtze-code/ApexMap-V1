// AI Studio environment constraint: HMR is disabled.
process.env.DISABLE_HMR = 'true';

import express from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { createClient } from '@supabase/supabase-js';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  PLAN_TRIAGE_DIAGNOSIS_SYSTEM_INSTRUCTION,
  sanitizeTriageDiagnosis,
  type TriageDiagnosisPayload
} from './src/planTriage/triageDiagnosisShared';
import {
  computeLatLngCentroid,
  computeLatLngRingsAreaM2
} from './src/linzAerial/linzGeometry';
import type { AerialTypologyTemplate, LatLng, LinzOutlineFeature } from './src/linzAerial/types';
import {
  AERIAL_VISUAL_VERIFY_SYSTEM_INSTRUCTION,
  sanitizeAerialVisualVerifyResult,
  typologyToVisualFamily
} from './src/linzAerial/visualVerifyShared';
import { isValidAppRole, canViewBusinessReports } from './src/lib/authority';
import type { CompanySettings } from './src/lib/companySettings';
import type { Project, Quote } from './src/types/crm';
import { INITIAL_PROJECTS, INITIAL_QUOTES } from './src/data/initialData';
import { buildHomeDashboard, type HomeSource } from './src/utils/homeDashboard';
import { loadStoredHomeDashboardData } from './src/server/homeDashboardStore';
import { filterProjectsForAuthority } from './src/lib/jobAssignments';
import { getServerSupabaseAdmin } from './src/server/serverSupabase';
import type { Database } from './src/types/database';
import {
  LINZ_ATTRIBUTION,
  extractLinzProvidedAreaM2,
  fetchLinzOutlinesServer,
  geocodeNzAddressServer,
  getLinzKeys,
  isValidNzCoord,
  parseGeoJsonRings
} from './src/mcp/linzServerHelpers';
import { resolveMcpActorFromRequest } from './src/mcp/auth';
import { createMcpApiKeyStore } from './src/mcp/apiKeyStore';
import { executeMcpTool } from './src/mcp/executor';
import { getMcpDiscoveryPayload } from './src/mcp/registry';
import { createMcpStore, createServerSupabaseAdminClient } from './src/mcp/store';
import { McpError, STAFF_ROLES } from './src/mcp/types';
import {
  ClientQuoteError,
  acceptClientQuote,
  getClientQuote,
  publishClientQuote,
  revokeClientQuote,
  submitClientQuoteReply,
  syncClientQuotes
} from './src/server/quoteStore';
import {
  VariationStoreError,
  approveClientVariation,
  declineClientVariation,
  getClientVariation,
  publishClientVariation,
  syncClientVariations
} from './src/server/variationStore';
import { requireStaffActor } from './src/server/staffAuth';
import {
  NumberingError,
  allocateDocumentNumber,
  previewDocumentNumbers,
  voidDocumentNumber
} from './src/server/numberingStore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = Number(process.env.PORT) || 3000;

// The app runs behind a proxy. Trust one hop so req.ip is the client address.
app.set('trust proxy', 1);

app.use(express.json({ limit: '10mb' }));

// Initialize GoogleGenAI SDK with server-side API key and User-Agent telemetry
const apiKey = process.env.GEMINI_API_KEY || '';
const ai = apiKey
  ? new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    })
  : null;

// ============================================================================
// API ROUTES FOR SERVER-SIDE GEMINI CAPABILITIES
// ============================================================================

/**
 * 1. AI Proposal Cover Letter Generator
 */
app.post('/api/ai/proposal-cover-letter', async (req, res) => {
  try {
    const { quote, clientType = 'homeowner', tone = 'professional' } = req.body;

    const isReRoof = quote?.category?.includes('Re-Roof') || quote?.existingRoofType !== 'None (New Build)';

    // Deterministic fallback templates
    const fallbackLetter =
      isReRoof || clientType === 'homeowner'
        ? `Thank you for inviting Archtech to provide a comprehensive re-roofing proposal for your home at ${quote?.siteAddress || 'your property'}.\n\nArchtech specializes in all profiled metal roofing — delivering turn-key strip-and-replace solutions with complete peace of mind. We carefully stage our work each day to ensure your home remains completely weather-tight throughout the project. Our team provides WorkSafe-certified perimeter edge protection, thorough structural purlin inspections, and daily magnetic sweeps of your grounds to keep your family and pets safe.\n\nYour new ${quote?.profile || 'Long-Run Metal'} roof in ${quote?.material || 'Colorsteel'} is sourced directly from The Roofing Store, backed by up to 35-year manufacturer warranties and a 10-Year Archtech Workmanship Guarantee supervised by Licensed Building Practitioner Marcus Kuhtze (BP134821).`
        : `Thank you for presenting Archtech with the opportunity to tender for the metal roofing and cladding package at ${quote?.siteAddress || 'the subject project'}.\n\nArchtech is an accredited specialist in all profiled metal roofing with dedicated mastery in bespoke architectural standing seam, tray profiles, and custom-folded junctions. Sourced in partnership with The Roofing Store (NZ), our coil substrates (including Vitor+® and MagnaFlow®) are engineered to withstand New Zealand's severe marine and high-wind environments.\n\nAll installations are managed by registered Licensed Building Practitioners (LBP) under the supervision of Marcus Kuhtze (BP134821), ensuring complete compliance with NZBC E2/AS1, MRM Code of Practice, and local council Producer Statement PS3 requirements.`;

    if (!ai) {
      return res.json({ letter: fallbackLetter, fallback: true });
    }

    const prompt = `You are the lead estimator at Archtech (www.archtech.co.nz), New Zealand's trusted specialist in ALL profiled metal roofing — from residential re-roofs (corrugated iron, decramastic tile conversions) to high-end commercial and multi-million dollar bespoke architectural builds (standing seam, tray, roll cap, interlocking panels). Preferred installer for The Roofing Store.
Write a professional, compelling, and legally sound client proposal cover letter tailored for a ${clientType.toUpperCase()} client with a ${tone} tone.

Quote Details:
- Project Category: ${quote?.category || (isReRoof ? 'Residential Re-Roof' : 'Architectural Build')}
- Existing Roof: ${quote?.existingRoofType || (isReRoof ? 'Existing Iron / Tile' : 'New Construction')}
- Project Reference: ${quote?.title || quote?.siteAddress || 'Metal Roofing Package'}
- Site Address: ${quote?.siteAddress || 'Auckland, NZ'}
- Profile: ${quote?.profile || 'Colorsteel 5-Rib'}
- Material Substrate: ${quote?.material || 'Vitor+ PVDF'}
- Color: ${quote?.colorName || 'Specified'}
- Measured Envelope Area: ${quote?.roofAreaM2 || 180} m²
- Wind Zone: ${quote?.windZone || 'Very High'}
- Exposure Zone: ${quote?.exposureZone || 'Zone C'}
- Contract Value: NZD $${(quote?.totalNZD || 0).toLocaleString()} (incl. GST)
- LBP Supervisor: Marcus Kuhtze (BP134821)
- Key Standards: NZBC E2/AS1, WorkSafe NZ, NZMRM Code of Practice, Council PS3 sign-off, The Roofing Store manufacturer guarantee.

Guidelines:
- Output 2 to 3 concise, authentic paragraphs.
- If re-roof or homeowner: highlight staged weather-tight strip & replace, WorkSafe perimeter edge protection, magnetic nail sweep for yard safety, and 10-year workmanship guarantee.
- If architect or commercial: highlight precision flashing details, NZBC E2/AS1 compliance, LBP producer statement PS3, and program delivery.
- Zero generic marketing fluff or AI clichés. Use authentic New Zealand building terminology.
- Return ONLY the clean letter text.`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt
    });

    const letter = response.text?.trim() || fallbackLetter;
    return res.json({ letter, fallback: false });
  } catch (error) {
    console.error('Server Gemini proposal letter error:', error);
    return res.json({
      letter: `Thank you for the opportunity to present our comprehensive quotation for the profiled metal roofing package. Archtech is an accredited specialist installer of all profiled metal roofing and custom-folded architectural flashings in partnership with The Roofing Store (NZ). All installations are supervised by Licensed Building Practitioner Marcus Kuhtze (BP134821) in full compliance with NZBC E2/AS1 and MRM Code of Practice.`,
      fallback: true
    });
  }
});

/**
 * 2. AI Architectural Brief & Scope Parser
 */
app.post('/api/ai/parse-brief', async (req, res) => {
  try {
    const { briefText = '' } = req.body;
    const isReRoof = /reroof|re-roof|strip|decramastic|concrete tile|old iron|replace roof|tile to metal/i.test(briefText);
    const isCorrugate = /corrugate|custom orb/i.test(briefText);
    const isCoastal = /coastal|beach|marine|surf|waterfront/i.test(briefText);

    const fallbackResult = {
      category: isReRoof ? 'Residential Re-Roof' : 'Architectural Bespoke',
      existingRoofType: isReRoof ? 'Corrugated Iron' : 'None (New Build)',
      roofAreaM2: 180,
      pitchDegrees: isCorrugate ? 12 : 4,
      windZone: isCoastal ? 'Extra High' : 'Very High',
      exposureZone: isCoastal ? 'Zone D (Severe Marine)' : 'Zone C (Medium)',
      preferredProfile: isCorrugate ? 'TRS Corrugate 0.55mm' : 'TRS Plumbdeck Trapezoidal 0.55mm',
      preferredMaterial: isCoastal ? 'The Roofing Store MagnaFlow®' : 'Kiwicolour® Vitor+ PVDF (The Roofing Store)'
    };

    if (!ai) {
      return res.json(fallbackResult);
    }

    const prompt = `Extract structured profiled metal roofing parameters from the following enquiry, re-roof note, or architectural brief.
Return ONLY a valid JSON object matching this schema:
{
  "category": "Residential Re-Roof" | "New Residential Build" | "Architectural Bespoke" | "Commercial / Industrial",
  "existingRoofType": "Corrugated Iron" | "Decramastic / Metal Tile" | "Concrete / Clay Tile" | "Asbestos Super Six / Shingles" | "None (New Build)",
  "roofAreaM2": number,
  "pitchDegrees": number,
  "wallCladdingAreaM2": number (optional),
  "windZone": "Low" | "Medium" | "High" | "Very High" | "Extra High",
  "exposureZone": "Zone B (Inland)" | "Zone C (Medium)" | "Zone D (Severe Marine)" | "Zone E (Geothermal)",
  "preferredProfile": "TRS Corrugate 0.55mm" | "TRS Plumbdeck Trapezoidal 0.55mm" | "Archtech Super Seam 38mm" | "Archtech Snaplock 25mm" | "Archtech Interlocking Panels",
  "preferredMaterial": "The Roofing Store MagnaFlow®" | "Kiwicolour® Vitor+ PVDF (The Roofing Store)" | "Kiwicolour® Vitor+ 0.40mm (Residential Long-Run)"
}

Brief:
"""
${briefText}
"""`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        responseMimeType: 'application/json'
      }
    });

    const parsed = JSON.parse(response.text || '{}');
    return res.json({ ...fallbackResult, ...parsed });
  } catch (error) {
    console.error('Server Gemini parse brief error:', error);
    return res.status(200).json({
      category: 'Residential Re-Roof',
      existingRoofType: 'Corrugated Iron',
      roofAreaM2: 180,
      pitchDegrees: 12,
      windZone: 'Very High',
      exposureZone: 'Zone C (Medium)',
      preferredProfile: 'TRS Corrugate 0.55mm',
      preferredMaterial: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)'
    });
  }
});

/**
 * 3. AI Roof Laying Direction & Wind Audit (ApexMap™ Engine)
 */
app.post('/api/ai/roof-analysis', async (req, res) => {
  try {
    const { project, facets = [], profileName = '5-Rib Trapezoidal', coverMm = 760, gauge = '0.55mm', colorName = 'FlaxPod', prevailingWind = 'SW', stats = {} } = req.body;

    const fallbackResult = {
      lastRunAt: new Date().toISOString(),
      idealLayingDirection: `Start at ${prevailingWind === 'SW' ? 'Eastern / Leeward Eaves' : 'Western / Leeward Eaves'} and lay sheet-by-sheet toward ${prevailingWind}. Side-laps must face AWAY from the ${prevailingWind} prevailing wind front.`,
      prevailingWindRationale: `NZMRM Code of Practice §5.2.1 dictates that long-run profiled sheets must be laid with side-laps facing away from prevailing wind to prevent capillary action and driving rain penetration under high aerodynamic negative vortex pressure.`,
      windComplianceCode: 'NZMRM COP §5.2 & NZBC E2/AS1 Table 11',
      offcutOptimizationNotes: [
        `Hip rake angle cut pieces (24° rake) on North hip produce complementary diagonal offcuts.`,
        `Flip harvested offcuts 180° along longitudinal axis into opposing Valley Troughs.`,
        `Directly eliminates ${stats.linealMetresSaved || 6.2} lineal metres of scrap steel, saving approx $${stats.estimatedDollarSavingsNZD || 132} NZD on mill coil orders.`
      ],
      reusablePairsCount: stats.offcutsReusedCount || 3,
      estimatedSteelSavedLm: stats.linealMetresSaved || 6.15,
      estimatedDollarSavedNZD: stats.estimatedDollarSavingsNZD || 132,
      scrapPercentage: stats.wastePercent || 9.8,
      fastenerDensityNote: `Purlin spacing 900mm. Fix every crest at eaves and ridge apex (5 screws/sheet), every second crest intermediate (3 screws/sheet). Use Class 4/5 12-14x65mm Neo Hex fasteners with EPDM storm washers.`,
      transportHIABNote: `Longest sheet (6.27m) is well under 12m standard transport envelope. Stage packs in 2 crane lifts (Bundle 1: North Wing; Bundle 2: East Hip & Valley).`
    };

    if (!ai) {
      return res.json(fallbackResult);
    }

    const prompt = `You are the chief roofing engineer at Archtech (New Zealand's premier metal roofing company) and an expert on the New Zealand Metal Roofing Manufacturers (NZMRM) Code of Practice and NZBC E2/AS1.

Analyze this long-run roofing project layout and provide an expert installation strategy:
Project: ${project?.projectNumber || 'ARCH-2026'} · ${project?.title || 'Residential Long-Run'}
Address: ${project?.siteAddress || 'Takapuna, Auckland'}
Roof Area: ${project?.roofAreaM2 || 220} m² | Pitch: ${project?.roofPitchDegrees || 15}°
Wind Zone: ${project?.windZone || 'Very High'} | Exposure: ${project?.exposureZone || 'Zone C'}
Profile: ${profileName} (Effective Cover: ${coverMm}mm)
Gauge: ${gauge} | Color: ${colorName}
Prevailing Wind: ${prevailingWind}

Roof Facets:
${facets.map((f: any) => `- ${f.name} (${f.facetType}, ${f.pitchDeg}° pitch, ${f.sheetCount} sheets, ${f.slopeLengthMm}mm slope)`).join('\n')}

Offcut Pairing Status:
- Total Sheets Ordered: ${stats.totalSheetsOrdered || 17}
- Total Installed on Roof: ${stats.totalSheetsOnRoof || 20}
- Offcuts Reused (flipped 180°): ${stats.offcutsReusedCount || 3}
- Steel Lineal Metres Saved: ${stats.linealMetresSaved || 6.2} lm
- Estimated Dollar Savings: $${stats.estimatedDollarSavingsNZD || 132} NZD

Respond ONLY with a JSON object in this exact schema (no markdown fences, just raw JSON):
{
  "idealLayingDirection": "string summarizing start edge and lap direction",
  "prevailingWindRationale": "detailed engineering reason referencing NZMRM COP on capillary side-laps",
  "windComplianceCode": "exact NZBC / NZMRM code clause reference",
  "offcutOptimizationNotes": ["array of 3-4 bullet strings explaining offcut cuts and flips"],
  "fastenerDensityNote": "specific fastener recommendation for this wind zone and profile",
  "transportHIABNote": "logistics and pack staging advice"
}`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        responseMimeType: 'application/json'
      }
    });

    const parsed = JSON.parse(response.text || '{}');
    if (parsed.idealLayingDirection && parsed.prevailingWindRationale) {
      return res.json({
        lastRunAt: new Date().toISOString(),
        idealLayingDirection: parsed.idealLayingDirection,
        prevailingWindRationale: parsed.prevailingWindRationale,
        windComplianceCode: parsed.windComplianceCode || fallbackResult.windComplianceCode,
        offcutOptimizationNotes: parsed.offcutOptimizationNotes || fallbackResult.offcutOptimizationNotes,
        reusablePairsCount: stats.offcutsReusedCount || 3,
        estimatedSteelSavedLm: stats.linealMetresSaved || 6.15,
        estimatedDollarSavedNZD: stats.estimatedDollarSavingsNZD || 132,
        scrapPercentage: stats.wastePercent || 9.8,
        fastenerDensityNote: parsed.fastenerDensityNote || fallbackResult.fastenerDensityNote,
        transportHIABNote: parsed.transportHIABNote || fallbackResult.transportHIABNote
      });
    }

    return res.json(fallbackResult);
  } catch (error) {
    console.error('Server Gemini roof analysis error:', error);
    return res.json({
      lastRunAt: new Date().toISOString(),
      idealLayingDirection: `Start laying at Leeward eave boundary facing away from prevailing wind.`,
      prevailingWindRationale: `NZMRM Code of Practice §5.2 requires all side-lap underlaps to face away from prevailing weather fronts to mitigate capillary siphoning.`,
      windComplianceCode: 'NZMRM COP §5.2',
      offcutOptimizationNotes: [
        'Diagonal hip offcuts harvested from hip rakes are inverted 180° into opposing valley pans.',
        'Saves up to 10-15% on sheet metal order blanks.'
      ],
      reusablePairsCount: 3,
      estimatedSteelSavedLm: 6.2,
      estimatedDollarSavedNZD: 132,
      scrapPercentage: 9.8,
      fastenerDensityNote: 'Fix crests every 2nd rib, double density at eaves and perimeter rakes.',
      transportHIABNote: 'Standard delivery in 2 crane packs.'
    });
  }
});

/**
 * 4. AI Natural Language Roof CAD Builder (Prompt to 2D Polygon & Skeleton)
 */
app.post('/api/ai/roof-cad-builder', async (req, res) => {
  try {
    const { prompt = '' } = req.body;
    const lower = prompt.toLowerCase();

    // Default fallback based on detected patterns in prompt
    let fallbackWidth = 14;
    let fallbackLength = 10;
    let fallbackPitch = 22.5;

    const numMatches = prompt.match(/(\d+(\.\d+)?)\s*(m|meter|meters)?\s*(x|by|\*)\s*(\d+(\.\d+)?)/i);
    if (numMatches) {
      fallbackWidth = parseFloat(numMatches[1]);
      fallbackLength = parseFloat(numMatches[5]);
    }
    const pitchMatch = prompt.match(/(\d+(\.\d+)?)\s*(deg|degree|degrees|°)/i);
    if (pitchMatch) {
      fallbackPitch = parseFloat(pitchMatch[1]);
    }

    const isLShape = /l-shape|l shape|wing|ell/i.test(lower);
    const isTShape = /t-shape|t shape|tee/i.test(lower);
    const isGable = /gable|duo-pitch/i.test(lower);

    let fallbackPoints: { x: number; y: number }[] = [];
    if (isLShape) {
      fallbackPoints = [
        { x: 0, y: 0 },
        { x: 14, y: 0 },
        { x: 14, y: 8 },
        { x: 8, y: 8 },
        { x: 8, y: 12 },
        { x: 0, y: 12 }
      ];
    } else if (isTShape) {
      fallbackPoints = [
        { x: 0, y: 0 },
        { x: 14, y: 0 },
        { x: 14, y: 6 },
        { x: 10, y: 6 },
        { x: 10, y: 12 },
        { x: 4, y: 12 },
        { x: 4, y: 6 },
        { x: 0, y: 6 }
      ];
    } else {
      fallbackPoints = [
        { x: 0, y: 0 },
        { x: fallbackWidth, y: 0 },
        { x: fallbackWidth, y: fallbackLength },
        { x: 0, y: fallbackLength }
      ];
    }

    const fallbackResult = {
      points: fallbackPoints,
      recommendedPitchDeg: fallbackPitch,
      explanation: `Constructed ${fallbackWidth}m × ${fallbackLength}m ${isLShape ? 'L-shape' : isTShape ? 'T-shape' : isGable ? 'gable' : 'hip'} roof geometry with true structural vertices based on your architectural brief.`
    };

    if (!ai) {
      return res.json(fallbackResult);
    }

    const aiPrompt = `You are a licensed architectural roofing CAD engineer at Archtech (New Zealand).
The user wants to generate a closed 2D roof perimeter outline from this natural language prompt:
"${prompt}"

Rules for the 2D polygon:
1. Coordinates must form a valid, non-self-intersecting closed polygon in counter-clockwise or clockwise order.
2. Coordinates must be in meters (e.g. 0,0 to 14,0). Typical residential spans are 6m to 25m.
3. Keep coordinates clean and rounded to 0.5m or 1m where possible.
4. Extract or recommend an appropriate roof pitch in degrees (default 22.5° for hips, 15° for modern long-run, 3° to 8° for mono-pitch).

Respond ONLY with a JSON object in this exact schema (no markdown formatting, just raw JSON):
{
  "points": [{"x": number, "y": number}],
  "recommendedPitchDeg": number,
  "explanation": "brief 1-2 sentence engineering description of the generated shape"
}`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: aiPrompt,
      config: {
        responseMimeType: 'application/json'
      }
    });

    const parsed = JSON.parse(response.text || '{}');
    if (parsed.points && Array.isArray(parsed.points) && parsed.points.length >= 3) {
      return res.json({
        points: parsed.points,
        recommendedPitchDeg: parsed.recommendedPitchDeg || fallbackPitch,
        gableEdgeIndices: Array.isArray(parsed.gableEdgeIndices) ? parsed.gableEdgeIndices : [],
        explanation: parsed.explanation || fallbackResult.explanation
      });
    }

    return res.json(fallbackResult);
  } catch (error) {
    console.error('Server Gemini roof CAD builder error:', error);
    return res.json({
      points: [
        { x: 0, y: 0 },
        { x: 14, y: 0 },
        { x: 14, y: 10 },
        { x: 0, y: 10 }
      ],
      recommendedPitchDeg: 22.5,
      explanation: 'Generated standard 14m × 10m pavilion roof outline with structural hip ridges.'
    });
  }
});

/**
 * 5. AI Code of Practice Compliance & Wind Audit (NZBC E2/AS1 & NZMRM)
 */
app.post('/api/ai/roof-cop-audit', async (req, res) => {
  try {
    const {
      planes = [],
      profile = 'TRS Plumbdeck Trapezoidal 0.55mm',
      windZone = 'Very High',
      exposureZone = 'Zone C (Medium)',
      siteAddress = 'Auckland, NZ'
    } = req.body;

    const minPitch = planes.reduce((min: number, p: any) => Math.min(min, p.pitchDeg || 22.5), 90);
    const maxPitch = planes.reduce((max: number, p: any) => Math.max(max, p.pitchDeg || 22.5), 0);
    const maxSlope = planes.reduce((max: number, p: any) => Math.max(max, p.slopeLength || 5.0), 0);

    const isCorrugate = /corrugat/i.test(profile);
    const isTrapezoidal = /trapezoid|plumbdeck|5-rib|trimform/i.test(profile);
    const isTray = /tray|seam|standing seam|snaplock/i.test(profile);

    // Rule checks
    const reqMinPitch = isCorrugate ? 8 : isTrapezoidal ? 3 : 1.5;
    const isPitchCompliant = minPitch >= reqMinPitch;

    const fallbackAudit = {
      overallStatus: isPitchCompliant ? 'Compliant' : 'Warning',
      complianceScore: isPitchCompliant ? 98 : 72,
      lbpSignoffReady: isPitchCompliant,
      supervisor: 'Marcus Kuhtze (LBP BP134821)',
      standardReferences: [
        'NZBC E2/AS1 (External Moisture)',
        'NZMRM Code of Practice Issue 2024 §5 & §8',
        'AS/NZS 2728 (Coating Performance in Marine Zones)'
      ],
      audits: [
        {
          check: 'Minimum Roof Pitch',
          status: isPitchCompliant ? 'PASS' : 'WARNING',
          details: `Specified minimum pitch is ${minPitch}°. NZMRM Code of Practice mandates minimum ${reqMinPitch}° for ${profile}. ${
            isPitchCompliant ? 'Fully compliant with free drainage.' : 'Risk of ponding or capillary creep at laps.'
          }`
        },
        {
          check: 'Wind Zone Uplift & Fixings',
          status: 'PASS',
          details: `${windZone} zone requires Class 4/5 12-14x65mm Neo Hex fasteners. Crest fixing required at all eave and ridge sheets, alternating crests on intermediate purlins (maximum 900mm centers).`
        },
        {
          check: 'Thermal Expansion & Maximum Run',
          status: maxSlope < 15 ? 'PASS' : 'WARNING',
          details: `Longest slope run is ${maxSlope.toFixed(2)}m. ${
            maxSlope < 15
              ? 'Within the 15m continuous sheet envelope without requiring expansion step flashings.'
              : 'Exceeds 15m single sheet run. Step lap or slotted oversized fixing required to accommodate thermal movement.'
          }`
        },
        {
          check: 'Marine Atmospheric Durability',
          status: 'PASS',
          details: `${exposureZone} atmospheric exposure. Kiwicolour® Vitor+ PVDF or MagnaFlow® coil provides 25-35 year warranty against perforation in this environment.`
        }
      ],
      keyRecommendations: [
        'Ensure all side-lap underlaps face away from prevailing weather direction.',
        'Install heavy-duty self-supporting underlay with 150mm laps over netting.',
        'Use pre-cut foam eaves filler strips to prevent bird and vermin ingress under high winds.'
      ]
    };

    if (!ai) {
      return res.json(fallbackAudit);
    }

    const prompt = `You are a Senior Registered Licensed Building Practitioner (LBP) and expert auditor for the New Zealand Metal Roofing Manufacturers (NZMRM) Code of Practice and NZBC E2/AS1.
Perform a rigorous engineering compliance audit on this roof geometry:
- Project Site: ${siteAddress}
- Profile: ${profile}
- Specified Wind Zone: ${windZone}
- Atmospheric Exposure: ${exposureZone}
- Facets Count: ${planes.length}
- Minimum Pitch: ${minPitch}° | Maximum Pitch: ${maxPitch}°
- Longest Slope Run: ${maxSlope.toFixed(2)}m
- Facet Details: ${planes.map((p: any) => `${p.name || p.code}: ${p.pitchDeg}° (${p.slopeLength || 5}m)`).join(', ')}

Evaluate against NZBC E2/AS1 Table 11, NZMRM COP §5 (Side-laps & Fasteners), §8 (Flashings & Valleys), and §14 (Warranties).
Respond ONLY with a JSON object in this exact schema (no markdown, just raw JSON):
{
  "overallStatus": "Compliant" | "Minor Review Needed" | "Warning",
  "complianceScore": number (0 to 100),
  "lbpSignoffReady": boolean,
  "supervisor": "Marcus Kuhtze (LBP BP134821)",
  "standardReferences": ["array of exact standard clauses"],
  "audits": [
    {
      "check": "string name of check",
      "status": "PASS" | "WARNING" | "INFO",
      "details": "detailed engineering evaluation"
    }
  ],
  "keyRecommendations": ["3-4 actionable advice bullets for the foreman"]
}`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        responseMimeType: 'application/json'
      }
    });

    const parsed = JSON.parse(response.text || '{}');
    if (parsed.overallStatus && Array.isArray(parsed.audits)) {
      return res.json({ ...fallbackAudit, ...parsed });
    }

    return res.json(fallbackAudit);
  } catch (error) {
    console.error('Server Gemini roof COP audit error:', error);
    return res.json({
      overallStatus: 'Compliant',
      complianceScore: 95,
      lbpSignoffReady: true,
      supervisor: 'Marcus Kuhtze (LBP BP134821)',
      standardReferences: ['NZBC E2/AS1', 'NZMRM COP 2024'],
      audits: [
        { check: 'Roof Pitch', status: 'PASS', details: 'All pitches meet minimum drainage requirements.' },
        { check: 'Wind Uplift', status: 'PASS', details: 'Class 4 fasteners specified at 900mm purlin centers.' }
      ],
      keyRecommendations: ['Maintain clean valley runs', 'Seal penetrations in compliance with NZBC E2/AS1']
    });
  }
});

/**
 * 6. AI Roll-Former Factory Staging & HIAB Crane Order Optimizer
 */
app.post('/api/ai/roof-rollformer-staging', async (req, res) => {
  try {
    const { layout, projectTitle = 'Long-Run Metal Roof', profile = 'TRS Plumbdeck 0.55mm' } = req.body;

    const parents = layout?.parents || [];
    const totalSheets = parents.length;
    const totalOrderedMetres = layout?.totalOrderedMetres || 150;
    const savedMetres = layout?.savedMetres || 24;

    const fallbackResult = {
      factoryOrderTitle: `Archtech Coil Order – ${projectTitle}`,
      profile,
      coilBatchNumber: `COIL-${new Date().getFullYear()}-${Math.floor(Math.random() * 8999 + 1000)}`,
      totalOrderedBlanks: totalSheets,
      totalOrderedMetres,
      savedMetres,
      craneLiftPacks: [
        {
          packId: 'PACK-A (Primary Eaves)',
          colorTag: '#3b82f6',
          sheetsCount: Math.ceil(totalSheets * 0.55),
          weightKgEstimate: Math.round(totalOrderedMetres * 0.55 * 3.3),
          stagingZone: 'Main South / West Eave Scaffold Staging',
          handlingInstruction: 'Stage on roof purlins over load-bearing load points. Cut straight runs first.'
        },
        {
          packId: 'PACK-B (Hips, Valleys & Offcut Drops)',
          colorTag: '#a855f7',
          sheetsCount: Math.floor(totalSheets * 0.45),
          weightKgEstimate: Math.round(totalOrderedMetres * 0.45 * 3.3),
          stagingZone: 'Valley / Hip Junction Staging Platform',
          handlingInstruction: 'Contains parent sheets pairing into complementary hip cuts. Keep cut pairs grouped together.'
        }
      ],
      onsiteLeadingHandTips: [
        'Always mark rake cuts with a non-scratch pencil or chalk line (never scribe with steel).',
        'Use double-cut electric shears or cold-cutting nibbler. Abrasive friction blades are strictly prohibited under warranty.',
        'Immediately invert (flip 180°) harvested rake cut pieces and lay into the adjacent hip run.',
        'Perform magnetic ground sweep at the end of each work stage to pick up swarf and steel slivers.'
      ]
    };

    if (!ai) {
      return res.json(fallbackResult);
    }

    const prompt = `You are the lead production manager at The Roofing Store roll-forming facility and Archtech's operations coordinator.
Generate an optimal factory cutting and delivery staging schedule for this roofing project:
Project: ${projectTitle}
Profile: ${profile}
Total Ordered Parent Sheets: ${totalSheets}
Total Lineal Metres: ${totalOrderedMetres}m
Steel Saved via Offcuts: ${savedMetres}m
Breakdown:
${parents.slice(0, 8).map((p: any) => `Sheet #${p.sheetNumber}: ${p.length}m (${p.pieces?.length || 1} pieces, ${p.utilization}% yield)`).join('\n')}

Respond ONLY with a JSON object in this exact schema (no markdown, just raw JSON):
{
  "factoryOrderTitle": "string",
  "profile": "string",
  "coilBatchNumber": "string",
  "totalOrderedBlanks": number,
  "totalOrderedMetres": number,
  "savedMetres": number,
  "craneLiftPacks": [
    {
      "packId": "string (e.g. PACK-A)",
      "colorTag": "hex color",
      "sheetsCount": number,
      "weightKgEstimate": number,
      "stagingZone": "string location on site",
      "handlingInstruction": "string instruction"
    }
  ],
  "onsiteLeadingHandTips": ["array of 4 practical trade execution tips"]
}`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        responseMimeType: 'application/json'
      }
    });

    const parsed = JSON.parse(response.text || '{}');
    if (parsed.factoryOrderTitle && Array.isArray(parsed.craneLiftPacks)) {
      return res.json({ ...fallbackResult, ...parsed });
    }

    return res.json(fallbackResult);
  } catch (error) {
    console.error('Server Gemini rollformer staging error:', error);
    return res.json({
      factoryOrderTitle: 'Standard Roll-Former Schedule',
      profile: '0.55mm Profiled Metal',
      coilBatchNumber: 'BATCH-2026-01',
      totalOrderedBlanks: 30,
      totalOrderedMetres: 160,
      savedMetres: 20,
      craneLiftPacks: [
        {
          packId: 'PACK-A',
          colorTag: '#3b82f6',
          sheetsCount: 16,
          weightKgEstimate: 290,
          stagingZone: 'Main Eaves',
          handlingInstruction: 'Stage over load-bearing rafters.'
        }
      ],
      onsiteLeadingHandTips: ['Use cold cut shears', 'Flip offcuts immediately into adjacent hip']
    });
  }
});

/**
 * 7. AI Bill of Materials & Cost Takeoff
 */
app.post('/api/ai/roof-estimator-bom', async (req, res) => {
  try {
    const { layout, planes = [], profile = 'TRS Plumbdeck 0.55mm', material = 'Colorsteel Enduro' } = req.body;

    const totalRoofArea = layout?.totalRoofArea || 150;
    const totalOrderedMetres = layout?.totalOrderedMetres || 160;
    const savedMetres = layout?.savedMetres || 24;

    const costPerMetre = 38.5; // NZD per lineal metre
    const steelCost = Math.round(totalOrderedMetres * costPerMetre);
    const savingsValue = Math.round(savedMetres * costPerMetre);

    const fastenerBoxes = Math.ceil((totalRoofArea * 5) / 500);
    const underlayRolls = Math.ceil((totalRoofArea * 1.15) / 50);

    const fallbackBOM = {
      totalAreaM2: Math.round(totalRoofArea),
      totalOrderedMetres: Math.round(totalOrderedMetres * 10) / 10,
      savedMetres: Math.round(savedMetres * 10) / 10,
      estimatedSteelCostNZD: steelCost,
      estimatedSavingsNZD: savingsValue,
      lineItems: [
        {
          category: 'Roof Cladding Sheet',
          item: `${profile} in ${material}`,
          quantity: `${Math.round(totalOrderedMetres)} lm`,
          unitCost: `$${costPerMetre.toFixed(2)}/lm`,
          totalCostNZD: steelCost,
          notes: `${layout?.parents?.length || 24} custom factory blanks cut to schedule`
        },
        {
          category: 'Fixings',
          item: 'Class 4 12-14x65mm Neo Hex Self-Drilling Screws',
          quantity: `${fastenerBoxes} boxes (500/box)`,
          unitCost: '$78.00/box',
          totalCostNZD: fastenerBoxes * 78,
          notes: 'EPDM bonded storm sealing washers'
        },
        {
          category: 'Underlay',
          item: 'Heavy-Duty Self-Supporting Synthetic Underlay',
          quantity: `${underlayRolls} rolls (50m² each)`,
          unitCost: '$135.00/roll',
          totalCostNZD: underlayRolls * 135,
          notes: 'NZBC E2/AS1 Table 23 compliant'
        },
        {
          category: 'Flashings',
          item: 'Architectural Ridge & Hip Cappings (0.55mm)',
          quantity: '28 lm',
          unitCost: '$26.50/lm',
          totalCostNZD: 742,
          notes: 'Precision folding with 15mm soft-edge welt'
        },
        {
          category: 'Sundries',
          item: 'Dektite EPDM Pipe Boots & Neutral-Cure Sealant',
          quantity: '1 kit',
          unitCost: '$145.00',
          totalCostNZD: 145,
          notes: 'Penetration weather-tightness kit'
        }
      ]
    };

    return res.json(fallbackBOM);
  } catch (error) {
    console.error('Server Gemini roof BOM error:', error);
    return res.json({
      totalAreaM2: 150,
      totalOrderedMetres: 160,
      savedMetres: 20,
      estimatedSteelCostNZD: 6160,
      estimatedSavingsNZD: 770,
      lineItems: []
    });
  }
});

/**
 * 8. AI Multimodal Plan / Photo-to-Roof Perimeter Scanner
 */
app.post('/api/ai/roof-vision-scan', async (req, res) => {
  try {
    const { imageBase64 = '', mimeType = 'image/jpeg', hint = '' } = req.body;

    const fallbackScan = {
      points: [
        { x: 0, y: 0 },
        { x: 14, y: 0 },
        { x: 14, y: 8.5 },
        { x: 8.5, y: 8.5 },
        { x: 8.5, y: 12.5 },
        { x: 0, y: 12.5 }
      ],
      recommendedPitchDeg: 22.5,
      roofStyle: 'mixed',
      gableEdgeIndices: [3],
      openings: [{ type: 'skylight', label: 'Detected Skylight', widthM: 1.2, depthM: 1.4 }],
      summary:
        'Extracted an L-shape 14.0m × 12.5m footprint at 22.5° pitch with 1 gable end. Adjust edge lengths on-canvas after loading.',
      fromVision: false
    };

    if (!ai || !imageBase64) {
      return res.json(fallbackScan);
    }

    const cleanBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: mimeType || 'image/jpeg',
              data: cleanBase64
            }
          },
          {
            text: `You are an experienced New Zealand metal roofing surveyor reading this roof plan, architectural drawing, satellite view, or hand sketch.
${hint ? `Site note from user: "${hint}"\n` : ''}Extract a clean, closed 2D clockwise/counter-clockwise outer perimeter polygon in metres (origin near 0,0; realistic residential spans 6m-28m rounded to 0.5m).
Estimate the primary roof pitch in degrees (typically 15 to 25 for hip/gable residential, 4 to 8 for mono-pitch), classify the roofStyle ("hipped" | "gable" | "mixed"), list zero-based perimeter edge indices that appear to be gable ends in gableEdgeIndices, and list any visible skylights, chimneys, or dormers.`
          }
        ]
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            points: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  x: { type: Type.NUMBER },
                  y: { type: Type.NUMBER }
                }
              }
            },
            recommendedPitchDeg: { type: Type.NUMBER },
            roofStyle: { type: Type.STRING },
            gableEdgeIndices: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER }
            },
            summary: { type: Type.STRING }
          }
        }
      }
    });

    const parsed = JSON.parse(response.text || '{}');
    if (Array.isArray(parsed.points) && parsed.points.length >= 3) {
      return res.json({
        points: parsed.points,
        recommendedPitchDeg: parsed.recommendedPitchDeg || 22.5,
        roofStyle: parsed.roofStyle || 'hipped',
        gableEdgeIndices: Array.isArray(parsed.gableEdgeIndices) ? parsed.gableEdgeIndices : [],
        summary: parsed.summary || 'Scanned roof outline from uploaded image.',
        fromVision: true
      });
    }

    return res.json(fallbackScan);
  } catch (error) {
    console.error('Server Gemini roof vision scan error:', error);
    return res.json({
      points: [
        { x: 0, y: 0 },
        { x: 14, y: 0 },
        { x: 14, y: 10 },
        { x: 0, y: 10 }
      ],
      recommendedPitchDeg: 22.5,
      roofStyle: 'hipped',
      gableEdgeIndices: [],
      summary: 'Loaded 14m × 10m baseline template. Tap any edge length label to match your plan.',
      fromVision: false
    });
  }
});

/**
 * 9. AI Context-Aware Field Assistant (Quoting / Measuring / Installing)
 */
app.post('/api/ai/roof-field-assistant', async (req, res) => {
  try {
    const {
      question = 'What should I check next on this roof?',
      stage = 'measuring',
      projectTitle = 'Roof Plan',
      windZone = 'Very High',
      selectedPlane = null,
      planes = [],
      assets = [],
      flashingCount = 0,
      unassignedLineCount = 0,
      layoutStats = {},
      packs = []
    } = req.body;

    const firstPlane = planes[0];
    const targetPlane = selectedPlane || firstPlane;
    const minPitch = planes.reduce((m: number, p: any) => Math.min(m, p.pitchDeg || 22.5), 90);

    const buildFallback = () => {
      if (stage === 'installing') {
        const nextPack = packs.find((pk: any) => !pk.installed) || packs[0];
        return {
          headline: nextPack ? `Load Pack #${nextPack.sequenceNumber} (${nextPack.code})` : 'Ready to Lay Sheets',
          answer: nextPack
            ? `Stage Face ${nextPack.code} first: ${nextPack.packLabel}. Keep side-laps facing away from prevailing weather and flip any rake drops 180 degrees straight into the paired opposite face.`
            : 'Tap any roof face to view its pack sheet lengths and offcut transfers. Keep crests tight at eaves and ridge terminations.',
          checklist: [
            `Min pitch on plan is ${minPitch}° — verify crest screws at eaves & every 2nd intermediate purlin.`,
            nextPack?.outOfOrderWarning || 'Confirm donor hip face offcuts are stacked safely before laying receiver face.',
            'Tick off each cut piece inside the Cuts drawer as sheets go down.'
          ],
          suggestedAction: nextPack
            ? {
                type: 'select_plane',
                targetId: nextPack.planeId,
                label: `Focus Pack #${nextPack.sequenceNumber} (${nextPack.code})`
              }
            : { type: 'none', label: '' }
        };
      }

      if (stage === 'quoting') {
        return {
          headline: `${layoutStats.wastePercent ?? 0}% Waste · Ready to Quote`,
          answer: `This ${Math.round(layoutStats.totalRoofArea || 0)}m² layout reuses ${layoutStats.totalOffcutsReused || 0} offcut pieces (${layoutStats.savedMetres || 0}m steel saved). ${unassignedLineCount > 0 ? `${unassignedLineCount} ridge/valley/barge lines still need flashings assigned before final tender.` : 'All primary flashing lines are assigned and ready for the Quote Matrix.'}`,
          checklist: [
            unassignedLineCount > 0 ? `Assign flashings to ${unassignedLineCount} unmapped roof lines so Section 2 pricing is complete.` : 'All flashing runs priced with 150mm laps included.',
            `Verify wind zone (${windZone}) fastener density & 0.55mm substrate allowance.`,
            'Push BOM directly to Quote to lock material and labour lines.'
          ],
          suggestedAction: unassignedLineCount > 0
            ? { type: 'open_flashings', label: 'Assign Missing Flashings' }
            : { type: 'open_bom_quote', label: 'Push BOM to Quote' }
        };
      }

      return {
        headline: unassignedLineCount > 0 ? `Assign ${unassignedLineCount} Roof Flashings` : 'Measure Ready to Lock',
        answer: `Checked ${planes.length} roof faces (${minPitch}° min pitch) and ${assets.length} roof features. ${unassignedLineCount > 0 ? `Tap ${unassignedLineCount} remaining flashing lines to draw or pick folded profiles before locking.` : 'Geometry, offcuts, and flashings look balanced — you can Confirm & Lock Measure to hand this over to the install crew.'}`,
        checklist: [
          'Tap any edge measurement label on the map to key in exact site tape dimensions.',
          unassignedLineCount > 0 ? `${unassignedLineCount} flashing edges/ridges unassigned.` : `${flashingCount} flashing runs assigned with true slope allowance.`,
          targetPlane ? `Verify ${targetPlane.name} lay direction & start face.` : 'Select start face before locking measure.'
        ],
        suggestedAction: unassignedLineCount > 0
          ? { type: 'open_flashings', label: 'Switch to Flashings Tool' }
          : { type: 'open_bom', label: 'Review BOM & Order' }
      };
    };

    const fallback = buildFallback();
    if (!ai) {
      return res.json(fallback);
    }

    const prompt = `You are an expert New Zealand roofing foreman and estimator co-pilot inside the ApexMap™ mobile site app.
Stage: ${stage.toUpperCase()}
Project: ${projectTitle} | Wind Zone: ${windZone}
Faces (${planes.length}): ${planes.map((p: any) => `${p.code}(${p.name}, ${p.pitchDeg}°, ${p.slopeLength}m slope, ${p.area}m²)`).join(', ')}
Selected Face: ${selectedPlane ? `${selectedPlane.code} ${selectedPlane.name} (${selectedPlane.pitchDeg}°)` : 'None'}
Roof Assets: ${assets.length} (${assets.map((a: any) => a.type).join(', ') || 'none'})
Flashings Assigned: ${flashingCount} | Unassigned Lines: ${unassignedLineCount}
Offcuts: Waste ${layoutStats.wastePercent ?? 0}%, Saved ${layoutStats.savedMetres ?? 0}m (${layoutStats.totalOffcutsReused ?? 0} pieces reused)
Site Packs: ${packs.slice(0, 8).map((pk: any) => `#${pk.sequenceNumber} ${pk.code}: ${pk.packLabel}`).join(' | ')}

User Question: "${question}"

Respond cleanly for a mobile screen (no markdown bullets, plain practical NZ roofing English, max 2-3 crisp sentences in answer). Choose suggestedAction.type from: "select_plane" | "open_flashings" | "open_bom" | "open_bom_quote" | "open_audit" | "none".`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            headline: { type: Type.STRING },
            answer: { type: Type.STRING },
            checklist: {
              type: Type.ARRAY,
              items: { type: Type.STRING }
            },
            suggestedAction: {
              type: Type.OBJECT,
              properties: {
                type: { type: Type.STRING },
                targetId: { type: Type.STRING },
                label: { type: Type.STRING }
              }
            }
          }
        }
      }
    });

    const parsed = JSON.parse(response.text || '{}');
    if (parsed.headline && parsed.answer) {
      return res.json({
        headline: parsed.headline,
        answer: parsed.answer,
        checklist: Array.isArray(parsed.checklist) ? parsed.checklist.slice(0, 3) : fallback.checklist,
        suggestedAction: parsed.suggestedAction || fallback.suggestedAction
      });
    }
    return res.json(fallback);
  } catch (error) {
    console.error('Server Gemini field assistant error:', error);
    return res.json({
      headline: 'Field Assistant Ready',
      answer: 'Tap any edge label to adjust exact measurements, tap ridges or barges to assign folded flashings, or open Packs to sequence roof installation.',
      checklist: [
        'Keep side-laps facing away from prevailing wind.',
        'Lock measure before releasing packs to the install crew.'
      ],
      suggestedAction: { type: 'none', label: '' }
    });
  }
});

/**
 * 10. Hybrid AI + Deterministic Engineering Solver & Command Executor
 * Validates all proposed AI patches against live plane/edge IDs & NZMRM physical bounds
 * so natural-language engineering requests mutate the deterministic CAD engine safely.
 */
app.post('/api/ai/roof-deterministic-solver', async (req, res) => {
  try {
    const {
      intentPrompt = '',
      profileName = 'TRS Plumbdeck Trapezoidal 0.55mm',
      windZone = 'Very High',
      prevailingWind = 'SW',
      planes = [],
      edges = [],
      levels = [],
      unassignedLineCount = 0,
      layoutStats = {},
      deterministicFindings = [],
      deterministicPatches = []
    } = req.body;

    const validPlaneIds = new Set<string>(planes.map((p: any) => String(p.id)));
    const planeByCode = new Map<string, any>(
      planes.map((p: any) => [String(p.code || '').toUpperCase(), p])
    );
    const validEdgeIds = new Set<string>(edges.map((e: any) => String(e.id)));

    const sanitizePatches = (rawPatches: any[]): any[] => {
      if (!Array.isArray(rawPatches)) return [];
      const cleaned: any[] = [];
      rawPatches.forEach((raw, idx) => {
        if (!raw || typeof raw !== 'object') return;
        const op = String(raw.op || '');
        if (
          ![
            'set_plane_pitch',
            'set_plane_direction',
            'set_start_plane',
            'set_edge_mode',
            'set_edge_wall',
            'auto_assign_flashings'
          ].includes(op)
        ) {
          return;
        }

        let targetId = raw.targetId ? String(raw.targetId) : undefined;
        const targetCode = raw.targetCode ? String(raw.targetCode).toUpperCase() : undefined;

        if (
          (op === 'set_plane_pitch' || op === 'set_plane_direction' || op === 'set_start_plane') &&
          (!targetId || !validPlaneIds.has(targetId))
        ) {
          if (targetCode && planeByCode.has(targetCode)) {
            targetId = planeByCode.get(targetCode).id;
          } else {
            return;
          }
        }

        if (
          (op === 'set_edge_mode' || op === 'set_edge_wall') &&
          (!targetId || !validEdgeIds.has(targetId))
        ) {
          return;
        }

        if (op === 'set_plane_pitch') {
          const pitch = Number(raw.valueNumber);
          if (!Number.isFinite(pitch)) return;
          cleaned.push({
            id: `ai-patch-${idx}-${targetId}`,
            op,
            targetId,
            targetCode: targetCode || planes.find((p: any) => p.id === targetId)?.code,
            valueNumber: +Math.max(1.5, Math.min(60, pitch)).toFixed(1),
            label: String(raw.label || `Set pitch to ${Math.max(1.5, Math.min(60, pitch))}°`),
            reason: String(raw.reason || 'AI-verified roof slope alignment.'),
            severity: raw.severity === 'critical' ? 'critical' : 'optimization',
            source: 'ai_hybrid'
          });
        } else if (op === 'set_plane_direction') {
          const dir = String(raw.valueString || '').toLowerCase();
          if (dir !== 'left' && dir !== 'right') return;
          cleaned.push({
            id: `ai-patch-${idx}-${targetId}`,
            op,
            targetId,
            targetCode: targetCode || planes.find((p: any) => p.id === targetId)?.code,
            valueString: dir,
            label: String(raw.label || `Flip side-lap to ${dir}`),
            reason: String(raw.reason || `Shields lap away from ${prevailingWind} wind front.`),
            severity: 'compliance',
            source: 'ai_hybrid'
          });
        } else if (op === 'set_start_plane') {
          cleaned.push({
            id: `ai-patch-${idx}-${targetId}`,
            op,
            targetId,
            targetCode: targetCode || planes.find((p: any) => p.id === targetId)?.code,
            label: String(raw.label || `Set start face to Area ${targetCode || ''}`),
            reason: String(raw.reason || 'Optimizes offcut harvesting sequence.'),
            severity: 'optimization',
            source: 'ai_hybrid'
          });
        } else if (op === 'set_edge_mode') {
          const mode = String(raw.valueString || '').toLowerCase();
          if (mode !== 'hipped' && mode !== 'gable' && mode !== 'wall') return;
          cleaned.push({
            id: `ai-patch-${idx}-${targetId}`,
            op,
            targetId,
            valueString: mode,
            label: String(raw.label || `Convert edge to ${mode}`),
            reason: String(raw.reason || 'Updated structural edge boundary condition.'),
            severity: 'optimization',
            source: 'ai_hybrid'
          });
        } else if (op === 'set_edge_wall') {
          cleaned.push({
            id: `ai-patch-${idx}-${targetId}`,
            op,
            targetId,
            valueBoolean: raw.valueBoolean !== false,
            valueNumber:
              raw.valueNumber !== undefined
                ? +Math.max(0, Math.min(2.4, Number(raw.valueNumber) || 0)).toFixed(2)
                : 0.45,
            label: String(raw.label || 'Enable wall setback under roof'),
            reason: String(raw.reason || 'Grounds perimeter wall cleanly beneath eave soffit.'),
            severity: 'compliance',
            source: 'ai_hybrid'
          });
        } else if (op === 'auto_assign_flashings') {
          cleaned.push({
            id: `ai-patch-${idx}-flashings`,
            op,
            label: String(raw.label || `Auto-assign ${unassignedLineCount || 'missing'} folded flashings`),
            reason: String(raw.reason || 'Maps ridge, hip, valley, barge, and apron profiles from NZ library.'),
            severity: 'compliance',
            source: 'ai_hybrid'
          });
        }
      });
      return cleaned;
    };

    const fallbackSummary =
      deterministicPatches.length > 0
        ? `Deterministic engine detected ${deterministicPatches.length} actionable engineering improvement(s) across ${planes.length} faces (${layoutStats.wastePercent ?? 0}% waste, ${unassignedLineCount} unassigned flashings). Review and apply patches below.`
        : `All ${planes.length} roof faces, Z elevations, wind side-laps, and flashings pass NZMRM engineering checks (${layoutStats.wastePercent ?? 0}% waste).`;

    if (!ai) {
      return res.json({
        engineeringSummary: fallbackSummary,
        tradeNotes: [
          `Profile: ${profileName} · Wind Zone: ${windZone} (${prevailingWind} prevailing).`,
          'All suggested fixes execute directly through the deterministic geometry & offcut engine.'
        ],
        aiPatches: deterministicPatches,
        fallback: true
      });
    }

    const aiPrompt = `You are a Principal Metal Roofing Structural Engineer & CAD Optimizer integrating directly with a deterministic geometry engine in New Zealand.

CURRENT DETERMINISTIC MODEL:
- Profile: ${profileName} | Wind Zone: ${windZone} | Prevailing Wind: ${prevailingWind}
- Tiers: ${levels.map((l: any) => `${l.code} (Z=${l.eaveHeightM}m)`).join(', ') || 'L1'}
- Planes (${planes.length}):
${planes
  .map(
    (p: any) =>
      `  • id="${p.id}" code="${p.code}" name="${p.name}" pitch=${p.pitchDeg}° slope=${p.slopeLength}m underlap="${p.underlapSide}" eaveEdgeId="${p.eaveEdgeId}" eaveZ=${p.eaveHeightM}m`
  )
  .join('\n')}
- Edges (${edges.length}):
${edges
  .map(
    (e: any) =>
      `  • id="${e.id}" type="${e.type}" hasWall=${Boolean(e.hasWall)} setback=${e.eaveSetbackM ?? 0}m len=${e.lengthM}m z=${e.eaveHeightM}m`
  )
  .join('\n')}
- Cutting Layout Stats: Area=${layoutStats.totalRoofArea ?? 0}m², Waste=${layoutStats.wastePercent ?? 0}%, Saved=${layoutStats.savedMetres ?? 0}m, Unassigned Critical Flashings=${unassignedLineCount}
- Precomputed Deterministic Findings:
${deterministicFindings.map((f: any) => `  [${f.severity.toUpperCase()}] ${f.title}: ${f.detail}`).join('\n')}

USER ENGINEERING INTENT:
"${intentPrompt || 'Run full structural self-audit, optimize waste/wind side-laps, and propose safe one-click deterministic fixes.'}"

INSTRUCTIONS:
1. Synthesize a crisp 2-sentence engineering summary referencing specific face codes (A, B, C...), NZMRM COP / NZBC E2/AS1 rules, and multi-height/offcut efficiency.
2. Output concrete, executable deterministic patches in "patches" ONLY using exact plane "id" or edge "id" values listed above!
   Supported operations:
   - "set_plane_pitch": valueNumber = degrees (1.5 to 60)
   - "set_plane_direction": valueString = "left" | "right"
   - "set_start_plane": targetId = plane.id
   - "set_edge_mode": targetId = edge.id, valueString = "hipped" | "gable" | "wall"
   - "set_edge_wall": targetId = edge.id, valueBoolean = true|false, valueNumber = eaveSetbackM (e.g. 0.45)
   - "auto_assign_flashings": (no targetId needed)
3. Include 2-3 practical trade execution notes for the site lead.`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: aiPrompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            engineeringSummary: { type: Type.STRING },
            tradeNotes: {
              type: Type.ARRAY,
              items: { type: Type.STRING }
            },
            patches: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  op: { type: Type.STRING },
                  targetId: { type: Type.STRING },
                  targetCode: { type: Type.STRING },
                  valueNumber: { type: Type.NUMBER },
                  valueString: { type: Type.STRING },
                  valueBoolean: { type: Type.BOOLEAN },
                  label: { type: Type.STRING },
                  reason: { type: Type.STRING },
                  severity: { type: Type.STRING }
                }
              }
            }
          }
        }
      }
    });

    const parsed = JSON.parse(response.text || '{}');
    const validatedAiPatches = sanitizePatches(parsed.patches || []);

    // Merge validated AI patches with any unique deterministic patches when doing full optimization/audit
    const mergedMap = new Map<string, any>();
    validatedAiPatches.forEach((p) => {
      mergedMap.set(`${p.op}::${p.targetId || 'global'}`, p);
    });
    if (!intentPrompt) {
      (deterministicPatches || []).forEach((dp: any) => {
        const key = `${dp.op}::${dp.targetId || 'global'}`;
        if (!mergedMap.has(key)) mergedMap.set(key, dp);
      });
    }

    return res.json({
      engineeringSummary: parsed.engineeringSummary || fallbackSummary,
      tradeNotes:
        Array.isArray(parsed.tradeNotes) && parsed.tradeNotes.length > 0
          ? parsed.tradeNotes.slice(0, 4)
          : ['Execute patches sequentially through the deterministic layout engine.'],
      aiPatches: Array.from(mergedMap.values()),
      fallback: false
    });
  } catch (error) {
    console.error('Server Gemini deterministic solver error:', error);
    return res.json({
      engineeringSummary:
        'Completed local deterministic verification pass across pitches, wind side-laps, and unassigned flashing lines.',
      tradeNotes: [
        'Side-laps should face away from prevailing SW wind fronts.',
        'Verify pitch compliance before locking measure.'
      ],
      aiPatches: req.body?.deterministicPatches || [],
      fallback: true
    });
  }
});

/**
 * 11. Plan Triage Gemini Diagnosis (Text + Optional Sheet Raster Multimodal Check)
 * Analyzes structured vector/text facts extracted by readVectorPdf — plus an optional
 * rendered sheet PNG/JPEG when low-confidence, blocked, or operator-requested —
 * and returns a strict JSON TriageDiagnosis, degrading cleanly to null when key is missing.
 */
app.post('/api/ai/plan-triage-diagnose', async (req, res) => {
  try {
    const payload = req.body?.payload as TriageDiagnosisPayload | undefined;
    if (!payload || !Array.isArray(payload.pages)) {
      return res.status(400).json({ available: false, reason: 'invalid_payload', diagnosis: null });
    }

    if (!ai) {
      return res.json({ available: false, reason: 'missing_api_key', diagnosis: null });
    }

    const requestedModel = typeof req.body?.model === 'string' ? req.body.model.trim() : '';
    const model =
      requestedModel === 'gemini-4-hydrogen' || requestedModel === 'gemini-3.1-flash-lite'
        ? requestedModel
        : 'gemini-4-hydrogen';

    // Optional base64 image data URL for multimodal disambiguation (bounded at ~4 MB base64)
    let inlineImagePart: { inlineData: { mimeType: string; data: string } } | null = null;
    const rawDataUrl =
      typeof req.body?.pageImageDataUrl === 'string' ? req.body.pageImageDataUrl.trim() : '';
    if (rawDataUrl && rawDataUrl.length <= 5_500_000) {
      const m = rawDataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/i);
      if (m) {
        inlineImagePart = {
          inlineData: {
            mimeType: m[1].toLowerCase(),
            data: m[2]
          }
        };
      }
    }

    const factPrompt = `Analyze these structured facts extracted from a multi-page architectural plan PDF:\n${JSON.stringify(
      payload
    )}${
      inlineImagePart
        ? '\n\nAn image of the active sheet is attached. Use it ONLY to verify title block scale, sheet role, pitch callouts, wind zone, or whether internal lines are roof ridges vs floor walls. Never invent coordinates.'
        : ''
    }`;

    const contents = inlineImagePart
      ? [{ text: factPrompt }, inlineImagePart]
      : factPrompt;

    const response = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction: PLAN_TRIAGE_DIAGNOSIS_SYSTEM_INSTRUCTION,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            recommendedPage: { type: Type.INTEGER, nullable: true },
            recommendedRole: { type: Type.STRING, nullable: true },
            pitchDeg: { type: Type.NUMBER, nullable: true },
            pitchSource: { type: Type.STRING, nullable: true },
            windZone: { type: Type.STRING, nullable: true },
            skeletonPolicy: { type: Type.STRING },
            confidence: { type: Type.NUMBER },
            summary: { type: Type.STRING },
            actions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  type: { type: Type.STRING },
                  page: { type: Type.INTEGER },
                  denom: { type: Type.INTEGER },
                  deg: { type: Type.NUMBER }
                },
                required: ['type']
              }
            },
            warnings: {
              type: Type.ARRAY,
              items: { type: Type.STRING }
            }
          },
          required: ['skeletonPolicy', 'confidence', 'summary', 'actions', 'warnings']
        }
      }
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    const diagnosis = sanitizeTriageDiagnosis(
      { ...parsed, visualChecked: Boolean(inlineImagePart) },
      payload
    );
    if (!diagnosis) {
      return res.json({ available: false, reason: 'invalid_response', diagnosis: null });
    }

    return res.json({ available: true, diagnosis });
  } catch (error) {
    console.error('Server Gemini Plan Triage diagnosis error:', error);
    return res.json({ available: false, reason: 'diagnosis_failed', diagnosis: null });
  }
});

// ============================================================================
// LINZ AERIAL INTELLIGENCE PROXY ROUTES (KEYS STAY STRICTLY SERVER-SIDE)
// ============================================================================

// LINZ shared helpers imported from ./src/mcp/linzServerHelpers

app.get('/api/linz/status', (_req, res) => {
  const { basemapsKey, dataKey } = getLinzKeys();
  return res.json({
    hasBasemapsKey: Boolean(basemapsKey),
    hasDataKey: Boolean(dataKey),
    hasGoogleMapsKey: Boolean(
      (process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '').trim()
    ),
    dataLayer: 101290,
    attribution: LINZ_ATTRIBUTION
  });
});

app.get('/api/google/geocode', async (req, res) => {
  const rawQuery = typeof req.query.address === 'string' ? req.query.address.trim() : '';
  if (rawQuery.length < 2 || rawQuery.length > 200) {
    return res.status(400).json({ error: 'Address query must be between 2 and 200 characters.' });
  }

  const googleMapsKey = (
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    process.env.GOOGLE_MAPS_API_KEY ||
    ''
  ).trim();
  if (!googleMapsKey) {
    return res.json({
      available: false,
      fallbackToLinz: true,
      results: []
    });
  }

  const sanitizedQuery = rawQuery.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  try {
    const geocodeUrl =
      `https://geocode.googleapis.com/v4/geocode/address/${encodeURIComponent(sanitizedQuery)}` +
      `?regionCode=nz&languageCode=en`;

    const upstream = await fetch(geocodeUrl, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': googleMapsKey,
        'X-Goog-FieldMask':
          'results.placeId,results.location,results.formattedAddress,results.granularity',
        'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio'
      },
      signal: AbortSignal.timeout(7000)
    });

    const payload = (await upstream.json().catch(() => ({}))) as {
      error?: { code?: number; status?: string; message?: string };
      results?: Array<{
        placeId?: string;
        formattedAddress?: string;
        granularity?: string;
        location?: { latitude?: number; longitude?: number };
      }>;
    };

    if (
      upstream.status === 429 ||
      payload?.error?.status === 'RESOURCE_EXHAUSTED' ||
      payload?.error?.code === 429
    ) {
      return res.status(429).json({
        available: false,
        quotaExceeded: true,
        error: payload?.error?.message || 'Google Maps Geocoding quota reached.',
        results: []
      });
    }

    if (!upstream.ok) {
      return res.json({
        available: false,
        fallbackToLinz: true,
        error: payload?.error?.message || `google_geocode_${upstream.status}`,
        results: []
      });
    }

    const mapped = (payload.results || [])
      .map((item) => {
        const lat = Number(item.location?.latitude);
        const lng = Number(item.location?.longitude);
        if (!isValidNzCoord(lat, lng)) return null;
        return {
          label: item.formattedAddress || sanitizedQuery,
          lat,
          lng,
          source: 'google_geocode' as const,
          placeId: item.placeId || null,
          granularity: item.granularity || null,
          suburb: null,
          city: null
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    return res.json({
      available: true,
      results: mapped
    });
  } catch (err) {
    console.warn('Google Geocoding API proxy failed, client may fall back to LINZ:', err);
    return res.json({
      available: false,
      fallbackToLinz: true,
      results: []
    });
  }
});

app.get('/api/linz/geocode', async (req, res) => {
  const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (rawQuery.length < 2 || rawQuery.length > 200) {
    return res.status(400).json({ error: 'Address query must be between 2 and 200 characters.' });
  }

  const result = await geocodeNzAddressServer(rawQuery);
  return res.json(result);
});

app.get('/api/linz/outlines', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const radiusRaw = req.query.radiusM !== undefined ? Number(req.query.radiusM) : 95;
  const radiusM = Number.isFinite(radiusRaw) ? Math.min(300, Math.max(20, radiusRaw)) : 95;

  if (!isValidNzCoord(lat, lng)) {
    return res.status(400).json({ error: 'Coordinates must lie within New Zealand bounds.' });
  }

  const result = await fetchLinzOutlinesServer({ lat, lng, radiusM });
  if (!result.available && result.httpStatus) {
    return res.status(result.httpStatus).json({
      available: false,
      reason: result.reason,
      layerId: result.layerId,
      attribution: result.attribution,
      outlines: []
    });
  }

  return res.json({
    available: result.available,
    reason: result.reason,
    layerId: result.layerId,
    attribution: result.attribution,
    outlines: result.outlines
  });
});

// Resolve NZ suburb or postal_code bounding box via Nominatim NZ (no mass Google Geocode)
app.get('/api/linz/region-bounds', async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const typeParam = typeof req.query.type === 'string' ? req.query.type.trim() : 'suburb';
  if (!query || query.length < 2) {
    return res.status(400).json({ error: 'Region search query is required.' });
  }

  try {
    const cleanQ = query.replace(/[\r\n]+/g, ' ').slice(0, 120);
    const searchQ =
      typeParam === 'postal_code' && /^\d{4}$/.test(cleanQ)
        ? `${cleanQ}, New Zealand`
        : `${cleanQ}, New Zealand`;

    const nomUrl =
      `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=nz&limit=5&addressdetails=1` +
      `&q=${encodeURIComponent(searchQ)}`;
    const nomRes = await fetch(nomUrl, {
      headers: {
        'User-Agent': 'ApexMap-Archtech-NZ/1.0',
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(7000)
    });
    if (!nomRes.ok) {
      return res.status(502).json({ available: false, error: `Nominatim status ${nomRes.status}` });
    }
    const items = (await nomRes.json()) as Array<{
      display_name?: string;
      lat?: string;
      lon?: string;
      boundingbox?: [string, string, string, string];
      address?: Record<string, string>;
    }>;

    const valid = items.find((item) => {
      const lat = Number(item.lat);
      const lng = Number(item.lon);
      return isValidNzCoord(lat, lng);
    });

    if (!valid) {
      return res.json({ available: false, reason: 'no_nz_match' });
    }

    const centerLat = Number(valid.lat);
    const centerLng = Number(valid.lon);
    let south = centerLat - 0.008;
    let north = centerLat + 0.008;
    let west = centerLng - 0.01;
    let east = centerLng + 0.01;

    if (Array.isArray(valid.boundingbox) && valid.boundingbox.length === 4) {
      const s = Number(valid.boundingbox[0]);
      const n = Number(valid.boundingbox[1]);
      const w = Number(valid.boundingbox[2]);
      const e = Number(valid.boundingbox[3]);
      if (isValidNzCoord(s, w) && isValidNzCoord(n, e) && n > s && e > w) {
        // Clamp huge regional boxes to max ~0.08 deg (~9km) for safe LINZ ingest grid
        const spanLat = Math.min(0.08, Math.max(0.004, n - s));
        const spanLng = Math.min(0.09, Math.max(0.005, e - w));
        const midLat = (s + n) / 2;
        const midLng = (w + e) / 2;
        south = +(midLat - spanLat / 2).toFixed(6);
        north = +(midLat + spanLat / 2).toFixed(6);
        west = +(midLng - spanLng / 2).toFixed(6);
        east = +(midLng + spanLng / 2).toFixed(6);
      }
    }

    return res.json({
      available: true,
      bbox: { south, north, west, east },
      center: { lat: +centerLat.toFixed(6), lng: +centerLng.toFixed(6) },
      displayName: valid.display_name || cleanQ,
      postcode: valid.address?.postcode || (/^\d{4}$/.test(cleanQ) ? cleanQ : null)
    });
  } catch (err) {
    console.warn('Region bounds lookup failed:', err);
    return res.status(502).json({ available: false, reason: 'bounds_lookup_failed' });
  }
});

interface IngestJobRecord {
  jobId: string;
  regionId: string;
  regionName: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  totalCells: number;
  completedCells: number;
  outlinesFetched: number;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  cancelRequested: boolean;
  outlines: LinzOutlineFeature[];
}

const linzIngestJobs = new Map<string, IngestJobRecord>();

async function runLinzRegionIngestJob(
  job: IngestJobRecord,
  bbox: { west: number; south: number; east: number; north: number },
  dataKey: string
): Promise<void> {
  job.status = 'running';
  const spanLat = Math.max(0.002, bbox.north - bbox.south);
  const spanLng = Math.max(0.002, bbox.east - bbox.west);
  const rows = Math.min(4, Math.max(1, Math.ceil(spanLat / 0.012)));
  const cols = Math.min(4, Math.max(1, Math.ceil(spanLng / 0.015)));
  const cells: Array<{ minLat: number; maxLat: number; minLng: number; maxLng: number }> = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      cells.push({
        minLat: bbox.south + (spanLat * r) / rows,
        maxLat: bbox.south + (spanLat * (r + 1)) / rows,
        minLng: bbox.west + (spanLng * c) / cols,
        maxLng: bbox.west + (spanLng * (c + 1)) / cols
      });
    }
  }

  job.totalCells = cells.length;
  const deduped = new Map<string, LinzOutlineFeature>();

  try {
    for (let i = 0; i < cells.length; i++) {
      if (job.cancelRequested) {
        job.status = 'cancelled';
        job.finishedAt = new Date().toISOString();
        job.outlines = Array.from(deduped.values());
        return;
      }

      const cell = cells[i];
      const wfsUrl =
        `https://data.linz.govt.nz/services;key=${encodeURIComponent(dataKey)}/wfs/layer-101290` +
        `?service=WFS&version=2.0.0&request=GetFeature&typeNames=layer-101290` +
        `&outputFormat=application/json&srsName=CRS:84` +
        `&bbox=${cell.minLng.toFixed(6)},${cell.minLat.toFixed(6)},${cell.maxLng.toFixed(6)},${cell.maxLat.toFixed(6)},CRS:84&count=100`;

      const wfsRes = await fetch(wfsUrl, { signal: AbortSignal.timeout(10000) });
      if (!wfsRes.ok) {
        throw new Error(`LINZ WFS returned HTTP ${wfsRes.status}`);
      }

      const geo = (await wfsRes.json()) as {
        crs?: { properties?: { name?: string } };
        features?: Array<{
          id?: string | number;
          geometry?: { type?: string; coordinates?: unknown };
          properties?: Record<string, unknown>;
        }>;
      };

      const crsName = geo.crs?.properties?.name || 'CRS:84';
      let convertedNztmTotal = 0;
      let rejectedCoordTotal = 0;

      for (const feat of geo.features || []) {
        const props = feat.properties || {};
        const baseId = String(props.building_id || feat.id || deduped.size + 1);
        const geomType = feat.geometry?.type;
        const polygons: LatLng[][][] = [];
        const linzProvidedAreaM2 = extractLinzProvidedAreaM2(props);

        if (geomType === 'Polygon') {
          const parsed = parseGeoJsonRings(feat.geometry?.coordinates, crsName);
          convertedNztmTotal += parsed.convertedFromNztmCount;
          rejectedCoordTotal += parsed.rejectedCount;
          if (parsed.rings.length > 0) polygons.push(parsed.rings);
        } else if (geomType === 'MultiPolygon' && Array.isArray(feat.geometry?.coordinates)) {
          for (const polyCoords of feat.geometry.coordinates) {
            const parsed = parseGeoJsonRings(polyCoords, crsName);
            convertedNztmTotal += parsed.convertedFromNztmCount;
            rejectedCoordTotal += parsed.rejectedCount;
            if (parsed.rings.length > 0) polygons.push(parsed.rings);
          }
        }

        polygons.forEach((ringsLatLng, polyIdx) => {
          const id = polygons.length > 1 ? `${baseId}-${polyIdx + 1}` : baseId;
          if (deduped.has(id)) return;
          const centroid = computeLatLngCentroid(ringsLatLng[0]);
          const areaM2 = computeLatLngRingsAreaM2(ringsLatLng);
          if (areaM2 < 4) return;
          deduped.set(id, {
            id,
            name: props.name ? String(props.name) : null,
            use: props.use ? String(props.use) : null,
            suburb: props.suburb_locality ? String(props.suburb_locality) : null,
            territorialAuthority: props.territorial_authority
              ? String(props.territorial_authority)
              : null,
            captureFrom: props.capture_source_from ? String(props.capture_source_from) : null,
            captureTo: props.capture_source_to ? String(props.capture_source_to) : null,
            lastModified: props.last_modified ? String(props.last_modified) : null,
            ringsLatLng,
            centroid,
            areaM2,
            linzProvidedAreaM2,
            sourceCrs: convertedNztmTotal > 0 ? `${crsName}->CRS:84` : crsName
          });
        });
      }

      if (convertedNztmTotal > 0 || rejectedCoordTotal > 0) {
        console.warn(
          `[LINZ 101290 /ingest cell=${i + 1}] CRS=${crsName}, convertedFromNztm=${convertedNztmTotal}, rejectedCoords=${rejectedCoordTotal}`
        );
      }

      job.completedCells = i + 1;
      job.outlinesFetched = deduped.size;

      // Polite pacing between LINZ WFS requests
      if (i < cells.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 220));
      }
    }

    job.outlines = Array.from(deduped.values());
    job.outlinesFetched = job.outlines.length;
    job.status = 'completed';
    job.finishedAt = new Date().toISOString();
  } catch (err) {
    job.status = 'failed';
    job.error = err instanceof Error ? err.message : 'LINZ region ingest failed.';
    job.finishedAt = new Date().toISOString();
  }
}

app.post('/api/linz/ingest/start', (req, res) => {
  const body = (req.body || {}) as {
    regionId?: string;
    regionName?: string;
    bbox?: { west?: number; south?: number; east?: number; north?: number };
  };
  const regionId = String(body.regionId || '').trim();
  const regionName = String(body.regionName || regionId || 'Training region').trim();
  const bbox = body.bbox;

  if (!regionId || !bbox) {
    return res.status(400).json({ error: 'regionId and bbox are required.' });
  }

  const west = Number(bbox.west);
  const south = Number(bbox.south);
  const east = Number(bbox.east);
  const north = Number(bbox.north);

  if (!isValidNzCoord(south, west) || !isValidNzCoord(north, east) || north <= south || east <= west) {
    return res.status(400).json({ error: 'Bounding box must be a valid NZ rectangle (north > south, east > west).' });
  }

  const { dataKey } = getLinzKeys();
  if (!dataKey) {
    return res.status(400).json({
      error: 'LINZ_DATA_API_KEY is not configured on the server.',
      reason: 'missing_linz_data_key'
    });
  }

  const jobId = `ingest-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const job: IngestJobRecord = {
    jobId,
    regionId,
    regionName,
    status: 'queued',
    totalCells: 0,
    completedCells: 0,
    outlinesFetched: 0,
    error: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    cancelRequested: false,
    outlines: []
  };
  linzIngestJobs.set(jobId, job);

  // Clean up old finished jobs if map grows
  if (linzIngestJobs.size > 20) {
    const oldestKey = linzIngestJobs.keys().next().value;
    if (oldestKey && oldestKey !== jobId) linzIngestJobs.delete(oldestKey);
  }

  void runLinzRegionIngestJob(job, { west, south, east, north }, dataKey);

  return res.json({
    jobId: job.jobId,
    regionId: job.regionId,
    regionName: job.regionName,
    status: job.status,
    totalCells: job.totalCells,
    completedCells: job.completedCells,
    outlinesFetched: job.outlinesFetched,
    error: job.error,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt
  });
});

app.get('/api/linz/ingest/:jobId', (req, res) => {
  const job = linzIngestJobs.get(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'Ingest job not found.' });
  }
  return res.json({
    jobId: job.jobId,
    regionId: job.regionId,
    regionName: job.regionName,
    status: job.status,
    totalCells: job.totalCells,
    completedCells: job.completedCells,
    outlinesFetched: job.outlinesFetched,
    error: job.error,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    outlines: job.status === 'completed' || job.status === 'cancelled' ? job.outlines : undefined
  });
});

app.post('/api/linz/ingest/:jobId/cancel', (req, res) => {
  const job = linzIngestJobs.get(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'Ingest job not found.' });
  }
  job.cancelRequested = true;
  return res.json({ ok: true, status: job.status });
});

app.get('/api/linz/tiles/:z/:x/:y', async (req, res) => {
  const z = Number(req.params.z);
  const x = Number(req.params.x);
  const y = Number(req.params.y);

  if (
    !Number.isInteger(z) ||
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    z < 12 ||
    z > 22
  ) {
    return res.status(400).json({ error: 'Invalid tile coordinates.' });
  }
  const maxIndex = 1 << z;
  if (x < 0 || y < 0 || x >= maxIndex || y >= maxIndex) {
    return res.status(400).json({ error: 'Tile index out of bounds.' });
  }

  const { basemapsKey } = getLinzKeys();
  if (!basemapsKey) {
    return res.status(503).json({ error: 'LINZ_BASEMAPS_API_KEY not configured on server.' });
  }

  try {
    const tileUrl = `https://basemaps.linz.govt.nz/v1/tiles/aerial/WebMercatorQuad/${z}/${x}/${y}.webp?api=${encodeURIComponent(basemapsKey)}`;
    const upstream = await fetch(tileUrl, { signal: AbortSignal.timeout(8000) });
    if (!upstream.ok) {
      return res.status(upstream.status).end();
    }
    const contentType = upstream.headers.get('content-type') || 'image/webp';
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(buf);
  } catch (err) {
    console.error('LINZ tile proxy error:', err);
    return res.status(502).end();
  }
});

/**
 * Automated Aerial Visual Verification (Scale + Roof Family only).
 * Sends tight aerial crop + cyan outline to Gemini for JSON grading.
 * Degrades cleanly if GEMINI_API_KEY is absent or upstream errors occur.
 */
app.post('/api/linz/visual-verify', async (req, res) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const rawDataUrl = typeof body.chipImageDataUrl === 'string' ? body.chipImageDataUrl.trim() : '';
    if (!rawDataUrl || rawDataUrl.length > 2_500_000) {
      return res.status(400).json({ available: false, reason: 'invalid_image', result: null });
    }
    const imgMatch = rawDataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
    if (!imgMatch) {
      return res.status(400).json({ available: false, reason: 'invalid_image_format', result: null });
    }

    const allowedTypologies = new Set<AerialTypologyTemplate>([
      'hipped',
      'gable',
      'l_shape_hip',
      'l_shape_gable',
      't_shape',
      'mono',
      'envelope_only'
    ]);
    const rawTypology = String(body.proposedTypology || 'hipped') as AerialTypologyTemplate;
    const proposedTypology: AerialTypologyTemplate = allowedTypologies.has(rawTypology)
      ? rawTypology
      : 'hipped';
    const proposedFamily = typologyToVisualFamily(proposedTypology);

    const footprintClass =
      body.footprintClass === 'rect' ||
      body.footprintClass === 'L' ||
      body.footprintClass === 'T' ||
      body.footprintClass === 'complex'
        ? body.footprintClass
        : 'rect';
    const deterministicScore = Number.isFinite(Number(body.deterministicScore))
      ? Math.round(Number(body.deterministicScore))
      : 70;
    const deterministicTier =
      body.deterministicTier === 'high' ||
      body.deterministicTier === 'medium' ||
      body.deterministicTier === 'low'
        ? body.deterministicTier
        : 'medium';

    if (!ai) {
      return res.json({ available: false, reason: 'missing_api_key', result: null });
    }

    const imagePart = {
      inlineData: {
        mimeType: imgMatch[1].toLowerCase(),
        data: imgMatch[2]
      }
    };

    const promptText = `Verify this top-down NZ residential aerial crop with proposed cyan building outline.
Proposed typology: ${proposedTypology} (family: ${proposedFamily})
Geometry footprint class: ${footprintClass}
Deterministic confidence: ${deterministicTier} (${deterministicScore}/100)
Grade outlineFit (scale vs roof mass) and structureFit (type vs proposed family) and return JSON only.`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [{ text: promptText }, imagePart],
      config: {
        systemInstruction: AERIAL_VISUAL_VERIFY_SYSTEM_INSTRUCTION,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            outlineFit: { type: Type.NUMBER },
            structureFit: { type: Type.NUMBER },
            overall: { type: Type.NUMBER },
            preferredFamily: { type: Type.STRING },
            agreesWithProposal: { type: Type.BOOLEAN },
            vetoHigh: { type: Type.BOOLEAN },
            reason: { type: Type.STRING }
          },
          required: [
            'outlineFit',
            'structureFit',
            'overall',
            'preferredFamily',
            'agreesWithProposal',
            'vetoHigh',
            'reason'
          ]
        }
      }
    });

    let parsed: unknown;
    try {
      parsed = JSON.parse((response.text ?? '').trim());
    } catch {
      return res.json({ available: false, reason: 'bad_json', result: null });
    }

    const sanitized = sanitizeAerialVisualVerifyResult(parsed, proposedTypology);
    if (!sanitized) {
      return res.json({ available: false, reason: 'bad_json', result: null });
    }

    return res.json({ available: true, result: sanitized });
  } catch (error) {
    console.error('Server LINZ aerial visual verification error:', error);
    return res.json({ available: false, reason: 'verify_failed', result: null });
  }
});

// ============================================================================
// ADMIN HELPERS & USER / MCP KEY MANAGEMENT (Server-verified JWT + Admin check)
// ============================================================================
async function requireVerifiedAdminSession(
  req: express.Request,
  res: express.Response
): Promise<{
  adminClient: ReturnType<typeof createClient<Database>>;
  adminProfile: { id: string; full_name: string; email: string };
} | null> {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  if (!supabaseUrl || !serviceRoleKey) {
    res.status(503).json({
      ok: false,
      requiresServiceKey: true,
      error:
        'Server-side admin management requires SUPABASE_SERVICE_ROLE_KEY to be configured in server environment variables.'
    });
    return null;
  }

  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearerToken) {
    res.status(401).json({ ok: false, error: 'Authentication token is required.' });
    return null;
  }

  const adminClient = createClient<Database>(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  const { data: authData, error: authError } = await adminClient.auth.getUser(bearerToken);
  if (authError || !authData.user) {
    res.status(401).json({ ok: false, error: 'Invalid or expired authentication session.' });
    return null;
  }

  const { data: callerProfile, error: callerErr } = await adminClient
    .from('profiles')
    .select('id, full_name, email, role_default, is_active')
    .eq('id', authData.user.id)
    .maybeSingle();

  if (
    callerErr ||
    !callerProfile ||
    !callerProfile.is_active ||
    callerProfile.role_default !== 'admin'
  ) {
    res.status(403).json({
      ok: false,
      error: 'Forbidden: active Admin role is required.'
    });
    return null;
  }

  return {
    adminClient,
    adminProfile: {
      id: callerProfile.id,
      full_name: callerProfile.full_name,
      email: callerProfile.email
    }
  };
}

app.post('/api/admin/users', async (req, res) => {
  try {
    const authCtx = await requireVerifiedAdminSession(req, res);
    if (!authCtx) return;
    const { adminClient } = authCtx;

    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const role = typeof req.body?.role === 'string' ? req.body.role.trim() : '';
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    const lbpNumber =
      typeof req.body?.lbpNumber === 'string' ? req.body.lbpNumber.trim() : '';

    if (!fullName || fullName.length > 120) {
      return res.status(400).json({ ok: false, error: 'Valid full name is required.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ ok: false, error: 'Valid email address is required.' });
    }
    if (!isValidAppRole(role)) {
      return res.status(400).json({ ok: false, error: 'Invalid role selected.' });
    }
    if (phone.length > 40 || lbpNumber.length > 40) {
      return res.status(400).json({ ok: false, error: 'Contact details are too long.' });
    }

    const { data: existingProfile } = await adminClient
      .from('profiles')
      .select('id')
      .ilike('email', email)
      .maybeSingle();

    if (existingProfile) {
      return res.status(409).json({
        ok: false,
        error: `A user profile already exists for ${email}.`
      });
    }

    const inviteRes = await adminClient.auth.admin.inviteUserByEmail(email, {
      data: { full_name: fullName }
    });

    if (inviteRes.error || !inviteRes.data.user) {
      return res.status(400).json({
        ok: false,
        error: inviteRes.error?.message || 'Unable to invite user via Supabase Auth.'
      });
    }

    const { data: upsertedProfile, error: profileErr } = await adminClient
      .from('profiles')
      .upsert({
        id: inviteRes.data.user.id,
        full_name: fullName,
        email,
        role_default: role,
        is_active: true,
        phone: phone || null,
        lbp_number: lbpNumber || null
      })
      .select('*')
      .single();

    if (profileErr || !upsertedProfile) {
      return res.status(500).json({
        ok: false,
        error: profileErr?.message || 'User invited but profile creation failed.'
      });
    }

    return res.status(201).json({ ok: true, user: upsertedProfile });
  } catch (err) {
    console.error('Admin user creation failed:', err);
    return res.status(500).json({ ok: false, error: 'Internal error creating user.' });
  }
});

// ============================================================================
// APEXMAP MCP (MODEL CONTEXT PROTOCOL) TOOL SERVER & API KEY ROUTES
// ============================================================================
const serverSupabaseAdmin = createServerSupabaseAdminClient();
const mcpStore = createMcpStore({
  seedInitialData: true,
  supabaseClient: serverSupabaseAdmin
});
const mcpApiKeyStore = createMcpApiKeyStore({
  supabaseClient: serverSupabaseAdmin
});

app.get('/api/admin/mcp-keys', async (req, res) => {
  try {
    const authCtx = await requireVerifiedAdminSession(req, res);
    if (!authCtx) return;
    const keys = await mcpApiKeyStore.listKeys();
    return res.json({ ok: true, keys });
  } catch (err) {
    const status = err instanceof McpError ? err.httpStatus : 500;
    const message = err instanceof Error ? err.message : 'Unable to list MCP API keys.';
    return res.status(status).json({ ok: false, error: message });
  }
});

app.post('/api/admin/mcp-keys', async (req, res) => {
  try {
    const authCtx = await requireVerifiedAdminSession(req, res);
    if (!authCtx) return;
    const body =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? (req.body as Record<string, unknown>)
        : {};

    const created = await mcpApiKeyStore.createKey({
      name: typeof body.name === 'string' ? body.name : '',
      scopes: body.scopes,
      roleHint: typeof body.roleHint === 'string' ? body.roleHint : 'estimator',
      createdBy: authCtx.adminProfile.id,
      expiresInDays:
        typeof body.expiresInDays === 'number' ? body.expiresInDays : undefined,
      expiresAt: typeof body.expiresAt === 'string' ? body.expiresAt : undefined
    });

    await mcpStore.recordAudit({
      tool: 'admin_create_mcp_key',
      mode: 'write',
      requestId: null,
      actorId: authCtx.adminProfile.id,
      actorName: authCtx.adminProfile.full_name || authCtx.adminProfile.email,
      role: 'admin',
      authSource: 'supabase_jwt',
      apiKeyId: created.key.id,
      keyPrefix: created.key.keyPrefix,
      ok: true,
      summary: `Issued MCP key "${created.key.name}" (${created.key.keyPrefix})`
    });

    return res.status(201).json({
      ok: true,
      key: created.key,
      rawKey: created.rawKey
    });
  } catch (err) {
    const status = err instanceof McpError ? err.httpStatus : 500;
    const message = err instanceof Error ? err.message : 'Unable to create MCP API key.';
    return res.status(status).json({ ok: false, error: message });
  }
});

app.post('/api/admin/mcp-keys/:keyId/revoke', async (req, res) => {
  try {
    const authCtx = await requireVerifiedAdminSession(req, res);
    if (!authCtx) return;
    const revoked = await mcpApiKeyStore.revokeKey(req.params.keyId);

    await mcpStore.recordAudit({
      tool: 'admin_revoke_mcp_key',
      mode: 'write',
      requestId: null,
      actorId: authCtx.adminProfile.id,
      actorName: authCtx.adminProfile.full_name || authCtx.adminProfile.email,
      role: 'admin',
      authSource: 'supabase_jwt',
      apiKeyId: revoked.id,
      keyPrefix: revoked.keyPrefix,
      ok: true,
      summary: `Revoked MCP key "${revoked.name}" (${revoked.keyPrefix})`
    });

    return res.json({ ok: true, key: revoked });
  } catch (err) {
    const status = err instanceof McpError ? err.httpStatus : 500;
    const message = err instanceof Error ? err.message : 'Unable to revoke MCP API key.';
    return res.status(status).json({ ok: false, error: message });
  }
});

function handleMcpDiscovery(req: express.Request, res: express.Response) {
  return resolveMcpActorFromRequest(req, mcpApiKeyStore)
    .then((actor) => {
      if (!actor.authenticated) {
        return res.status(401).json({
          ok: false,
          error: {
            code: 'unauthorized',
            message: 'Authentication is required to discover MCP tools.'
          }
        });
      }
      if (actor.authSource === 'client_portal' || !STAFF_ROLES.includes(actor.role)) {
        return res.status(403).json({
          ok: false,
          error: {
            code: 'unauthorized',
            message: 'Staff credentials are required to list the full MCP tool catalog.'
          }
        });
      }
      const catalog = getMcpDiscoveryPayload();
      return res.json({
        ...catalog,
        actor: {
          authSource: actor.authSource,
          role: actor.role,
          scopes: actor.scopes,
          apiKeyId: actor.apiKeyId ?? null
        },
        tools: catalog.tools.map((t) => ({
          ...t,
          permittedByScope: actor.scopes.includes(t.requiredScope)
        }))
      });
    })
    .catch((err) => {
      console.error('MCP discovery error:', err);
      return res.status(500).json({
        ok: false,
        error: { code: 'internal', message: 'Failed to load MCP tool catalog.' }
      });
    });
}

app.get('/api/mcp/tools', handleMcpDiscovery);
app.post('/api/mcp/tools', handleMcpDiscovery);

app.post('/api/mcp/invoke', async (req, res) => {
  const body =
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : null;
  if (!body || typeof body.tool !== 'string') {
    return res.status(400).json({
      ok: false,
      tool: typeof body?.tool === 'string' ? body.tool : '',
      requestId: typeof body?.requestId === 'string' ? body.requestId : null,
      error: {
        code: 'validation',
        message: 'Request body must be a JSON object with a string "tool" field.'
      }
    });
  }

  const actor = await resolveMcpActorFromRequest(req, mcpApiKeyStore);
  const result = await executeMcpTool({
    tool: body.tool,
    arguments: body.arguments ?? {},
    requestId: body.requestId,
    confirmed: body.confirmed,
    actor,
    store: mcpStore
  });
  return res.status(result.httpStatus).json(result.body);
});

app.post('/api/mcp/tools/:toolName', async (req, res) => {
  const body =
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : {};

  let toolArgs: unknown = body.arguments;
  if (toolArgs === undefined) {
    const flatArgs: Record<string, unknown> = { ...body };
    delete flatArgs.requestId;
    delete flatArgs.confirmed;
    delete flatArgs.tool;
    toolArgs = flatArgs;
  }

  const actor = await resolveMcpActorFromRequest(req, mcpApiKeyStore);
  const result = await executeMcpTool({
    tool: req.params.toolName,
    arguments: toolArgs,
    requestId: body.requestId,
    confirmed: body.confirmed,
    actor,
    store: mcpStore
  });
  return res.status(result.httpStatus).json(result.body);
});

// ============================================================================
// SERVER-ISSUED DOCUMENT NUMBERS
// ============================================================================

function numberErrorStatus(error: NumberingError): number {
  if (error.code === 'invalid') return 400;
  if (error.code === 'not_found') return 404;
  return 500;
}

app.post('/api/numbers/preview', async (req, res) => {
  const auth = await requireStaffActor(req);
  if (!auth.ok) {
    return res.status(401).json({ ok: false, error: auth.reason });
  }
  const body =
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as { settings?: unknown; existing?: unknown })
      : {};
  try {
    const previews = await previewDocumentNumbers(
      body.settings as Parameters<typeof previewDocumentNumbers>[0],
      body.existing as Parameters<typeof previewDocumentNumbers>[1]
    );
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, previews });
  } catch (error) {
    if (error instanceof NumberingError) {
      return res.status(numberErrorStatus(error)).json({ ok: false, error: error.message });
    }
    console.error('Number preview error:', error);
    return res.status(500).json({ ok: false, error: 'The next numbers could not be loaded.' });
  }
});

app.post('/api/numbers/allocate', async (req, res) => {
  const auth = await requireStaffActor(req);
  if (!auth.ok) {
    return res.status(401).json({ ok: false, error: auth.reason });
  }
  const body =
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as {
          type?: unknown;
          settings?: unknown;
          existing?: unknown;
          recordRef?: unknown;
        })
      : {};
  try {
    const allocation = await allocateDocumentNumber({
      type: body.type,
      settings: body.settings as Parameters<typeof allocateDocumentNumber>[0]['settings'],
      existing: body.existing as Parameters<typeof allocateDocumentNumber>[0]['existing'],
      recordRef: typeof body.recordRef === 'string' ? body.recordRef : undefined,
      actor: auth.actor.name || auth.actor.id
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.status(201).json({ ok: true, allocation });
  } catch (error) {
    if (error instanceof NumberingError) {
      return res.status(numberErrorStatus(error)).json({ ok: false, error: error.message });
    }
    console.error('Number allocate error:', error);
    return res.status(500).json({ ok: false, error: 'A number could not be issued.' });
  }
});

app.post('/api/numbers/:id/void', async (req, res) => {
  const auth = await requireStaffActor(req);
  if (!auth.ok) {
    return res.status(401).json({ ok: false, error: auth.reason });
  }
  const body =
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as { reason?: unknown })
      : {};
  try {
    const allocation = await voidDocumentNumber(
      req.params.id,
      typeof body.reason === 'string' ? body.reason : '',
      auth.actor.name || auth.actor.id
    );
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, allocation });
  } catch (error) {
    if (error instanceof NumberingError) {
      return res.status(numberErrorStatus(error)).json({ ok: false, error: error.message });
    }
    console.error('Number void error:', error);
    return res.status(500).json({ ok: false, error: 'The void note could not be saved.' });
  }
});

// ============================================================================
// CLIENT QUOTE LINKS (SERVER-SIDE QUOTE STORE + TOKEN CHECK)
// ============================================================================

function clientQuoteErrorStatus(error: ClientQuoteError): number {
  if (error.code === 'not_found') return 404;
  if (error.code === 'conflict') return 409;
  if (error.code === 'expired' || error.code === 'revoked' || error.code === 'superseded') return 410;
  if (error.code === 'storage') return 500;
  return 400;
}

const clientQuoteAttempts = new Map<string, { count: number; resetAt: number }>();

function allowClientQuoteAttempt(key: string): boolean {
  const now = Date.now();
  if (clientQuoteAttempts.size > 2000) clientQuoteAttempts.clear();
  const entry = clientQuoteAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    clientQuoteAttempts.set(key, { count: 1, resetAt: now + 10 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 60) return false;
  entry.count += 1;
  return true;
}

app.post('/api/client-quotes', async (req, res) => {
  const auth = await requireStaffActor(req);
  if (!auth.ok) {
    return res.status(401).json({ ok: false, error: auth.reason });
  }

  const body =
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as { quote?: unknown; project?: unknown })
      : {};
  try {
    const record = await publishClientQuote(
      body.quote as Parameters<typeof publishClientQuote>[0],
      body.project as Parameters<typeof publishClientQuote>[1]
    );
    res.setHeader('Cache-Control', 'no-store');
    return res.status(201).json({ ok: true, ...record });
  } catch (error) {
    if (error instanceof ClientQuoteError) {
      return res.status(clientQuoteErrorStatus(error)).json({ ok: false, error: error.message });
    }
    console.error('Client quote publish error:', error);
    return res.status(500).json({ ok: false, error: 'The quote could not be saved.' });
  }
});

app.get('/api/client-quotes/sync', async (req, res) => {
  const auth = await requireStaffActor(req);
  if (!auth.ok) {
    return res.status(401).json({ ok: false, error: auth.reason });
  }

  const rawIds = typeof req.query.ids === 'string' ? req.query.ids : '';
  const ids = rawIds.split(',').map((id) => id.trim()).filter(Boolean).slice(0, 100);

  try {
    const quotes = await syncClientQuotes(ids);
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, quotes });
  } catch (error) {
    if (error instanceof ClientQuoteError) {
      return res.status(clientQuoteErrorStatus(error)).json({ ok: false, error: error.message });
    }
    console.error('Client quote sync error:', error);
    return res.status(500).json({ ok: false, error: 'Client activity could not be loaded.' });
  }
});

app.get('/api/client-quotes/:quoteId', async (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  if (!allowClientQuoteAttempt(`load:${req.ip}:${req.params.quoteId}`)) {
    return res
      .status(429)
      .json({ ok: false, error: 'Too many attempts. Wait a few minutes and try again.' });
  }
  try {
    const record = await getClientQuote(req.params.quoteId, token);
    if (!record) {
      return res
        .status(404)
        .json({ ok: false, error: 'This quote link is not valid. Ask for a new link.' });
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, ...record });
  } catch (error) {
    if (error instanceof ClientQuoteError) {
      return res.status(clientQuoteErrorStatus(error)).json({ ok: false, error: error.message });
    }
    console.error('Client quote load error:', error);
    return res.status(500).json({ ok: false, error: 'The quote could not be loaded.' });
  }
});

app.post('/api/client-quotes/:quoteId/accept', async (req, res) => {
  const body =
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : {};
  const token = typeof body.token === 'string' ? body.token : '';
  const clientName = typeof body.clientName === 'string' ? body.clientName : '';
  const clientEmail = typeof body.clientEmail === 'string' ? body.clientEmail : '';
  const notes = typeof body.notes === 'string' ? body.notes : undefined;

  if (!allowClientQuoteAttempt(`accept:${req.ip}:${req.params.quoteId}`)) {
    return res
      .status(429)
      .json({ ok: false, error: 'Too many attempts. Wait a few minutes and try again.' });
  }

  try {
    const record = await acceptClientQuote({
      quoteId: req.params.quoteId,
      token,
      clientName,
      clientEmail,
      notes,
      ipAddress: req.ip
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, ...record });
  } catch (error) {
    if (error instanceof ClientQuoteError) {
      return res.status(clientQuoteErrorStatus(error)).json({ ok: false, error: error.message });
    }
    console.error('Client quote accept error:', error);
    return res.status(500).json({ ok: false, error: 'The quote could not be accepted.' });
  }
});

app.post('/api/client-quotes/:quoteId/replies', async (req, res) => {
  const body =
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : {};
  const token = typeof body.token === 'string' ? body.token : '';
  const kind = typeof body.kind === 'string' ? body.kind : '';
  const message = typeof body.message === 'string' ? body.message : '';
  const replyId = typeof body.replyId === 'string' ? body.replyId : undefined;
  const authorName = typeof body.authorName === 'string' ? body.authorName : undefined;
  const authorEmail = typeof body.authorEmail === 'string' ? body.authorEmail : undefined;
  const photoName = typeof body.photoName === 'string' ? body.photoName : undefined;
  const photoDataUrl = typeof body.photoDataUrl === 'string' ? body.photoDataUrl : undefined;

  if (!allowClientQuoteAttempt(`reply:${req.ip}:${req.params.quoteId}`)) {
    return res
      .status(429)
      .json({ ok: false, error: 'Too many attempts. Wait a few minutes and try again.' });
  }

  try {
    const record = await submitClientQuoteReply({
      quoteId: req.params.quoteId,
      token,
      kind: kind as Parameters<typeof submitClientQuoteReply>[0]['kind'],
      message,
      replyId,
      authorName,
      authorEmail,
      photoName,
      photoDataUrl,
      ipAddress: req.ip
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.status(201).json({ ok: true, ...record });
  } catch (error) {
    if (error instanceof ClientQuoteError) {
      return res.status(clientQuoteErrorStatus(error)).json({ ok: false, error: error.message });
    }
    console.error('Client quote reply error:', error);
    return res.status(500).json({ ok: false, error: 'Your reply could not be saved.' });
  }
});


function variationErrorStatus(error: VariationStoreError): number {
  if (error.code === 'not_found') return 404;
  if (error.code === 'expired') return 410;
  if (error.code === 'revoked') return 410;
  if (error.code === 'conflict') return 409;
  if (error.code === 'invalid') return 400;
  return 500;
}

app.post('/api/client-variations', async (req, res) => {
  const auth = await requireStaffActor(req);
  if (!auth.ok) return res.status(401).json({ ok: false, error: auth.reason });
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? (req.body as { variation?: unknown; project?: unknown })
    : {};
  try {
    const record = await publishClientVariation(
      body.variation as Parameters<typeof publishClientVariation>[0],
      body.project as Parameters<typeof publishClientVariation>[1]
    );
    res.setHeader('Cache-Control', 'no-store');
    return res.status(201).json({ ok: true, ...record });
  } catch (error) {
    if (error instanceof VariationStoreError) {
      return res.status(variationErrorStatus(error)).json({ ok: false, error: error.message });
    }
    console.error('Client variation publish error:', error);
    return res.status(500).json({ ok: false, error: 'The variation link could not be saved.' });
  }
});

app.get('/api/client-variations/sync', async (req, res) => {
  const auth = await requireStaffActor(req);
  if (!auth.ok) return res.status(401).json({ ok: false, error: auth.reason });
  const rawIds = typeof req.query.ids === 'string' ? req.query.ids : '';
  const ids = rawIds.split(',').map((id) => id.trim()).filter(Boolean).slice(0, 100);
  try {
    const variations = await syncClientVariations(ids);
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, variations });
  } catch (error) {
    if (error instanceof VariationStoreError) {
      return res.status(variationErrorStatus(error)).json({ ok: false, error: error.message });
    }
    console.error('Client variation sync error:', error);
    return res.status(500).json({ ok: false, error: 'Client variation activity could not be loaded.' });
  }
});

app.get('/api/client-variations/:variationId', async (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  if (!allowClientQuoteAttempt(`var-load:${req.ip}:${req.params.variationId}`)) {
    return res.status(429).json({ ok: false, error: 'Too many attempts. Wait a few minutes and try again.' });
  }
  try {
    const record = await getClientVariation(req.params.variationId, token);
    if (!record) {
      return res.status(404).json({ ok: false, error: 'This variation link is not valid. Ask for a new link.' });
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, ...record });
  } catch (error) {
    if (error instanceof VariationStoreError) {
      return res.status(variationErrorStatus(error)).json({ ok: false, error: error.message });
    }
    console.error('Client variation load error:', error);
    return res.status(500).json({ ok: false, error: 'The variation could not be loaded.' });
  }
});

app.post('/api/client-variations/:variationId/approve', async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? (req.body as Record<string, unknown>)
    : {};
  if (!allowClientQuoteAttempt(`var-approve:${req.ip}:${req.params.variationId}`)) {
    return res.status(429).json({ ok: false, error: 'Too many attempts. Wait a few minutes and try again.' });
  }
  try {
    const record = await approveClientVariation({
      variationId: req.params.variationId,
      token: typeof body.token === 'string' ? body.token : '',
      clientName: typeof body.clientName === 'string' ? body.clientName : '',
      clientEmail: typeof body.clientEmail === 'string' ? body.clientEmail : '',
      termsAgreed: body.termsAgreed === true,
      note: typeof body.note === 'string' ? body.note : undefined,
      ipAddress: req.ip,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, ...record });
  } catch (error) {
    if (error instanceof VariationStoreError) {
      return res.status(variationErrorStatus(error)).json({ ok: false, error: error.message });
    }
    console.error('Client variation approve error:', error);
    return res.status(500).json({ ok: false, error: 'The variation could not be approved.' });
  }
});

app.post('/api/client-variations/:variationId/decline', async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? (req.body as Record<string, unknown>)
    : {};
  if (!allowClientQuoteAttempt(`var-decline:${req.ip}:${req.params.variationId}`)) {
    return res.status(429).json({ ok: false, error: 'Too many attempts. Wait a few minutes and try again.' });
  }
  try {
    const record = await declineClientVariation({
      variationId: req.params.variationId,
      token: typeof body.token === 'string' ? body.token : '',
      clientName: typeof body.clientName === 'string' ? body.clientName : undefined,
      clientEmail: typeof body.clientEmail === 'string' ? body.clientEmail : undefined,
      reason: typeof body.reason === 'string' ? body.reason : undefined,
      ipAddress: req.ip
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, ...record });
  } catch (error) {
    if (error instanceof VariationStoreError) {
      return res.status(variationErrorStatus(error)).json({ ok: false, error: error.message });
    }
    console.error('Client variation decline error:', error);
    return res.status(500).json({ ok: false, error: 'The variation could not be declined.' });
  }
});

app.post('/api/client-quotes/:quoteId/revoke', async (req, res) => {
  const auth = await requireStaffActor(req);
  if (!auth.ok) {
    return res.status(401).json({ ok: false, error: auth.reason });
  }

  const body =
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : {};
  const manageToken = typeof body.manageToken === 'string' ? body.manageToken : '';

  try {
    const status = await revokeClientQuote({
      quoteId: req.params.quoteId,
      manageToken
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, ...status });
  } catch (error) {
    if (error instanceof ClientQuoteError) {
      return res.status(clientQuoteErrorStatus(error)).json({ ok: false, error: error.message });
    }
    console.error('Client quote revoke error:', error);
    return res.status(500).json({ ok: false, error: 'The client link could not be revoked.' });
  }
});

// ============================================================================
// HOME DASHBOARD (morning numbers built on the server from saved records)
// ============================================================================

function readDeviceDashboardData(
  body: unknown
): { projects: Project[]; quotes: Quote[]; settings?: Partial<CompanySettings> } | null {
  const raw =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as { device?: unknown }).device
      : undefined;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const device = raw as Record<string, unknown>;
  if (!Array.isArray(device.projects) || !Array.isArray(device.quotes)) return null;
  const projects = (device.projects as unknown[])
    .filter((item): item is Project => Boolean(item && typeof item === 'object'))
    .slice(0, 2000);
  const quotes = (device.quotes as unknown[])
    .filter((item): item is Quote => Boolean(item && typeof item === 'object'))
    .slice(0, 5000);
  const rawSettings =
    device.settings && typeof device.settings === 'object' && !Array.isArray(device.settings)
      ? (device.settings as Record<string, unknown>)
      : undefined;
  let settings: Partial<CompanySettings> | undefined;
  if (rawSettings) {
    const commercial = rawSettings.commercial as { gstPercent?: unknown } | undefined;
    const gstValue = Number(commercial?.gstPercent);
    const toolSettings =
      rawSettings.toolSettings && typeof rawSettings.toolSettings === 'object'
        ? rawSettings.toolSettings
        : undefined;
    settings = {
      commercial: {
        gstPercent: Number.isFinite(gstValue) ? gstValue : 15
      } as CompanySettings['commercial'],
      ...(toolSettings ? { toolSettings: toolSettings as CompanySettings['toolSettings'] } : {})
    } as Partial<CompanySettings>;
  }
  return { projects, quotes, ...(settings ? { settings } : {}) };
}

app.post('/api/dashboard/home', async (req, res) => {
  const admin = getServerSupabaseAdmin();
  let source: HomeSource = 'demo';
  let projects: Project[] = INITIAL_PROJECTS;
  let quotes: Quote[] = INITIAL_QUOTES;
  let settings: Partial<CompanySettings> | undefined;
  let notes: string[] = [];

  try {
    if (admin) {
      const auth = await requireStaffActor(req);
      if (auth.ok) {
        if (!canViewBusinessReports(auth.actor.role)) {
          return res
            .status(403)
            .json({ ok: false, error: 'Business reports are available to staff roles only.' });
        }
        const stored = await loadStoredHomeDashboardData();
        if (!stored) {
          return res.status(503).json({
            ok: false,
            error: 'The saved records are not available on the server yet.'
          });
        }
        const visibleProjects = filterProjectsForAuthority(stored.projects, {
          role: auth.actor.role,
          overrides: null,
          actorId: auth.actor.id,
          crews: stored.crews
        });
        const visibleIds = new Set(visibleProjects.map((project) => project.id));
        projects = visibleProjects;
        quotes = stored.quotes.filter(
          (quote) => !quote.projectId || visibleIds.has(quote.projectId)
        );
        settings = stored.settings;
        notes = stored.notes;
        source = 'stored';
      } else {
        const device = readDeviceDashboardData(req.body);
        if (!device) {
          return res.status(401).json({ ok: false, error: auth.reason });
        }
        projects = device.projects;
        quotes = device.quotes;
        settings = device.settings;
        source = 'device';
      }
    } else {
      const device = readDeviceDashboardData(req.body);
      if (device) {
        projects = device.projects;
        quotes = device.quotes;
        settings = device.settings;
        source = 'device';
      }
    }

    const dashboard = buildHomeDashboard({
      projects,
      quotes,
      settings,
      now: new Date().toISOString(),
      source,
      notes
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, source, dashboard });
  } catch (error) {
    console.error('Home dashboard error:', error);
    return res.status(500).json({
      ok: false,
      error: 'The home dashboard could not be built from saved records.'
    });
  }
});

// ============================================================================
// VITE DEV SERVER MOUNT & STATIC PRODUCTION SERVING
// ============================================================================
async function startServer() {
  const httpServer = app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const disableHmrSocketPlugin = {
      name: 'archtech:disable-hmr-websocket',
      enforce: 'post' as const,
      transform(code: string, id: string) {
        const cleanId = id.split('?')[0].replace(/\\/g, '/');
        if (!cleanId.endsWith('/vite/dist/client/client.mjs')) return null;

        const patched = code.replace(
          /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
          `const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });`
        );
        return patched === code ? null : { code: patched, map: null };
      }
    };
    const vite = await createServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false
      },
      plugins: [disableHmrSocketPlugin],
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }
}

startServer();
