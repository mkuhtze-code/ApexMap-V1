import crypto from 'crypto';
import { evaluateRoofCompliance } from '../../data/nzRoofingProfiles';
import { DEFAULT_TYPOLOGY_LIBRARY } from '../../lib/aerialLearningRepository';
import {
  assessAerialIntakeConfidence,
  classifyFootprintShapeDetailed
} from '../../linzAerial/learningEngine';
import {
  buildAerialEnvelopeIntent,
  classifyOutlineCandidates,
  computeLatLngCentroid,
  computeLatLngRingsAreaM2,
  isValidNzWgs84Coord
} from '../../linzAerial/linzGeometry';
import type { AerialTypologyTemplate, LatLng, LinzOutlineFeature } from '../../linzAerial/types';
import { importEnvelopeIntent } from '../../planTriage/importToApexMap';
import type { Project } from '../../types/crm';
import type { ExactRoofModelSnapshot, RoofLevel, SheetOrderMode } from '../../types/exactRoofing';
import { normalizeProfileFamily, normalizeWindZoneCode } from '../../utils/flashingRules';
import { createRoofPipelineState, runTakeoffPlaybook } from '../../utils/roofPipeline';
import { DEFAULT_ARCHITECTURAL_PROFILES } from '../../utils/sheetMetalGeometry';
import { getEffectiveQuoteStatus } from '../../utils/quoteVersioning';
import {
  fetchLinzOutlinesServer,
  geocodeNzAddressServer,
  LINZ_ATTRIBUTION
} from '../linzServerHelpers';
import {
  DEFAULT_MCP_SHEET_SPEC,
  extractLevelsFromSnapshot,
  recomputeJobGeometryState
} from '../recompute';
import { ALL_ROLES, McpError, STAFF_ROLES, type McpToolDefinition } from '../types';

const TYPOLOGY_OPTIONS: AerialTypologyTemplate[] = [
  'hipped',
  'gable',
  'l_shape_hip',
  'l_shape_gable',
  't_shape',
  'mono',
  'envelope_only'
];

