import crypto from 'crypto';
import { evaluateRoofCompliance } from '../../data/nzRoofingProfiles';
import { evaluateStageTransition } from '../../lib/authority';
import { assertMcpAuthority } from '../authority';
import type {
  CoilMaterial,
  ExposureZone,
  FlashingProfile,
  JobWorkflowStage,
  Project,
  ProjectCategory,
  Quote,
  QuoteAuditEntry,
  RoofingProfile,
  WindZone
} from '../../types/crm';
import type {
  ExactRoofModelSnapshot,
  RoofFlashingAssignment,
  RoofLineFlashingKind,
  SheetOrderMode
} from '../../types/exactRoofing';
import {
  clearEdgeEaveHeightPin,
  getAllOutlineEdges,
  getAssignableRoofLinesMultiLevel,
  pinEdgeEaveHeight
} from '../../utils/exactRoofingEngine';
import {
  computeRuleStickPlan,
  loadFlashingRuleSet,
  normalizeProfileFamily,
  normalizeWindZoneCode,
  recommendFlashingForRoofLine
} from '../../utils/flashingRules';
import {
  extractAssignmentFlashingSpecs,
  resolveFlashingProductCode
} from '../../utils/exactRoofingFlashingBridge';
import {
  createRoofPipelineState,
  updatePlanesBatchViaPipeline
} from '../../utils/roofPipeline';
import { createNewQuoteVersion, getEffectiveQuoteStatus } from '../../utils/quoteVersioning';
import { DEFAULT_ARCHITECTURAL_PROFILES } from '../../utils/sheetMetalGeometry';
import {
  extractLevelsFromSnapshot,
  recomputeJobGeometryState
} from '../recompute';
import { McpError, STAFF_ROLES, type McpToolDefinition } from '../types';

const ALLOWED_JOB_STAGES: JobWorkflowStage[] = [
  'enquiry_measure',
  'quoting',
  'quote_sent',
  'pre_start',
  'active_onsite',
  'qa_snagging',
  'completed'
];

const ALLOWED_JOB_STATUSES = [
  'pre_construction',
  'in_progress',
  'snagging',
  'completed',
  'on_hold'
] as const;

const ALLOWED_FLASHING_KINDS: RoofLineFlashingKind[] = [
  'barge',
  'ridge',
  'hip',
  'valley',
  'eave',
  'apron',
  'dormer_barge',
  'dormer_ridge',
  'dormer_valley',
  'dormer_apron'
];

function summarizeCompleteness(r: ReturnType<typeof recomputeJobGeometryState>['completenessReport']) {
  return {
    isComplete: r.isComplete,
    canLockMeasure: r.canLockMeasure,
    blockersCount: r.blockersCount,
    warningsCount: r.warningsCount,
    totalIssuesCount: r.totalIssuesCount,
    issues: r.issues
  };
}

export const PHASE2_WRITE_TOOLS: McpToolDefinition<any, any>[] = [
  {
    name: 'apex_create_job',
    description:
      'Create a new roofing job record with safe metadata defaults and initial enquiry_measure stage.',
    phase: 2,
    mode: 'write',
    requiredScope: 'write_jobs',
    allowedRoles: ['admin', 'pm', 'estimator'],
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', minLength: 2, maxLength: 160 },
        client: { type: 'string', minLength: 2, maxLength: 160 },
        siteAddress: { type: 'string', minLength: 4, maxLength: 250 },
        clientEmail: { type: 'string', maxLength: 160 },
        clientPhone: { type: 'string', maxLength: 60 },
        region: { type: 'string', maxLength: 100 },
        profile: { type: 'string', maxLength: 120 },
        material: { type: 'string', maxLength: 140 },
        colorName: { type: 'string', maxLength: 80 },
        windZone: {
          type: 'string',
          enum: ['Low', 'Medium', 'High', 'Very High', 'Extra High']
        },
        exposureZone: {
          type: 'string',
          enum: [
            'Zone B (Inland)',
            'Zone C (Medium)',
            'Zone D (Severe Marine)',
            'Zone E (Geothermal)'
          ]
        },
        category: {
          type: 'string',
          enum: [
            'Residential Re-Roof',
            'New Residential Build',
            'Architectural Bespoke',
            'Commercial / Industrial',
            'Repairs & Maintenance'
          ]
        },
        roofAreaM2: { type: 'number', minimum: 0, maximum: 100000 },
        notes: { type: 'string', maxLength: 2000 }
      },
      required: ['title', 'client', 'siteAddress'],
      additionalProperties: false
    },
    handler: async (args, ctx) => {
      const existing = await ctx.store.listJobs();
      const seqNum = existing.length + 101;
      const year = new Date().getFullYear();
      const id = crypto.randomUUID();
      const today = new Date().toISOString().slice(0, 10);

      const newProject: Project = {
        id,
        projectNumber: `ARCH-${year}-${String(seqNum).padStart(3, '0')}`,
        title: String(args.title).trim(),
        clientName: String(args.client).trim(),
        clientEmail: typeof args.clientEmail === 'string' ? args.clientEmail.trim() : '',
        clientPhone: typeof args.clientPhone === 'string' ? args.clientPhone.trim() : undefined,
        architect: 'Direct Architectural Specification',
        headContractor: 'Main Contractor TBC',
        siteAddress: String(args.siteAddress).trim(),
        region: typeof args.region === 'string' ? args.region.trim() : 'Auckland / NZ',
        roofAreaM2: typeof args.roofAreaM2 === 'number' ? args.roofAreaM2 : 0,
        category: (args.category as ProjectCategory) || 'New Residential Build',
        profile: (args.profile as RoofingProfile) || 'TRS Corrugate 0.55mm',
        material:
          (args.material as CoilMaterial) || 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
        colorName: typeof args.colorName === 'string' ? args.colorName.trim() : 'FlaxPod',
        windZone: (args.windZone as WindZone) || 'High',
        exposureZone: (args.exposureZone as ExposureZone) || 'Zone C (Medium)',
        contractValueNZD: 0,
        startDate: today,
        targetCompletionDate: today,
        visibilitySettings: {
          photos: true,
          deliveryDate: true,
          installStartDate: true,
          estimatedCompletionDate: false,
          documents: true
        },
        progressPercent: 0,
        status: 'pre_construction',
        jobStage: 'enquiry_measure',
        milestones: [],
        variations: [],
        photos: [],
        ps3Status: 'pending',
        createdBy: ctx.actor.actorId,
        ...(typeof args.notes === 'string' && args.notes.trim()
          ? {
              activityFeed: [
                {
                  id: `act-${Date.now()}`,
                  entityId: id,
                  entityType: 'project',
                  type: 'note',
                  title: 'Job Note',
                  details: args.notes.trim(),
                  author: ctx.actor.actorName,
                  timestamp: new Date().toISOString()
                }
              ]
            }
          : {})
      };

      const saved = await ctx.store.createJob({
        project: newProject,
        actorId: ctx.actor.actorId
      });

      return {
        targetJobId: saved.project.id,
        auditSummary: `Created job ${saved.project.projectNumber} (${saved.project.title})`,
        data: {
          jobId: saved.project.id,
          projectNumber: saved.project.projectNumber,
          updatedAt: saved.updatedAt,
          job: saved.project
        }
      };
    }
  },

  {
    name: 'apex_update_job_meta',
    description:
      'Update safe job metadata, workflow stage (validated via authority transition rules), schedule dates, or portal visibility settings. Rejects raw geometry blobs.',
    phase: 2,
    mode: 'write',
    requiredScope: 'write_jobs',
    allowedRoles: STAFF_ROLES,
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', minLength: 1, maxLength: 120 },
        expectedUpdatedAt: { type: 'string', minLength: 1, maxLength: 80 },
        title: { type: 'string', minLength: 2, maxLength: 160 },
        clientName: { type: 'string', minLength: 2, maxLength: 160 },
        siteAddress: { type: 'string', minLength: 4, maxLength: 250 },
        notes: { type: 'string', maxLength: 2000 },
        jobStage: { type: 'string', enum: ALLOWED_JOB_STAGES },
        enforceStrictSequence: { type: 'boolean' },
        status: { type: 'string', enum: ALLOWED_JOB_STATUSES },
        profile: { type: 'string', maxLength: 120 },
        material: { type: 'string', maxLength: 140 },
        colorName: { type: 'string', maxLength: 80 },
        windZone: {
          type: 'string',
          enum: ['Low', 'Medium', 'High', 'Very High', 'Extra High']
        },
        exposureZone: {
          type: 'string',
          enum: [
            'Zone B (Inland)',
            'Zone C (Medium)',
            'Zone D (Severe Marine)',
            'Zone E (Geothermal)'
          ]
        },
        deliveryDate: { type: 'string', maxLength: 40 },
        installStartDate: { type: 'string', maxLength: 40 },
        estimatedCompletionDate: { type: 'string', maxLength: 40 },
        targetCompletionDate: { type: 'string', maxLength: 40 },
        visibilitySettings: {
          type: 'object',
          properties: {
            photos: { type: 'boolean' },
            deliveryDate: { type: 'boolean' },
            installStartDate: { type: 'boolean' },
            estimatedCompletionDate: { type: 'boolean' },
            documents: { type: 'boolean' }
          },
          additionalProperties: false
        }
      },
      required: ['jobId'],
      additionalProperties: false
    },
    handler: async (args, ctx) => {
      const rec = await ctx.store.requireJob(
        String(args.jobId),
        typeof args.expectedUpdatedAt === 'string' ? args.expectedUpdatedAt : undefined
      );
      const current = rec.project;
      const warnings: string[] = [];

      let nextStage = current.jobStage || 'enquiry_measure';
      if (typeof args.jobStage === 'string' && args.jobStage !== nextStage) {
        assertMcpAuthority(ctx.actor, 'changeStage', 'Change job stages');
        const evalRes = evaluateStageTransition({
          fromStage: nextStage,
          toStage: args.jobStage as JobWorkflowStage,
          role: ctx.actor.role,
          enforceStrictSequence:
            typeof args.enforceStrictSequence === 'boolean'
              ? args.enforceStrictSequence
              : true
        });
        if (!evalRes.allowed) {
          throw new McpError(
            'validation',
            evalRes.reason || `Transition to stage "${args.jobStage}" is not permitted.`
          );
        }
        if (evalRes.warning) warnings.push(evalRes.warning);
        nextStage = args.jobStage as JobWorkflowStage;
      }

      const nextVisibility =
        args.visibilitySettings && typeof args.visibilitySettings === 'object'
          ? {
              photos: true,
              deliveryDate: true,
              installStartDate: true,
              estimatedCompletionDate: false,
              documents: true,
              ...(current.visibilitySettings || {}),
              ...(args.visibilitySettings as Record<string, boolean>)
            }
          : current.visibilitySettings;

      const coreChanged =
        (typeof args.title === 'string' && args.title.trim() !== current.title) ||
        (typeof args.clientName === 'string' && args.clientName.trim() !== current.clientName) ||
        (typeof args.siteAddress === 'string' &&
          args.siteAddress.trim() !== current.siteAddress) ||
        (typeof args.status === 'string' && args.status !== current.status) ||
        (typeof args.profile === 'string' && args.profile !== current.profile) ||
        (typeof args.material === 'string' && args.material !== current.material) ||
        (typeof args.colorName === 'string' && args.colorName.trim() !== current.colorName) ||
        (typeof args.windZone === 'string' && args.windZone !== current.windZone) ||
        (typeof args.exposureZone === 'string' && args.exposureZone !== current.exposureZone) ||
        (typeof args.deliveryDate === 'string' &&
          args.deliveryDate.trim() !== (current.deliveryDate || '')) ||
        (typeof args.installStartDate === 'string' &&
          args.installStartDate.trim() !== (current.installStartDate || '')) ||
        (typeof args.estimatedCompletionDate === 'string' &&
          args.estimatedCompletionDate.trim() !== (current.estimatedCompletionDate || '')) ||
        (typeof args.targetCompletionDate === 'string' &&
          args.targetCompletionDate.trim() !== (current.targetCompletionDate || '')) ||
        (typeof args.notes === 'string' && args.notes.trim().length > 0) ||
        (args.visibilitySettings && typeof args.visibilitySettings === 'object'
          ? Object.entries(args.visibilitySettings as Record<string, unknown>).some(
              ([key, value]) =>
                typeof value === 'boolean' &&
                (current.visibilitySettings as Record<string, unknown> | undefined)?.[key] !==
                  value
            )
          : false);

      if (coreChanged) {
        assertMcpAuthority(ctx.actor, 'createJobs', 'Create and edit jobs');
      }

      const updatedFeed =
        typeof args.notes === 'string' && args.notes.trim()
          ? [
              {
                id: `act-${Date.now()}`,
                entityId: current.id,
                entityType: 'project' as const,
                type: 'note' as const,
                title: 'MCP Metadata Update',
                details: args.notes.trim(),
                author: ctx.actor.actorName,
                timestamp: new Date().toISOString()
              },
              ...(current.activityFeed || [])
            ]
          : current.activityFeed;

      const nextProject: Project = {
        ...current,
        ...(typeof args.title === 'string' ? { title: args.title.trim() } : {}),
        ...(typeof args.clientName === 'string'
          ? { clientName: args.clientName.trim() }
          : {}),
        ...(typeof args.siteAddress === 'string'
          ? { siteAddress: args.siteAddress.trim() }
          : {}),
        jobStage: nextStage,
        ...(typeof args.status === 'string'
          ? { status: args.status as Project['status'] }
          : {}),
        ...(typeof args.profile === 'string'
          ? { profile: args.profile as RoofingProfile }
          : {}),
        ...(typeof args.material === 'string'
          ? { material: args.material as CoilMaterial }
          : {}),
        ...(typeof args.colorName === 'string' ? { colorName: args.colorName.trim() } : {}),
        ...(typeof args.windZone === 'string'
          ? { windZone: args.windZone as WindZone }
          : {}),
        ...(typeof args.exposureZone === 'string'
          ? { exposureZone: args.exposureZone as ExposureZone }
          : {}),
        ...(typeof args.deliveryDate === 'string'
          ? { deliveryDate: args.deliveryDate.trim() }
          : {}),
        ...(typeof args.installStartDate === 'string'
          ? { installStartDate: args.installStartDate.trim() }
          : {}),
        ...(typeof args.estimatedCompletionDate === 'string'
          ? { estimatedCompletionDate: args.estimatedCompletionDate.trim() }
          : {}),
        ...(typeof args.targetCompletionDate === 'string'
          ? { targetCompletionDate: args.targetCompletionDate.trim() }
          : {}),
        ...(nextVisibility ? { visibilitySettings: nextVisibility } : {}),
        ...(updatedFeed ? { activityFeed: updatedFeed } : {})
      };

      const saved = await ctx.store.saveJob({
        project: nextProject,
        expectedUpdatedAt: rec.updatedAt
      });

      return {
        targetJobId: saved.project.id,
        warnings,
        auditSummary: `Updated metadata on ${saved.project.projectNumber} (stage=${saved.project.jobStage})`,
        data: {
          jobId: saved.project.id,
          updatedAt: saved.updatedAt,
          stage: saved.project.jobStage,
          status: saved.project.status,
          visibilitySettings: saved.project.visibilitySettings ?? null
        }
      };
    }
  },

  {
    name: 'apex_pin_eave_height',
    description:
      'Set an explicit hard eave height pin (metres) on a roof edge, synchronize connected planes/vertices via eaveHeightSolver, recompute BOM/completeness, and return any conflicts.',
    phase: 2,
    mode: 'write',
    requiredScope: 'write_geometry',
    allowedRoles: STAFF_ROLES,
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', minLength: 1, maxLength: 120 },
        edgeId: { type: 'string', minLength: 1, maxLength: 120 },
        heightM: { type: 'number', minimum: 0.3, maximum: 25 },
        levelId: { type: 'string', minLength: 1, maxLength: 120 },
        expectedUpdatedAt: { type: 'string', minLength: 1, maxLength: 80 }
      },
      required: ['jobId', 'edgeId', 'heightM'],
      additionalProperties: false
    },
    handler: async (args, ctx) => {
      const rec = await ctx.store.requireJob(
        String(args.jobId),
        typeof args.expectedUpdatedAt === 'string' ? args.expectedUpdatedAt : undefined
      );
      const snap = rec.project.roofPlanModel as ExactRoofModelSnapshot | undefined;
      if (!snap) {
        throw new McpError('validation', `Job "${rec.project.id}" has no roofPlanModel.`);
      }

      const levels = extractLevelsFromSnapshot(snap);
      const edgeId = String(args.edgeId).trim();
      const targetLevel = args.levelId
        ? levels.find((l) => l.id === String(args.levelId).trim())
        : levels.find((l) => getAllOutlineEdges(l.outline).some((e) => e.id === edgeId));

      if (!targetLevel) {
        throw new McpError(
          'not_found',
          `Edge "${edgeId}" was not found on any roof level of job "${rec.project.id}".`
        );
      }
      const targetEdge = getAllOutlineEdges(targetLevel.outline).find((e) => e.id === edgeId);
      if (!targetEdge) {
        throw new McpError(
          'not_found',
          `Edge "${edgeId}" was not found on level "${targetLevel.id}".`
        );
      }

      const updatedOutline = pinEdgeEaveHeight(
        targetLevel.outline,
        edgeId,
        Number(args.heightM)
      );
      const nextLevels = levels.map((l) =>
        l.id === targetLevel.id ? { ...l, outline: updatedOutline } : l
      );

      const recomputed = recomputeJobGeometryState({
        project: rec.project,
        snapshot: {
          ...snap,
          levels: nextLevels
        },
        actorName: ctx.actor.actorName
      });

      const saved = await ctx.store.saveJob({
        project: recomputed.project,
        expectedUpdatedAt: rec.updatedAt
      });

      const planesUpdated = recomputed.planes.filter(
        (p) => (p.levelId || 'level-1') === targetLevel.id
      ).length;

      return {
        targetJobId: saved.project.id,
        warnings: recomputed.warnings,
        conflicts: recomputed.conflicts,
        auditSummary: `Pinned eave edge ${edgeId} on ${targetLevel.code} to ${Number(args.heightM).toFixed(2)} m (${recomputed.conflicts.length} conflict(s))`,
        data: {
          jobId: saved.project.id,
          updatedAt: saved.updatedAt,
          levelId: targetLevel.id,
          edgeId,
          pinnedHeightM: +Number(args.heightM).toFixed(3),
          planesUpdated,
          planes: recomputed.planes.map((p) => ({
            id: p.id,
            code: p.code,
            pitchDeg: p.pitchDeg,
            eaveEdgeId: p.eaveEdgeId,
            eaveHeightM: p.eaveHeightM ?? null
          })),
          conflicts: recomputed.conflicts,
          flashingConflicts: recomputed.flashingConflicts,
          pitchConflicts: recomputed.pitchConflicts,
          staleFlashingUpdatesCount: recomputed.staleFlashingReport.staleItems.length,
          completenessSummary: summarizeCompleteness(recomputed.completenessReport)
        }
      };
    }
  },

  {
    name: 'apex_set_plane_pitch',
    description:
      'Update a roof plane pitch (degrees), check NZMRM minimum pitch rules, propagate geometry + eave constraints, and recompute flashings/BOM/completeness.',
    phase: 2,
    mode: 'write',
    requiredScope: 'write_geometry',
    allowedRoles: STAFF_ROLES,
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', minLength: 1, maxLength: 120 },
        planeId: { type: 'string', minLength: 1, maxLength: 120 },
        pitchDeg: { type: 'number', minimum: 1, maximum: 65 },
        expectedUpdatedAt: { type: 'string', minLength: 1, maxLength: 80 }
      },
      required: ['jobId', 'planeId', 'pitchDeg'],
      additionalProperties: false
    },
    handler: async (args, ctx) => {
      const rec = await ctx.store.requireJob(
        String(args.jobId),
        typeof args.expectedUpdatedAt === 'string' ? args.expectedUpdatedAt : undefined
      );
      const snap = rec.project.roofPlanModel as ExactRoofModelSnapshot | undefined;
      if (!snap) {
        throw new McpError('validation', `Job "${rec.project.id}" has no roofPlanModel.`);
      }

      const levels = extractLevelsFromSnapshot(snap);
      const planes = snap.planes || [];
      const planeId = String(args.planeId).trim();
      const targetPlane = planes.find((p) => p.id === planeId);
      if (!targetPlane) {
        throw new McpError(
          'not_found',
          `Roof plane "${planeId}" was not found on job "${rec.project.id}".`
        );
      }

      const beforeHeights = new Map(planes.map((p) => [p.id, p.eaveHeightM ?? null]));
      const nextPitch = Number(args.pitchDeg);

      const basePipe = createRoofPipelineState({
        levels,
        planes,
        dirty: { skeleton: false, faces: false, layout: false, bom: true }
      });

      const batchRes = updatePlanesBatchViaPipeline(basePipe, {
        planeIds: [planeId],
        pitchDeg: nextPitch
      });

      const recomputed = recomputeJobGeometryState({
        project: rec.project,
        snapshot: {
          ...snap,
          levels: batchRes.levels,
          planes: batchRes.planes
        },
        actorName: ctx.actor.actorName
      });

      const compliance = evaluateRoofCompliance({
        profileName: rec.project.profile,
        materialName: rec.project.material,
        windZone: rec.project.windZone,
        exposureZone: rec.project.exposureZone,
        pitchDeg: nextPitch
      });
      const warnings = [...recomputed.warnings];
      if (compliance.pitchConflict && !warnings.includes(compliance.pitchMessage)) {
        warnings.push(compliance.pitchMessage);
      }
      if (batchRes.areaSanity && !batchRes.areaSanity.ok && batchRes.areaSanity.warning && !warnings.includes(batchRes.areaSanity.warning)) {
        warnings.push(batchRes.areaSanity.warning);
      }

      const dependentHeightChanges = recomputed.planes
        .filter((p) => beforeHeights.get(p.id) !== (p.eaveHeightM ?? null))
        .map((p) => ({
          planeId: p.id,
          code: p.code,
          previousEaveHeightM: beforeHeights.get(p.id) ?? null,
          newEaveHeightM: p.eaveHeightM ?? null
        }));

      const saved = await ctx.store.saveJob({
        project: recomputed.project,
        expectedUpdatedAt: rec.updatedAt
      });

      const updatedPlane = recomputed.planes.find((p) => p.id === planeId)!;

      return {
        targetJobId: saved.project.id,
        warnings,
        conflicts: recomputed.conflicts,
        auditSummary: `Set plane ${updatedPlane.code} (${planeId}) pitch to ${nextPitch.toFixed(1)} °`,
        data: {
          jobId: saved.project.id,
          updatedAt: saved.updatedAt,
          planeId,
          pitchDeg: updatedPlane.pitchDeg,
          updatedPlane: {
            id: updatedPlane.id,
            code: updatedPlane.code,
            name: updatedPlane.name,
            pitchDeg: updatedPlane.pitchDeg,
            area: updatedPlane.area ?? 0,
            slopeLength: updatedPlane.slopeLength ?? 0,
            eaveHeightM: updatedPlane.eaveHeightM ?? null
          },
          dependentHeightChanges,
          roofAreaM2: recomputed.project.roofAreaM2,
          conflicts: recomputed.conflicts,
          flashingConflicts: recomputed.flashingConflicts,
          pitchConflicts: recomputed.pitchConflicts,
          completenessSummary: summarizeCompleteness(recomputed.completenessReport)
        }
      };
    }
  },

  {
    name: 'apex_clear_eave_pin',
    description:
      'Clear an explicit eave height pin on a roof edge and restore pitch/level-driven solving for affected unpinned planes.',
    phase: 2,
    mode: 'write',
    requiredScope: 'write_geometry',
    allowedRoles: STAFF_ROLES,
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', minLength: 1, maxLength: 120 },
        edgeId: { type: 'string', minLength: 1, maxLength: 120 },
        levelId: { type: 'string', minLength: 1, maxLength: 120 },
        resetUnpinnedToDefault: { type: 'boolean' },
        expectedUpdatedAt: { type: 'string', minLength: 1, maxLength: 80 }
      },
      required: ['jobId', 'edgeId'],
      additionalProperties: false
    },
    handler: async (args, ctx) => {
      const rec = await ctx.store.requireJob(
        String(args.jobId),
        typeof args.expectedUpdatedAt === 'string' ? args.expectedUpdatedAt : undefined
      );
      const snap = rec.project.roofPlanModel as ExactRoofModelSnapshot | undefined;
      if (!snap) {
        throw new McpError('validation', `Job "${rec.project.id}" has no roofPlanModel.`);
      }

      const levels = extractLevelsFromSnapshot(snap);
      const edgeId = String(args.edgeId).trim();
      const targetLevel = args.levelId
        ? levels.find((l) => l.id === String(args.levelId).trim())
        : levels.find((l) => getAllOutlineEdges(l.outline).some((e) => e.id === edgeId));

      if (!targetLevel) {
        throw new McpError(
          'not_found',
          `Edge "${edgeId}" was not found on job "${rec.project.id}".`
        );
      }
      if (!getAllOutlineEdges(targetLevel.outline).some((e) => e.id === edgeId)) {
        throw new McpError(
          'not_found',
          `Edge "${edgeId}" was not found on level "${targetLevel.id}".`
        );
      }

      const clearedOutline = clearEdgeEaveHeightPin(targetLevel.outline, edgeId);
      const nextLevels = levels.map((l) =>
        l.id === targetLevel.id ? { ...l, outline: clearedOutline } : l
      );

      const resetUnpinnedToDefault =
        typeof args.resetUnpinnedToDefault === 'boolean'
          ? args.resetUnpinnedToDefault
          : true;

      const recomputed = recomputeJobGeometryState({
        project: rec.project,
        snapshot: {
          ...snap,
          levels: nextLevels
        },
        resetUnpinnedToLevelDefault: resetUnpinnedToDefault,
        actorName: ctx.actor.actorName
      });

      const saved = await ctx.store.saveJob({
        project: recomputed.project,
        expectedUpdatedAt: rec.updatedAt
      });

      const planesUpdated = recomputed.planes.filter(
        (p) => (p.levelId || 'level-1') === targetLevel.id
      ).length;

      return {
        targetJobId: saved.project.id,
        warnings: recomputed.warnings,
        conflicts: recomputed.conflicts,
        auditSummary: `Cleared eave height pin on edge ${edgeId} (${targetLevel.code})`,
        data: {
          jobId: saved.project.id,
          updatedAt: saved.updatedAt,
          levelId: targetLevel.id,
          edgeId,
          resetUnpinnedToDefault,
          planesUpdated,
          planes: recomputed.planes.map((p) => ({
            id: p.id,
            code: p.code,
            pitchDeg: p.pitchDeg,
            eaveEdgeId: p.eaveEdgeId,
            eaveHeightM: p.eaveHeightM ?? null
          })),
          conflicts: recomputed.conflicts,
          flashingConflicts: recomputed.flashingConflicts,
          pitchConflicts: recomputed.pitchConflicts,
          completenessSummary: summarizeCompleteness(recomputed.completenessReport)
        }
      };
    }
  },

  {
    name: 'apex_recompute_geometry',
    description:
      'Run full dependent geometry refresh: eave constraints, plane heights, assignable lines, stale flashing sync, wall plan sync, layout, BOM, OrderPack, and completeness.',
    phase: 2,
    mode: 'write',
    requiredScope: 'write_geometry',
    allowedRoles: STAFF_ROLES,
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', minLength: 1, maxLength: 120 },
        sheetOrderMode: { type: 'string', enum: ['practical', 'optimized'] },
        resetUnpinnedToDefault: { type: 'boolean' },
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
      if (!rec.project.roofPlanModel) {
        throw new McpError('validation', `Job "${rec.project.id}" has no roofPlanModel.`);
      }

      const recomputed = recomputeJobGeometryState({
        project: rec.project,
        sheetOrderMode:
          typeof args.sheetOrderMode === 'string'
            ? (args.sheetOrderMode as SheetOrderMode)
            : undefined,
        resetUnpinnedToLevelDefault:
          typeof args.resetUnpinnedToDefault === 'boolean'
            ? args.resetUnpinnedToDefault
            : false,
        actorName: ctx.actor.actorName
      });

      const saved = await ctx.store.saveJob({
        project: recomputed.project,
        expectedUpdatedAt: rec.updatedAt
      });

      return {
        targetJobId: saved.project.id,
        warnings: recomputed.warnings,
        conflicts: recomputed.conflicts,
        auditSummary: `Recomputed geometry & BOM for ${saved.project.projectNumber} (${recomputed.planes.length} planes, ${recomputed.conflicts.length} conflicts)`,
        data: {
          jobId: saved.project.id,
          updatedAt: saved.updatedAt,
          roofAreaM2: saved.project.roofAreaM2,
          levelsCount: recomputed.levels.length,
          planesCount: recomputed.planes.length,
          staleFlashingUpdatesCount: recomputed.staleFlashingReport.staleItems.length,
          orphanFlashingsRemovedCount: recomputed.staleFlashingReport.orphanAssignments.length,
          conflicts: recomputed.conflicts,
          flashingConflicts: recomputed.flashingConflicts,
          pitchConflicts: recomputed.pitchConflicts,
          takeoffSummary: {
            totalSheetsCount: recomputed.bom.totalSheetsCount,
            totalOrderedLm: recomputed.bom.totalOrderedLm,
            wastePercent: recomputed.bom.wastePercent,
            totalFlashingSticks: recomputed.bom.totalFlashingSticks,
            totalFlashingLm: recomputed.bom.totalFlashingLm
          },
          completenessSummary: summarizeCompleteness(recomputed.completenessReport)
        }
      };
    }
  },

  {
    name: 'apex_assign_flashing',
    description:
      'Assign or override a flashing profile on an assignable roof line or outline edge, updating stick quantities, BOM, and completeness.',
    phase: 2,
    mode: 'write',
    requiredScope: 'write_geometry',
    allowedRoles: STAFF_ROLES,
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', minLength: 1, maxLength: 120 },
        lineId: { type: 'string', minLength: 1, maxLength: 120 },
        edgeId: { type: 'string', minLength: 1, maxLength: 120 },
        flashingType: { type: 'string', enum: ALLOWED_FLASHING_KINDS },
        profileId: { type: 'string', minLength: 1, maxLength: 120 },
        lengthOverrideM: { type: 'number', minimum: 0.1, maximum: 500 },
        pieceLengthLm: { type: 'number', minimum: 0.6, maximum: 12 },
        notes: { type: 'string', maxLength: 500 },
        expectedUpdatedAt: { type: 'string', minLength: 1, maxLength: 80 }
      },
      required: ['jobId'],
      additionalProperties: false
    },
    handler: async (args, ctx) => {
      const targetKey =
        (typeof args.lineId === 'string' && args.lineId.trim()) ||
        (typeof args.edgeId === 'string' && args.edgeId.trim()) ||
        '';
      if (!targetKey) {
        throw new McpError('validation', 'Either lineId or edgeId must be provided.');
      }

      const rec = await ctx.store.requireJob(
        String(args.jobId),
        typeof args.expectedUpdatedAt === 'string' ? args.expectedUpdatedAt : undefined
      );
      const snap = rec.project.roofPlanModel as ExactRoofModelSnapshot | undefined;
      if (!snap) {
        throw new McpError('validation', `Job "${rec.project.id}" has no roofPlanModel.`);
      }

      const levels = extractLevelsFromSnapshot(snap);
      const planes = snap.planes || [];
      const assignableLines = getAssignableRoofLinesMultiLevel(
        levels,
        planes,
        snap.assets || [],
        snap.pitchBreaks || []
      );

      const line = assignableLines.find((l) => l.lineId === targetKey);
      if (!line) {
        throw new McpError(
          'not_found',
          `Assignable roof line / edge "${targetKey}" was not found on job "${rec.project.id}".`
        );
      }

      const effectiveKind: RoofLineFlashingKind =
        typeof args.flashingType === 'string'
          ? (args.flashingType as RoofLineFlashingKind)
          : line.flashingKind;

      const libraryProfiles: FlashingProfile[] = [
        ...(rec.project.flashingProfiles || []),
        ...DEFAULT_ARCHITECTURAL_PROFILES
      ];

      let chosenProfile: FlashingProfile | null = null;
      if (typeof args.profileId === 'string' && args.profileId.trim()) {
        chosenProfile =
          libraryProfiles.find((p) => p.id === String(args.profileId).trim()) ?? null;
        if (!chosenProfile) {
          throw new McpError(
            'not_found',
            `Flashing profile "${args.profileId}" was not found in job or default library.`
          );
        }
      }

      const ruleSet = snap.appliedRulesSnapshot || loadFlashingRuleSet();
      const recommendation = recommendFlashingForRoofLine(
        { ...line, flashingKind: effectiveKind },
        {
          roofProfileFamily:
            snap.roofProfileFamily || normalizeProfileFamily(rec.project.profile),
          windZone: snap.windZoneCode || normalizeWindZoneCode(rec.project.windZone),
          ventedRidge: snap.ventedRidge || 'none'
        },
        ruleSet.rules,
        libraryProfiles
      );

      const profile = chosenProfile || recommendation.profile || libraryProfiles[0];
      const specs = profile
        ? extractAssignmentFlashingSpecs(profile, effectiveKind)
        : {
            productCode: resolveFlashingProductCode({ flashingKind: effectiveKind }),
            developedBlankWidthMm: 350,
            girthTier: '301-450mm',
            bendCount: 3,
            keyAnglesDeg: [45, 45],
            hasHemCrush: false
          };

      const effectiveRunM =
        typeof args.lengthOverrideM === 'number'
          ? Number(args.lengthOverrideM)
          : line.trueSlopeLengthM;

      const preferredStickMm =
        typeof args.pieceLengthLm === 'number'
          ? Math.round(args.pieceLengthLm * 1000)
          : Math.round((line.recommendedPieceLengthM || 2.4) * 1000);

      const stickPlan = computeRuleStickPlan(effectiveRunM, {
        preferredStickMm,
        maxStickMm: Math.max(3000, preferredStickMm),
        joinAllowanceMm: 150,
        endAllowanceMm: 30
      });

      const pieceLengthLm =
        typeof args.pieceLengthLm === 'number'
          ? +Number(args.pieceLengthLm).toFixed(2)
          : stickPlan.pieceLengthLm;
      const pieceLengthMm = Math.round(pieceLengthLm * 1000);

      const existingAssignments = snap.flashingAssignments || [];
      const existing = existingAssignments.find((a) => a.lineId === line.lineId);
      const avgPitchDeg =
        line.pitchesDeg.length > 0
          ? +(line.pitchesDeg.reduce((s, p) => s + p, 0) / line.pitchesDeg.length).toFixed(1)
          : undefined;

      const assignment: RoofFlashingAssignment = {
        id: existing?.id || `assign-mcp-${line.lineId}`,
        lineId: line.lineId,
        lineLabel: line.label,
        flashingKind: effectiveKind,
        profileId: profile?.id || 'preset-apron-kick',
        profileName: profile?.name || effectiveKind,
        productCode: specs.productCode,
        developedBlankWidthMm: specs.developedBlankWidthMm,
        girthTier: specs.girthTier,
        bendCount: specs.bendCount,
        keyAnglesDeg: specs.keyAnglesDeg,
        hasHemCrush: specs.hasHemCrush,
        material: rec.project.material,
        colorName: rec.project.colorName,
        planLengthM: line.planLengthM,
        trueSlopeLengthM: +effectiveRunM.toFixed(2),
        pieceLengthLm,
        pieceLengthMm,
        quantity: stickPlan.quantity,
        totalLinearMetres: stickPlan.totalLinearMetres,
        ...(typeof avgPitchDeg === 'number' ? { pitchDeg: avgPitchDeg } : {}),
        ...(typeof line.eaveHeightM === 'number'
          ? { eaveHeightM: +line.eaveHeightM.toFixed(2) }
          : {}),
        notes:
          typeof args.notes === 'string' && args.notes.trim()
            ? args.notes.trim()
            : recommendation.shopNotes,
        assignedAt: new Date().toISOString(),
        source: 'user'
      };

      const nextAssignments = existing
        ? existingAssignments.map((a) => (a.lineId === line.lineId ? assignment : a))
        : [...existingAssignments, assignment];

      const recomputed = recomputeJobGeometryState({
        project: rec.project,
        snapshot: {
          ...snap,
          flashingAssignments: nextAssignments,
          flashingConflicts: (snap.flashingConflicts || []).filter(
            (fc) => fc.lineId !== line.lineId
          )
        },
        actorName: ctx.actor.actorName
      });

      const saved = await ctx.store.saveJob({
        project: recomputed.project,
        expectedUpdatedAt: rec.updatedAt
      });

      const finalAssignment =
        recomputed.snapshot.flashingAssignments.find((a) => a.lineId === line.lineId) ||
        assignment;

      return {
        targetJobId: saved.project.id,
        warnings: recomputed.warnings,
        conflicts: recomputed.conflicts,
        auditSummary: `Assigned ${finalAssignment.productCode || finalAssignment.profileName} to ${line.lineId} (${finalAssignment.quantity} x ${finalAssignment.pieceLengthLm} m)`,
        data: {
          jobId: saved.project.id,
          updatedAt: saved.updatedAt,
          assignment: finalAssignment,
          flashingConflicts: recomputed.flashingConflicts,
          flashingTotals: {
            totalFlashingSticks: recomputed.bom.totalFlashingSticks,
            totalFlashingLm: recomputed.bom.totalFlashingLm,
            unassignedLinesCount: recomputed.bom.unassignedLinesCount
          },
          completenessSummary: summarizeCompleteness(recomputed.completenessReport)
        }
      };
    }
  },

  {
    name: 'apex_create_quote_version',
    description:
      'Create an immutable next version (v+1) of an open quote using quoteVersioning and mark the prior version superseded. Never overwrites accepted quotes.',
    phase: 2,
    mode: 'write',
    requiredScope: 'write_quotes',
    allowedRoles: ['admin', 'pm', 'estimator'],
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', minLength: 1, maxLength: 120 },
        quoteId: { type: 'string', minLength: 1, maxLength: 120 },
        reason: { type: 'string', minLength: 3, maxLength: 500 },
        profile: { type: 'string', maxLength: 120 },
        material: { type: 'string', maxLength: 140 },
        colorName: { type: 'string', maxLength: 80 },
        expectedVersion: { type: 'integer', minimum: 1 },
        expectedUpdatedAt: { type: 'string', minLength: 1, maxLength: 80 }
      },
      required: ['reason'],
      additionalProperties: false
    },
    handler: async (args, ctx) => {
      const quoteId = typeof args.quoteId === 'string' ? args.quoteId.trim() : '';
      const jobId = typeof args.jobId === 'string' ? args.jobId.trim() : '';
      if (!quoteId && !jobId) {
        throw new McpError('validation', 'Either quoteId or jobId must be provided.');
      }

      const prevRec = quoteId
        ? await ctx.store.getQuoteById(quoteId)
        : await ctx.store.getActiveQuoteForJob(jobId);

      if (!prevRec) {
        throw new McpError(
          'not_found',
          quoteId
            ? `Quote "${quoteId}" was not found.`
            : `No quote found for job "${jobId}".`
        );
      }

      const prev = prevRec.quote;
      if (
        typeof args.expectedVersion === 'number' &&
        (prev.version || 1) !== args.expectedVersion
      ) {
        throw new McpError(
          'conflict',
          `Quote version conflict: expected v${args.expectedVersion}, current is v${prev.version || 1}.`
        );
      }
      if (
        typeof args.expectedUpdatedAt === 'string' &&
        args.expectedUpdatedAt !== prevRec.updatedAt
      ) {
        throw new McpError(
          'conflict',
          `Quote timestamp conflict: expected "${args.expectedUpdatedAt}", current is "${prevRec.updatedAt}".`
        );
      }

      if (prev.status === 'accepted' || prev.isLocked || prev.status === 'superseded') {
        throw new McpError(
          'conflict',
          prev.status === 'accepted'
            ? `Quote "${prev.quoteNumber}" is accepted and legally locked; cannot supersede an accepted quote.`
            : `Quote "${prev.quoteNumber}" is locked or already superseded.`
        );
      }

      const linkedJob = prev.projectId ? await ctx.store.getJob(prev.projectId) : null;
      const changes: Partial<Quote> = {
        ...(typeof args.profile === 'string'
          ? { profile: args.profile as RoofingProfile }
          : {}),
        ...(typeof args.material === 'string'
          ? { material: args.material as CoilMaterial }
          : {}),
        ...(typeof args.colorName === 'string'
          ? { colorName: args.colorName.trim() }
          : {}),
        ...(linkedJob
          ? {
              roofAreaM2: linkedJob.project.roofAreaM2 || prev.roofAreaM2,
              roofPlanModel: linkedJob.project.roofPlanModel ?? prev.roofPlanModel
            }
          : {})
      };

      const { newQuote, updatedPreviousQuote } = createNewQuoteVersion(
        prev,
        String(args.reason).trim(),
        `${ctx.actor.actorName} (${ctx.actor.role})`,
        changes
      );

      await ctx.store.saveQuote({ quote: updatedPreviousQuote });
      const savedNew = await ctx.store.saveQuote({ quote: newQuote });

      return {
        targetJobId: prev.projectId,
        auditSummary: `Created quote ${savedNew.quote.quoteNumber} (v${savedNew.quote.version}) superseding ${updatedPreviousQuote.quoteNumber}`,
        data: {
          previousQuoteId: updatedPreviousQuote.id,
          previousStatus: updatedPreviousQuote.status,
          newQuote: {
            id: savedNew.quote.id,
            projectId: savedNew.quote.projectId ?? null,
            quoteNumber: savedNew.quote.quoteNumber,
            version: savedNew.quote.version ?? 1,
            status: savedNew.quote.status,
            totalNZD: savedNew.quote.totalNZD,
            validUntil: savedNew.quote.validUntil ?? savedNew.quote.expiresAt,
            updatedAt: savedNew.updatedAt
          }
        }
      };
    }
  },

  {
    name: 'apex_set_quote_status',
    description:
      'Transition an open quote status (draft, sent, declined, cancelled). Client acceptance cannot be performed by staff tools and locked/accepted/superseded quotes cannot be mutated.',
    phase: 2,
    mode: 'write',
    requiredScope: 'write_quotes',
    allowedRoles: ['admin', 'pm', 'estimator'],
    inputSchema: {
      type: 'object',
      properties: {
        quoteId: { type: 'string', minLength: 1, maxLength: 120 },
        jobId: { type: 'string', minLength: 1, maxLength: 120 },
        status: { type: 'string', enum: ['draft', 'sent', 'declined', 'cancelled'] },
        reason: { type: 'string', maxLength: 500 },
        expectedVersion: { type: 'integer', minimum: 1 },
        expectedUpdatedAt: { type: 'string', minLength: 1, maxLength: 80 }
      },
      required: ['status'],
      additionalProperties: false
    },
    handler: async (args, ctx) => {
      const quoteId = typeof args.quoteId === 'string' ? args.quoteId.trim() : '';
      const jobId = typeof args.jobId === 'string' ? args.jobId.trim() : '';
      if (!quoteId && !jobId) {
        throw new McpError('validation', 'Either quoteId or jobId must be provided.');
      }

      const rec = quoteId
        ? await ctx.store.getQuoteById(quoteId)
        : await ctx.store.getActiveQuoteForJob(jobId);

      if (!rec) {
        throw new McpError(
          'not_found',
          quoteId
            ? `Quote "${quoteId}" was not found.`
            : `No quote found for job "${jobId}".`
        );
      }

      const q = rec.quote;
      if (
        typeof args.expectedVersion === 'number' &&
        (q.version || 1) !== args.expectedVersion
      ) {
        throw new McpError(
          'conflict',
          `Quote version conflict: expected v${args.expectedVersion}, current is v${q.version || 1}.`
        );
      }
      if (
        typeof args.expectedUpdatedAt === 'string' &&
        args.expectedUpdatedAt !== rec.updatedAt
      ) {
        throw new McpError(
          'conflict',
          `Quote timestamp conflict: expected "${args.expectedUpdatedAt}", current is "${rec.updatedAt}".`
        );
      }

      if (q.status === 'accepted' || q.status === 'superseded' || q.isLocked) {
        throw new McpError(
          'conflict',
          `Quote "${q.quoteNumber}" is "${q.status}" and locked; status cannot be changed via MCP.`
        );
      }

      const targetStatus = args.status as 'draft' | 'sent' | 'declined' | 'cancelled';
      const nowIso = new Date().toISOString();
      const auditAction: QuoteAuditEntry['action'] =
        targetStatus === 'declined'
          ? 'declined'
          : targetStatus === 'sent'
          ? 'sent'
          : 'manual_override';

      const auditEntry: QuoteAuditEntry = {
        id: `aud-${Date.now()}`,
        timestamp: nowIso,
        action: auditAction,
        actor: `${ctx.actor.actorName} (${ctx.actor.role})`,
        actorType: 'staff',
        details: `Status changed ${q.status} -> ${targetStatus}${typeof args.reason === 'string' && args.reason.trim() ? `: ${args.reason.trim()}` : ''}`,
        versionNumber: q.version || 1
      };

      const nextQuote: Quote = {
        ...q,
        status: targetStatus,
        ...(targetStatus === 'declined' && typeof args.reason === 'string'
          ? { declinedReason: args.reason.trim() }
          : {}),
        auditTrail: [auditEntry, ...(q.auditTrail || [])]
      };

      const saved = await ctx.store.saveQuote({
        quote: nextQuote,
        expectedVersion: q.version || 1,
        expectedUpdatedAt: rec.updatedAt
      });

      return {
        targetJobId: q.projectId,
        auditSummary: `Updated quote ${saved.quote.quoteNumber} status -> ${targetStatus}`,
        data: {
          quoteId: saved.quote.id,
          quoteNumber: saved.quote.quoteNumber,
          version: saved.quote.version ?? 1,
          status: saved.quote.status,
          effectiveStatus: getEffectiveQuoteStatus(saved.quote),
          isLocked: Boolean(saved.quote.isLocked),
          updatedAt: saved.updatedAt
        }
      };
    }
  }
];