function timingSafeMatchToken(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function mapTriageWindZone(projectWind: Project['windZone']): 'L' | 'M' | 'H' | 'VH' | 'EH' {
  return normalizeWindZoneCode(projectWind);
}

export const PHASE3_POWER_TOOLS: McpToolDefinition<any, any>[] = [
  {
    name: 'apex_run_linz_outline',
    description:
      'Geocode an NZ address or query LINZ Layer 101290 building outlines around coordinates, rank residential candidates, classify footprint shapes, and calibrate intake confidence without exposing API keys.',
    phase: 3,
    mode: 'read',
    requiredScope: 'read_linz',
    allowedRoles: STAFF_ROLES,
    inputSchema: {
      type: 'object',
      properties: {
        address: { type: 'string', minLength: 2, maxLength: 220 },
        lat: { type: 'number', minimum: -48, maximum: -33 },
        lng: { type: 'number', minimum: 165, maximum: 179.9 },
        radiusM: { type: 'number', minimum: 20, maximum: 300 },
        expectedProjectId: { type: 'string', minLength: 1, maxLength: 120 }
      },
      additionalProperties: false
    },
    handler: async (args, ctx) => {
      let queryAddress = typeof args.address === 'string' ? args.address.trim() : '';
      let center: LatLng | null =
        typeof args.lat === 'number' && typeof args.lng === 'number'
          ? { lat: args.lat, lng: args.lng }
          : null;

      if (center && !isValidNzWgs84Coord(center.lat, center.lng)) {
        throw new McpError('validation', 'Coordinates must lie within New Zealand bounds.');
      }

      let linkedJob: Project | null = null;
      if (typeof args.expectedProjectId === 'string' && args.expectedProjectId.trim()) {
        const rec = await ctx.store.requireJob(args.expectedProjectId.trim());
        linkedJob = rec.project;
        if (!queryAddress && !center) {
          queryAddress = linkedJob.siteAddress;
          if (
            linkedJob.aerialGeocode &&
            isValidNzWgs84Coord(linkedJob.aerialGeocode.lat, linkedJob.aerialGeocode.lng)
          ) {
            center = { lat: linkedJob.aerialGeocode.lat, lng: linkedJob.aerialGeocode.lng };
          }
        }
      }

      if (!center && !queryAddress) {
        throw new McpError(
          'validation',
          'Provide address, lat/lng coordinates, or expectedProjectId with an address.'
        );
      }

      let geocodeSource: string | null = center ? 'explicit_coords' : null;
      let resolvedAddress = queryAddress || null;
      const warnings: string[] = [];

      if (!center && queryAddress) {
        const geo = await geocodeNzAddressServer(queryAddress);
        if (geo.results.length === 0) {
          return {
            warnings: ['No NZ address match found for geocode query.'],
            data: {
              available: false,
              reason: 'geocode_not_found',
              resolvedAddress: queryAddress,
              resolvedCenter: null,
              attribution: LINZ_ATTRIBUTION,
              candidates: [],
              confidenceAssessment: null
            }
          };
        }
        center = { lat: geo.results[0].lat, lng: geo.results[0].lng };
        geocodeSource = geo.results[0].source;
        resolvedAddress = geo.results[0].label;
      }

      const wfsRes = await fetchLinzOutlinesServer({
        lat: center!.lat,
        lng: center!.lng,
        radiusM: typeof args.radiusM === 'number' ? args.radiusM : 95
      });

      if (!wfsRes.available) {
        warnings.push(`LINZ outline lookup unavailable (${wfsRes.reason || 'unavailable'}).`);
        return {
          warnings,
          data: {
            available: false,
            reason: wfsRes.reason || 'linz_unavailable',
            resolvedAddress,
            resolvedCenter: center,
            geocodeSource,
            attribution: wfsRes.attribution,
            candidates: [],
            confidenceAssessment: null
          }
        };
      }

      ctx.store.cacheLinzOutlines(wfsRes.outlines);
      const ranked = classifyOutlineCandidates(wfsRes.outlines, center!, { maxCandidates: 5 });
      const confidenceAssessment = assessAerialIntakeConfidence({
        candidates: ranked,
        templates: DEFAULT_TYPOLOGY_LIBRARY
      });

      return {
        warnings,
        data: {
          available: true,
          resolvedAddress,
          resolvedCenter: center,
          geocodeSource,
          attribution: wfsRes.attribution,
          candidates: ranked.map((c) => ({
            id: c.id,
            rank: c.rank,
            role: c.role,
            label: c.label,
            areaM2: c.areaM2,
            perimeterM: c.perimeterM,
            distanceFromPinM: c.distanceFromPinM,
            compactness: c.compactness,
            rankScore: c.rankScore,
            footprintClass: classifyFootprintShapeDetailed(c.ringsLatLng).footprintClass,
            centroid: c.centroid,
            ringsLatLng: c.ringsLatLng,
            confidenceNote: c.confidenceNote
          })),
          confidenceAssessment
        }
      };
    }
  },

  {
    name: 'apex_seed_roof_from_outline',
    description:
      'Build and persist an ExactRoofing 3D model, skeleton, faces, layout, flashings, and BOM on a job from a LINZ outline or polygon rings using buildAerialEnvelopeIntent -> importEnvelopeIntent -> runTakeoffPlaybook.',
    phase: 3,
    mode: 'write',
    requiredScope: 'write_geometry',
    allowedRoles: ['admin', 'pm', 'estimator'],
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', minLength: 1, maxLength: 120 },
        outlineId: { type: 'string', minLength: 1, maxLength: 120 },
        ringsLatLng: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'array',
            minItems: 3,
            items: {
              type: 'object',
              properties: {
                lat: { type: 'number', minimum: -48, maximum: -33 },
                lng: { type: 'number', minimum: 165, maximum: 179.9 }
              },
              required: ['lat', 'lng'],
              additionalProperties: false
            }
          }
        },
        centerLatLng: {
          type: 'object',
          properties: {
            lat: { type: 'number', minimum: -48, maximum: -33 },
            lng: { type: 'number', minimum: 165, maximum: 179.9 }
          },
          required: ['lat', 'lng'],
          additionalProperties: false
        },
        address: { type: 'string', maxLength: 220 },
        typology: { type: 'string', enum: TYPOLOGY_OPTIONS },
        pitchDeg: { type: 'number', minimum: 1, maximum: 65 },
        eaveHeightM: { type: 'number', minimum: 0.3, maximum: 25 },
        splitWing: { type: 'boolean' },
        expectedUpdatedAt: { type: 'string', minLength: 1, maxLength: 80 }
      },
      required: ['jobId'],
      additionalProperties: false
    },
    handler: async (args, ctx) => {
      const rec = await ctx.store.requireJob(
        String(args.jobId),
        typeof args.expectedUpdatedAt === 'string' ? args.expectedUpdatedAt : undefined
      );

      let outlineFeature: LinzOutlineFeature | null = null;
      const outlineId = typeof args.outlineId === 'string' ? args.outlineId.trim() : '';

      if (Array.isArray(args.ringsLatLng) && args.ringsLatLng.length > 0) {
        const rings = args.ringsLatLng as LatLng[][];
        const areaM2 = computeLatLngRingsAreaM2(rings);
        const centroid = computeLatLngCentroid(rings[0]);
        outlineFeature = {
          id: outlineId || `custom-outline-${Date.now()}`,
          ringsLatLng: rings,
          centroid,
          areaM2
        };
      } else if (outlineId) {
        outlineFeature = ctx.store.getCachedLinzOutline(outlineId);
        if (!outlineFeature) {
          throw new McpError(
            'not_found',
            `Cached LINZ outline "${outlineId}" was not found. Run apex_run_linz_outline first or pass ringsLatLng.`
          );
        }
      } else {
        throw new McpError(
          'validation',
          'Either ringsLatLng or a cached outlineId must be provided.'
        );
      }

      const center = (args.centerLatLng as LatLng | undefined) ?? outlineFeature.centroid;
      const ranked = classifyOutlineCandidates([outlineFeature], center, { maxCandidates: 1 });
      const confidence = assessAerialIntakeConfidence({
        candidates: ranked,
        templates: DEFAULT_TYPOLOGY_LIBRARY
      });

      const typology: AerialTypologyTemplate =
        typeof args.typology === 'string'
          ? (args.typology as AerialTypologyTemplate)
          : confidence.recommendedTypology || 'hipped';
      const pitchDeg =
        typeof args.pitchDeg === 'number'
          ? Number(args.pitchDeg)
          : typology === 'mono'
          ? 5
          : confidence.recommendedPitchDeg || 22.5;
      const eaveHeightM =
        typeof args.eaveHeightM === 'number' ? Number(args.eaveHeightM) : 2.7;

      const windZone = mapTriageWindZone(rec.project.windZone);
      const profileFamily = normalizeProfileFamily(rec.project.profile);

      const intent = buildAerialEnvelopeIntent({
        selectedCandidates: ranked,
        primaryCandidateId: ranked[0]?.id ?? null,
        centerLatLng: center,
        address: typeof args.address === 'string' ? args.address : rec.project.siteAddress,
        pitchDeg,
        typology,
        windZone,
        profileFamily,
        eaveHeightM,
        refinement: {
          splitWing:
            typeof args.splitWing === 'boolean'
              ? args.splitWing
              : confidence.recommendedSplitWing
        },
        imageryAttribution: LINZ_ATTRIBUTION
      });

      const imported = importEnvelopeIntent(intent);
      const levels: RoofLevel[] = [imported.level, ...imported.additionalLevels];
      const basePipe = createRoofPipelineState({
        levels,
        planes: [],
        dirty: { skeleton: false, faces: true, layout: true, bom: true }
      });

      const libraryProfiles = [
        ...(rec.project.flashingProfiles || []),
        ...DEFAULT_ARCHITECTURAL_PROFILES
      ];

      const playbook = runTakeoffPlaybook(basePipe, {
        sheetSpec: DEFAULT_MCP_SHEET_SPEC,
        sheetOrderMode: 'practical',
        defaultPitchDeg: pitchDeg,
        preserveUserDeleted: false,
        project: rec.project,
        flashingContext: {
          roofProfileFamily: profileFamily,
          windZone,
          ventedRidge: imported.ventedRidge
        },
        libraryProfiles
      });

      const nowIso = new Date().toISOString();
      const seededSnapshot: ExactRoofModelSnapshot = {
        version: 2,
        stage: 'quoting',
        measureLocked: false,
        sheetOrderMode: 'practical',
        selectedPreset: 'custom',
        outline: playbook.state.levels[0]?.outline || levels[0].outline,
        skeleton: playbook.state.levels[0]?.skeleton || levels[0].skeleton,
        planes: playbook.state.planes,
        levels: playbook.state.levels,
        activeLevelId: playbook.state.levels[0]?.id || 'level-1',
        startPlaneId: playbook.state.planes[0]?.id ?? null,
        assets: [],
        pitchBreaks: [],
        flashingAssignments: playbook.assignments,
        ventedRidge: imported.ventedRidge,
        windZoneCode: windZone,
        roofProfileFamily: profileFamily,
        ...(playbook.ruleSnapshot
          ? {
              ruleSetVersion: playbook.ruleSnapshot.ruleSetVersion,
              ruleSetCapturedAt: playbook.ruleSnapshot.ruleSetCapturedAt,
              ruleSetRevision: playbook.ruleSnapshot.ruleSetRevision,
              appliedRulesSnapshot: playbook.ruleSnapshot.appliedRulesSnapshot
            }
          : {}),
        installProgress: {
          customSequencePlaneIds: [],
          stagedPlaneIds: [],
          completedPlaneIds: [],
          completedPieceIds: []
        },
        lastUpdatedAt: nowIso,
        updatedBy: ctx.actor.actorName
      };

      const recomputed = recomputeJobGeometryState({
        project: rec.project,
        snapshot: seededSnapshot,
        actorName: ctx.actor.actorName
      });

      const saved = await ctx.store.saveJob({
        project: {
          ...recomputed.project,
          roofPitchDegrees: pitchDeg
        },
        expectedUpdatedAt: rec.updatedAt
      });

      const compliance = evaluateRoofCompliance({
        profileName: saved.project.profile,
        materialName: saved.project.material,
        windZone: saved.project.windZone,
        exposureZone: saved.project.exposureZone,
        pitchDeg
      });
      const warnings = [...recomputed.warnings, ...(intent.warnings || [])];
      if (compliance.pitchConflict && !warnings.includes(compliance.pitchMessage)) {
        warnings.push(compliance.pitchMessage);
      }

      return {
        targetJobId: saved.project.id,
        warnings,
        conflicts: recomputed.conflicts,
        auditSummary: `Seeded ${typology} roof (${recomputed.planes.length} planes, ${saved.project.roofAreaM2} m²) onto ${saved.project.projectNumber}`,
        data: {
          jobId: saved.project.id,
          updatedAt: saved.updatedAt,
          typology,
          pitchDeg,
          eaveHeightM,
          levelsCount: recomputed.levels.length,
          planesCount: recomputed.planes.length,
          roofAreaM2: saved.project.roofAreaM2,
          planes: recomputed.planes.map((p) => ({
            id: p.id,
            code: p.code,
            name: p.name,
            pitchDeg: p.pitchDeg,
            eaveEdgeId: p.eaveEdgeId,
            eaveHeightM: p.eaveHeightM ?? null,
            area: p.area ?? 0,
            slopeLength: p.slopeLength ?? 0
          })),
          bomSummary: {
            totalSheetsCount: recomputed.bom.totalSheetsCount,
            totalOrderedLm: recomputed.bom.totalOrderedLm,
            wastePercent: recomputed.bom.wastePercent,
            totalFlashingSticks: recomputed.bom.totalFlashingSticks,
            totalFlashingLm: recomputed.bom.totalFlashingLm
          },
          completenessSummary: recomputed.completenessReport,
          conflicts: recomputed.conflicts,
          flashingConflicts: recomputed.flashingConflicts,
          pitchConflicts: recomputed.pitchConflicts
        }
      };
    }
  },

  {
    name: 'apex_generate_order_pack',
    description:
      'Generate the commercial-neutral manufacturing & site OrderPack (zero dollar figures) using buildOrderPack from live geometry, BOM, flashings, and completeness.',
    phase: 3,
    mode: 'read',
    requiredScope: 'read_geometry',
    allowedRoles: STAFF_ROLES,
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', minLength: 1, maxLength: 120 },
        sheetOrderMode: { type: 'string', enum: ['practical', 'optimized'] }
      },
      required: ['jobId'],
      additionalProperties: false
    },
    handler: async (args, ctx) => {
      const rec = await ctx.store.requireJob(String(args.jobId));
      const snap = rec.project.roofPlanModel as ExactRoofModelSnapshot | undefined;
      if (!snap) {
        throw new McpError(
          'validation',
          `Job "${rec.project.id}" does not have a roofPlanModel to generate an OrderPack.`
        );
      }

      const mode =
        typeof args.sheetOrderMode === 'string'
          ? (args.sheetOrderMode as SheetOrderMode)
          : undefined;
      const recomputed = recomputeJobGeometryState({
        project: rec.project,
        sheetOrderMode: mode
      });

      return {
        warnings: recomputed.warnings,
        conflicts: recomputed.conflicts,
        data: {
          jobId: rec.project.id,
          updatedAt: rec.updatedAt,
          orderPack: recomputed.orderPack
        }
      };
    }
  },

  {
    name: 'apex_evaluate_e2_rules',
    description:
      'Evaluate NZBC E2/AS1 and NZMRM Code of Practice compliance (minimum pitch, gauge recommendation, coastal durability, effective cover) against the job roof model.',
    phase: 3,
    mode: 'read',
    requiredScope: 'read_geometry',
    allowedRoles: STAFF_ROLES,
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', minLength: 1, maxLength: 120 },
        pitchDeg: { type: 'number', minimum: 1, maximum: 65 },
        profileName: { type: 'string', maxLength: 120 }
      },
      required: ['jobId'],
      additionalProperties: false
    },
    handler: async (args, ctx) => {
      const rec = await ctx.store.requireJob(String(args.jobId));
      const project = rec.project;
      const snap = project.roofPlanModel as ExactRoofModelSnapshot | undefined;
      const planes = snap?.planes || [];
      const levels = extractLevelsFromSnapshot(snap);

      const modeledPitches = planes
        .map((p) => p.pitchDeg)
        .filter((v) => Number.isFinite(v) && v > 0);
      const minModeledPitch =
        modeledPitches.length > 0 ? Math.min(...modeledPitches) : undefined;
      const maxRunM = planes.reduce((m, p) => Math.max(m, p.slopeLength || 0), 0);

      const effectivePitchDeg =
        typeof args.pitchDeg === 'number'
          ? Number(args.pitchDeg)
          : minModeledPitch ?? project.roofPitchDegrees;
      const effectiveProfile =
        typeof args.profileName === 'string' && args.profileName.trim()
          ? args.profileName.trim()
          : project.profile;

      const evaluation = evaluateRoofCompliance({
        profileName: effectiveProfile,
        materialName: project.material,
        windZone: project.windZone,
        exposureZone: project.exposureZone,
        pitchDeg: effectivePitchDeg,
        maxRunM
      });

      const warnings: string[] = [];
      if (evaluation.pitchConflict) warnings.push(evaluation.pitchMessage);
      if (evaluation.gaugeUpgradeSuggested) warnings.push(evaluation.gaugeRationale);

      return {
        warnings,
        data: {
          jobId: project.id,
          profileEvaluated: effectiveProfile,
          windZone: project.windZone,
          exposureZone: project.exposureZone,
          levelsCount: levels.length,
          planesEvaluatedCount: planes.length,
          minModeledPitchDeg: minModeledPitch ?? null,
          maxRunM: +maxRunM.toFixed(2),
          passedPitchCheck: !evaluation.pitchConflict,
          evaluation
        }
      };
    }
  },

  {
    name: 'apex_portal_summary',
    description:
      'Return a strictly sanitized Client Portal job summary hiding wholesale costs, internal markups, tokens, hidden schedule dates, and staff-only notes.',
    phase: 3,
    mode: 'read',
    requiredScope: 'read_portal',
    allowedRoles: ALL_ROLES,
    allowPortalToken: true,
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', minLength: 1, maxLength: 120 },
        portalToken: { type: 'string', minLength: 4, maxLength: 200 }
      },
      required: ['jobId'],
      additionalProperties: false
    },
    handler: async (args, ctx) => {
      const rec = await ctx.store.requireJob(String(args.jobId));
      const project = rec.project;

      // Enforce portal token check when called as client portal session
      if (ctx.actor.authSource === 'client_portal') {
        const suppliedToken =
          (typeof args.portalToken === 'string' && args.portalToken.trim()) ||
          ctx.actor.portalToken ||
          '';
        if (!timingSafeMatchToken(suppliedToken, project.clientPortalToken)) {
          throw new McpError('unauthorized', 'Invalid or missing client portal access token.');
        }
      }

      const vis = project.visibilitySettings ?? {
        photos: true,
        deliveryDate: true,
        installStartDate: true,
        estimatedCompletionDate: false,
        documents: true
      };

      const activeQuote = await ctx.store.getActiveQuoteForJob(project.id);
      const snap = project.roofPlanModel as ExactRoofModelSnapshot | undefined;
      const planes = snap?.planes || [];
      const minPitch =
        planes.length > 0
          ? Math.min(...planes.map((p) => p.pitchDeg || 22.5))
          : project.roofPitchDegrees;

      const compliance = evaluateRoofCompliance({
        profileName: project.profile,
        materialName: project.material,
        windZone: project.windZone,
        exposureZone: project.exposureZone,
        pitchDeg: minPitch
      });

      const publicUpdates = (project.publicProgressNotes || [])
        .filter((n) => n.isPublicToClient)
        .map((n) => ({
          id: n.id,
          date: n.date,
          title: n.title,
          note: n.note
        }));

      const publicPhotos = vis.photos
        ? (project.photos || [])
            .filter((ph) => ph.isPublicToClient !== false)
            .map((ph) => ({
              id: ph.id,
              caption: ph.caption,
              phase: ph.phase,
              takenAt: ph.takenAt,
              url: ph.url
            }))
        : [];

      const sharedDocs = vis.documents
        ? (project.clientDocuments || [])
            .filter((doc) => doc.sharedWithClient)
            .map((doc) => ({
              id: doc.id,
              name: doc.name,
              category: doc.category,
              uploadedAt: doc.uploadedAt
            }))
        : [];

      return {
        data: {
          jobId: project.id,
          projectNumber: project.projectNumber,
          title: project.title,
          clientName: project.clientName,
          siteAddress: project.siteAddress,
          stage: project.jobStage || 'enquiry_measure',
          status: project.status,
          progressPercent: project.progressPercent,
          specification: {
            profile: project.profile,
            material: project.material,
            colorName: project.colorName,
            windZone: project.windZone,
            exposureZone: project.exposureZone,
            roofAreaM2: project.roofAreaM2
          },
          schedule: {
            deliveryDate: vis.deliveryDate ? project.deliveryDate ?? null : null,
            installStartDate: vis.installStartDate ? project.installStartDate ?? null : null,
            estimatedCompletionDate: vis.estimatedCompletionDate
              ? project.estimatedCompletionDate ?? null
              : null
          },
          complianceSummary: {
            passedPitchCheck: !compliance.pitchConflict,
            pitchMessage: compliance.pitchMessage,
            coatingGradeSummary: compliance.coatingGradeSummary,
            complianceBullets: compliance.complianceBullets,
            ps3Status: project.ps3Status
          },
          quoteSummary: activeQuote
            ? {
                quoteNumber: activeQuote.quote.quoteNumber,
                version: activeQuote.quote.version ?? 1,
                status: activeQuote.quote.status,
                effectiveStatus: getEffectiveQuoteStatus(activeQuote.quote),
                totalNZD: activeQuote.quote.totalNZD,
                validUntil: activeQuote.quote.validUntil ?? activeQuote.quote.expiresAt
              }
            : null,
          milestones: (project.milestones || []).map((m) => ({
            id: m.id,
            title: m.title,
            description: m.description,
            completed: m.completed,
            completedAt: m.completedAt ?? null
          })),
          publicUpdates,
          publicPhotos,
          sharedDocuments: sharedDocs
        }
      };
    }
  }
];
