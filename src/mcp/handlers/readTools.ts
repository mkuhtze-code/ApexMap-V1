import type { Quote } from '../../types/crm';
import type { ExactRoofModelSnapshot, SheetOrderMode } from '../../types/exactRoofing';
import { solveMultiLevelEaveHeightConstraints } from '../../utils/eaveHeightSolver';
import {
  getAllOutlineEdges,
  getAssignableRoofLinesMultiLevel
} from '../../utils/exactRoofingEngine';
import { detectStaleFlashingAssignments } from '../../utils/flashingRules';
import { getEffectiveQuoteStatus } from '../../utils/quoteVersioning';
import { DEFAULT_ARCHITECTURAL_PROFILES } from '../../utils/sheetMetalGeometry';
import { evaluateTakeoffCompleteness } from '../../utils/takeoffCompleteness';
import { extractLevelsFromSnapshot, recomputeJobGeometryState } from '../recompute';
import {
  actorHasScopedJobs,
  canMcpActorSeeProject
} from '../authority';
import { McpError, STAFF_ROLES, type McpToolDefinition } from '../types';

function summarizeQuoteForStaff(q: Quote, updatedAt: string) {
  return {
    id: q.id,
    projectId: q.projectId ?? null,
    quoteNumber: q.quoteNumber,
    baseQuoteNumber: q.baseQuoteNumber ?? null,
    title: q.title ?? null,
    status: q.status,
    effectiveStatus: getEffectiveQuoteStatus(q),
    version: q.version ?? 1,
    versionLabel: q.versionLabel ?? null,
    revision: q.revision ?? null,
    isLocked: Boolean(q.isLocked),
    issueDate: q.issueDate ?? q.createdAt,
    validUntil: q.validUntil ?? q.expiresAt,
    profile: q.profile,
    material: q.material,
    colorName: q.colorName,
    roofAreaM2: q.roofAreaM2,
    subtotalNZD: q.subtotalNZD,
    gstNZD: q.gstNZD,
    totalNZD: q.totalNZD,
    costTotalNZD: q.costTotalNZD ?? null,
    markupPercent: q.markupPercent,
    marginPercent: q.marginPercent,
    supersedesId: q.supersedesId ?? null,
    supersededById: q.supersededById ?? null,
    supersededReason: q.supersededReason ?? null,
    acceptedBy: q.acceptedBy ?? null,
    auditCount: q.auditTrail?.length ?? 0,
    updatedAt
  };
}

export const PHASE1_READ_TOOLS: McpToolDefinition<any, any>[] = [
  {
    name: 'apex_list_jobs',
    description:
      'List roofing jobs with optional filters for status, workflow stage, client, address, or search text.',
    phase: 1,
    mode: 'read',
    requiredScope: 'read_jobs',
    allowedRoles: STAFF_ROLES,
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', maxLength: 60 },
        stage: { type: 'string', maxLength: 60 },
        text: { type: 'string', maxLength: 150 },
        client: { type: 'string', maxLength: 150 },
        address: { type: 'string', maxLength: 200 },
        limit: { type: 'integer', minimum: 1, maximum: 200 }
      },
      additionalProperties: false
    },
    handler: async (args, ctx) => {
      const records = (await ctx.store.listJobs()).filter(({ project }) =>
        canMcpActorSeeProject(ctx.actor, project)
      );
      const statusFilter = typeof args.status === 'string' ? args.status.trim().toLowerCase() : '';
      const stageFilter = typeof args.stage === 'string' ? args.stage.trim().toLowerCase() : '';
      const textFilter = typeof args.text === 'string' ? args.text.trim().toLowerCase() : '';
      const clientFilter = typeof args.client === 'string' ? args.client.trim().toLowerCase() : '';
      const addressFilter = typeof args.address === 'string' ? args.address.trim().toLowerCase() : '';
      const limit = typeof args.limit === 'number' ? args.limit : 100;

      const filtered = records.filter(({ project }) => {
        if (statusFilter && (project.status || '').toLowerCase() !== statusFilter) return false;
        if (stageFilter && (project.jobStage || '').toLowerCase() !== stageFilter) return false;
        if (
          clientFilter &&
          !(project.clientName || '').toLowerCase().includes(clientFilter)
        ) {
          return false;
        }
        if (
          addressFilter &&
          !(project.siteAddress || '').toLowerCase().includes(addressFilter)
        ) {
          return false;
        }
        if (textFilter) {
          const haystack = [
            project.projectNumber,
            project.title,
            project.clientName,
            project.siteAddress,
            project.region,
            project.profile
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(textFilter)) return false;
        }
        return true;
      });

      const items = filtered.slice(0, limit).map(({ project, updatedAt }) => ({
        id: project.id,
        projectNumber: project.projectNumber,
        title: project.title,
        siteAddress: project.siteAddress,
        client: project.clientName,
        stage: project.jobStage || 'enquiry_measure',
        status: project.status,
        roofAreaM2: project.roofAreaM2,
        updatedAt
      }));

      return {
        data: {
          totalMatched: filtered.length,
          jobs: items
        }
      };
    }
  },

  {
    name: 'apex_get_job',
    description:
      'Retrieve full operational job metadata, stage, specification metrics, active quote summary, and roof model summary.',
    phase: 1,
    mode: 'read',
    requiredScope: 'read_jobs',
    allowedRoles: STAFF_ROLES,
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', minLength: 1, maxLength: 120 }
      },
      required: ['jobId'],
      additionalProperties: false
    },
    handler: async (args, ctx) => {
      const rec = await ctx.store.requireJob(String(args.jobId));
      const { project, updatedAt } = rec;
      const snap = project.roofPlanModel as ExactRoofModelSnapshot | undefined;
      const levels = extractLevelsFromSnapshot(snap);
      const planes = snap?.planes || [];
      const eaveConflicts =
        levels.length > 0 ? solveMultiLevelEaveHeightConstraints(levels, planes).conflicts : [];

      const activeQuote = await ctx.store.getActiveQuoteForJob(project.id);

      return {
        conflicts: eaveConflicts,
        data: {
          job: {
            id: project.id,
            projectNumber: project.projectNumber,
            title: project.title,
            clientName: project.clientName,
            clientEmail: project.clientEmail,
            clientPhone: project.clientPhone ?? null,
            architect: project.architect,
            headContractor: project.headContractor,
            siteAddress: project.siteAddress,
            region: project.region,
            stage: project.jobStage || 'enquiry_measure',
            status: project.status,
            roofAreaM2: project.roofAreaM2,
            roofPitchDegrees: project.roofPitchDegrees ?? planes[0]?.pitchDeg ?? null,
            profile: project.profile,
            material: project.material,
            colorName: project.colorName,
            windZone: project.windZone,
            exposureZone: project.exposureZone,
            contractValueNZD: project.contractValueNZD,
            startDate: project.startDate,
            targetCompletionDate: project.targetCompletionDate,
            deliveryDate: project.deliveryDate ?? null,
            installStartDate: project.installStartDate ?? null,
            estimatedCompletionDate: project.estimatedCompletionDate ?? null,
            ps3Status: project.ps3Status,
            visibilitySettings: project.visibilitySettings ?? null,
            updatedAt
          },
          flags: {
            hasModel: Boolean(snap && (levels.length > 0 || planes.length > 0)),
            measureLocked: Boolean(snap?.measureLocked),
            clientAccountActivated: Boolean(project.clientAccountActivated),
            isReRoof: Boolean(project.isReRoof),
            hasActiveQuote: Boolean(activeQuote)
          },
          activeQuoteSummary: activeQuote
            ? summarizeQuoteForStaff(activeQuote.quote, activeQuote.updatedAt)
            : null,
          roofModelSummary: {
            hasModel: Boolean(snap && (levels.length > 0 || planes.length > 0)),
            levelsCount: levels.length,
            planesCount: planes.length,
            conflictsCount: eaveConflicts.length,
            flashingAssignmentsCount: snap?.flashingAssignments?.length ?? 0,
            lastUpdatedAt: snap?.lastUpdatedAt ?? null
          }
        }
      };
    }
  },

  {
    name: 'apex_get_roof_model',
    description:
      'Retrieve roof levels, planes, edges (with eave pin flags and heights), skeleton lines, and live eave height constraint conflicts.',
    phase: 1,
    mode: 'read',
    requiredScope: 'read_geometry',
    allowedRoles: STAFF_ROLES,
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', minLength: 1, maxLength: 120 }
      },
      required: ['jobId'],
      additionalProperties: false
    },
    handler: async (args, ctx) => {
      const rec = await ctx.store.requireJob(String(args.jobId));
      const snap = rec.project.roofPlanModel as ExactRoofModelSnapshot | undefined;
      const levels = extractLevelsFromSnapshot(snap);
      const planes = snap?.planes || [];
      const eaveSol =
        levels.length > 0
          ? solveMultiLevelEaveHeightConstraints(levels, planes)
          : { conflicts: [], byLevel: {}, allEdgeTargets: [], derivedPlaneHeightsM: {} };

      const edges = levels.flatMap((lvl) =>
        getAllOutlineEdges(lvl.outline).map((edge) => ({
          id: edge.id,
          levelId: edge.levelId ?? lvl.id,
          levelCode: lvl.code,
          type: edge.type,
          from: edge.from,
          to: edge.to,
          lengthM: +Math.hypot(edge.to.x - edge.from.x, edge.to.y - edge.from.y).toFixed(3),
          eaveHeightPinned: Boolean(edge.eaveHeightPinned),
          eaveHeightM: edge.eaveHeightM ?? null,
          hasWall: Boolean(edge.hasWall)
        }))
      );

      return {
        conflicts: eaveSol.conflicts,
        data: {
          jobId: rec.project.id,
          updatedAt: rec.updatedAt,
          hasModel: Boolean(snap && (levels.length > 0 || planes.length > 0)),
          measureLocked: Boolean(snap?.measureLocked),
          stage: snap?.stage ?? null,
          sheetOrderMode: snap?.sheetOrderMode ?? 'practical',
          levels: levels.map((lvl) => ({
            id: lvl.id,
            code: lvl.code,
            name: lvl.name,
            eaveHeightM: lvl.eaveHeightM,
            verticesCount: lvl.outline.points.length,
            holesCount: lvl.outline.holes?.length ?? 0,
            skeletonLinesCount: lvl.skeleton.length
          })),
          planes: planes.map((p) => ({
            id: p.id,
            code: p.code,
            name: p.name,
            pitchDeg: p.pitchDeg,
            eaveEdgeId: p.eaveEdgeId,
            sheetRunEdgeId: p.sheetRunEdgeId ?? p.eaveEdgeId,
            eaveHeightM: p.eaveHeightM ?? null,
            area: p.area ?? 0,
            slopeLength: p.slopeLength ?? 0,
            orderedSheetLengthM: p.orderedSheetLengthM ?? null,
            eaveWidthM: p.eaveWidthM ?? 0,
            levelId: p.levelId ?? 'level-1',
            levelCode: p.levelCode ?? 'L1'
          })),
          edges,
          skeleton: levels.flatMap((lvl) =>
            lvl.skeleton.map((s) => ({
              id: s.id,
              levelId: s.levelId ?? lvl.id,
              suggestedType: s.suggestedType,
              from: s.from,
              to: s.to
            }))
          ),
          assetsCount: snap?.assets?.length ?? 0,
          eaveConflicts: eaveSol.conflicts
        }
      };
    }
  },

  {
    name: 'apex_get_flashings',
    description:
      'Retrieve flashing assignments, available assignable roof lines, staleness diagnostics, and custom flashing profiles for a job.',
    phase: 1,
    mode: 'read',
    requiredScope: 'read_geometry',
    allowedRoles: STAFF_ROLES,
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', minLength: 1, maxLength: 120 }
      },
      required: ['jobId'],
      additionalProperties: false
    },
    handler: async (args, ctx) => {
      const rec = await ctx.store.requireJob(String(args.jobId));
      const snap = rec.project.roofPlanModel as ExactRoofModelSnapshot | undefined;
      const levels = extractLevelsFromSnapshot(snap);
      const planes = snap?.planes || [];
      const assets = snap?.assets || [];
      const pitchBreaks = snap?.pitchBreaks || [];
      const assignments = snap?.flashingAssignments || [];

      const assignableLines =
        levels.length > 0
          ? getAssignableRoofLinesMultiLevel(levels, planes, assets, pitchBreaks)
          : [];
      const staleReport = detectStaleFlashingAssignments(assignableLines, assignments, {
        previousConflicts: snap?.flashingConflicts || []
      });
      const customProfiles = rec.project.flashingProfiles || [];

      return {
        warnings: staleReport.warnings,
        data: {
          jobId: rec.project.id,
          updatedAt: rec.updatedAt,
          assignments: assignments.map((a) => ({
            id: a.id,
            lineId: a.lineId,
            lineLabel: a.lineLabel,
            flashingKind: a.flashingKind,
            profileId: a.profileId,
            profileName: a.profileName,
            productCode: a.productCode ?? null,
            pieceLengthLm: a.pieceLengthLm,
            quantity: a.quantity,
            totalLinearMetres: a.totalLinearMetres,
            developedBlankWidthMm: a.developedBlankWidthMm ?? null,
            bendCount: a.bendCount ?? null,
            source: a.source ?? 'user',
            notes: a.notes ?? null
          })),
          assignableLines: assignableLines.map((l) => ({
            lineId: l.lineId,
            sourceType: l.sourceType,
            flashingKind: l.flashingKind,
            label: l.label,
            planLengthM: l.planLengthM,
            trueSlopeLengthM: l.trueSlopeLengthM,
            recommendedPieceLengthM: l.recommendedPieceLengthM,
            recommendedQuantity: l.recommendedQuantity,
            levelId: l.levelId ?? null
          })),
          customProfilesSummary: customProfiles.map((p) => ({
            id: p.id,
            name: p.name,
            category: p.category ?? null,
            paintSide: p.paintSide ?? 'outside',
            developedBlankWidthMm: p.developedBlankWidthMm ?? null,
            totalRunLm: p.totalRunLm ?? null
          })),
          availableDefaultProfilesCount: DEFAULT_ARCHITECTURAL_PROFILES.length,
          staleCount: staleReport.staleItems.length,
          orphanCount: staleReport.orphanAssignments.length,
          flashingConflicts: staleReport.flashingConflicts
        }
      };
    }
  },

  {
    name: 'apex_get_quote',
    description:
      'Retrieve active or specific quote summary, commercial totals, lock state, and version lineage for a job or quote.',
    phase: 1,
    mode: 'read',
    requiredScope: 'read_quotes',
    allowedRoles: STAFF_ROLES,
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', minLength: 1, maxLength: 120 },
        quoteId: { type: 'string', minLength: 1, maxLength: 120 }
      },
      additionalProperties: false
    },
    handler: async (args, ctx) => {
      const jobId = typeof args.jobId === 'string' ? args.jobId.trim() : '';
      const quoteId = typeof args.quoteId === 'string' ? args.quoteId.trim() : '';
      if (!jobId && !quoteId) {
        throw new McpError('validation', 'Either jobId or quoteId must be provided.');
      }

      if (quoteId) {
        const qRec = await ctx.store.getQuoteById(quoteId);
        if (!qRec) {
          throw new McpError('not_found', `Quote "${quoteId}" was not found.`);
        }
        if (jobId && qRec.quote.projectId && qRec.quote.projectId !== jobId) {
          throw new McpError(
            'not_found',
            `Quote "${quoteId}" does not belong to job "${jobId}".`
          );
        }
        if (actorHasScopedJobs(ctx.actor)) {
          const linked = qRec.quote.projectId
            ? await ctx.store.getJob(qRec.quote.projectId)
            : null;
          if (!linked || !canMcpActorSeeProject(ctx.actor, linked.project)) {
            throw new McpError('unauthorized', 'You do not have access to this quote.');
          }
        }
        const versions = qRec.quote.projectId
          ? await ctx.store.listQuotesForJob(qRec.quote.projectId)
          : [qRec];
        return {
          data: {
            quote: summarizeQuoteForStaff(qRec.quote, qRec.updatedAt),
            versions: versions.map((v) => ({
              id: v.quote.id,
              quoteNumber: v.quote.quoteNumber,
              version: v.quote.version ?? 1,
              status: v.quote.status,
              effectiveStatus: getEffectiveQuoteStatus(v.quote),
              isLocked: Boolean(v.quote.isLocked),
              totalNZD: v.quote.totalNZD,
              updatedAt: v.updatedAt
            }))
          }
        };
      }

      const jobRec = await ctx.store.requireJob(jobId);
      if (!canMcpActorSeeProject(ctx.actor, jobRec.project)) {
        throw new McpError('unauthorized', 'You do not have access to this job.');
      }
      const versions = await ctx.store.listQuotesForJob(jobId);
      const active = await ctx.store.getActiveQuoteForJob(jobId);

      return {
        data: {
          jobId,
          quote: active ? summarizeQuoteForStaff(active.quote, active.updatedAt) : null,
          versions: versions.map((v) => ({
            id: v.quote.id,
            quoteNumber: v.quote.quoteNumber,
            version: v.quote.version ?? 1,
            status: v.quote.status,
            effectiveStatus: getEffectiveQuoteStatus(v.quote),
            isLocked: Boolean(v.quote.isLocked),
            totalNZD: v.quote.totalNZD,
            updatedAt: v.updatedAt
          }))
        }
      };
    }
  },

  {
    name: 'apex_get_takeoff',
    description:
      'Compute and return live Bill of Materials / take-off summary (sheets, waste, offcuts reused, flashing totals, hardware).',
    phase: 1,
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
        return {
          warnings: ['Job has no modeled roofPlanModel yet; takeoff quantities are zero.'],
          data: {
            jobId: rec.project.id,
            hasModel: false,
            totalRoofAreaM2: rec.project.roofAreaM2 || 0,
            totalSheetsCount: 0,
            totalOrderedLm: 0,
            totalNetRoofLm: 0,
            wastePercent: 0,
            totalOffcutsReused: 0,
            savedOffcutLm: 0,
            sheetGroups: [],
            totalFlashingSticks: 0,
            totalFlashingLm: 0,
            estimatedScrewBoxes: 0,
            estimatedUnderlayRolls: 0
          }
        };
      }

      const mode =
        typeof args.sheetOrderMode === 'string'
          ? (args.sheetOrderMode as SheetOrderMode)
          : undefined;
      const computed = recomputeJobGeometryState({
        project: rec.project,
        sheetOrderMode: mode
      });

      return {
        warnings: computed.warnings,
        conflicts: computed.conflicts,
        data: {
          jobId: rec.project.id,
          hasModel: true,
          updatedAt: rec.updatedAt,
          sheetOrderMode: computed.bom.sheetOrderMode ?? 'practical',
          totalRoofAreaM2: computed.bom.totalRoofAreaM2,
          totalSheetsCount: computed.bom.totalSheetsCount,
          totalOrderedLm: computed.bom.totalOrderedLm,
          totalNetRoofLm: computed.bom.totalNetRoofLm,
          wastePercent: computed.bom.wastePercent,
          totalOffcutsReused: computed.bom.totalOffcutsReused ?? 0,
          savedOffcutLm: computed.bom.savedOffcutLm,
          sheetGroups: computed.bom.sheetGroups,
          totalFlashingSticks: computed.bom.totalFlashingSticks,
          totalFlashingLm: computed.bom.totalFlashingLm,
          unassignedLinesCount: computed.bom.unassignedLinesCount,
          estimatedScrewBoxes: computed.bom.estimatedScrewBoxes,
          estimatedScrewCount: computed.bom.estimatedScrewCount,
          estimatedUnderlayRolls: computed.bom.estimatedUnderlayRolls,
          estimatedFoamClosureM: computed.bom.estimatedFoamClosureM,
          penetrationKitCount: computed.bom.penetrationKitCount,
          areaSanityWarning: computed.bom.areaSanityWarning ?? null
        }
      };
    }
  },

  {
    name: 'apex_get_completeness',
    description:
      'Run deterministic takeoff completeness and conflict checks (eave height conflicts, unassigned flashings, incomplete planes, wall checks).',
    phase: 1,
    mode: 'read',
    requiredScope: 'read_geometry',
    allowedRoles: STAFF_ROLES,
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', minLength: 1, maxLength: 120 }
      },
      required: ['jobId'],
      additionalProperties: false
    },
    handler: async (args, ctx) => {
      const rec = await ctx.store.requireJob(String(args.jobId));
      const snap = rec.project.roofPlanModel as ExactRoofModelSnapshot | undefined;
      if (!snap) {
        const emptyReport = evaluateTakeoffCompleteness({
          levels: [],
          planes: [],
          assignableLines: [],
          flashingAssignments: [],
          wallPlan: null,
          assets: []
        });
        return {
          warnings: ['Job has no modeled roofPlanModel yet.'],
          data: {
            jobId: rec.project.id,
            hasModel: false,
            ...emptyReport
          }
        };
      }

      const computed = recomputeJobGeometryState({ project: rec.project });
      return {
        warnings: computed.warnings,
        conflicts: computed.conflicts,
        data: {
          jobId: rec.project.id,
          hasModel: true,
          updatedAt: rec.updatedAt,
          flashingConflicts: computed.flashingConflicts,
          pitchConflicts: computed.pitchConflicts,
          ...computed.completenessReport
        }
      };
    }
  },

  {
    name: 'apex_search',
    description:
      'Search across jobs, site addresses, and quote numbers and return typed ranked hits.',
    phase: 1,
    mode: 'read',
    requiredScope: 'read_jobs',
    allowedRoles: STAFF_ROLES,
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 1, maxLength: 150 },
        limit: { type: 'integer', minimum: 1, maximum: 50 }
      },
      required: ['query'],
      additionalProperties: false
    },
    handler: async (args, ctx) => {
      const q = String(args.query).trim().toLowerCase();
      const limit = typeof args.limit === 'number' ? args.limit : 25;

      const jobs = (await ctx.store.listJobs()).filter(({ project }) =>
        canMcpActorSeeProject(ctx.actor, project)
      );
      const visibleJobIds = new Set(jobs.map(({ project }) => project.id));
      const allQuotes = await ctx.store.listAllQuotes();
      const quotes = actorHasScopedJobs(ctx.actor)
        ? allQuotes.filter(({ quote }) =>
            Boolean(quote.projectId && visibleJobIds.has(quote.projectId))
          )
        : allQuotes;

      interface SearchHit {
        type: 'job' | 'address' | 'quote';
        id: string;
        score: number;
        label: string;
        subtitle: string;
        jobId: string | null;
      }

      const hits: SearchHit[] = [];

      for (const { project } of jobs) {
        const pn = (project.projectNumber || '').toLowerCase();
        const title = (project.title || '').toLowerCase();
        const client = (project.clientName || '').toLowerCase();
        const addr = (project.siteAddress || '').toLowerCase();

        if (pn.includes(q) || title.includes(q) || client.includes(q)) {
          const exactBonus = pn === q || title === q ? 40 : 0;
          hits.push({
            type: 'job',
            id: project.id,
            score: 80 + exactBonus,
            label: `${project.projectNumber} · ${project.title}`,
            subtitle: `${project.clientName} — ${project.siteAddress}`,
            jobId: project.id
          });
        }
        if (addr.includes(q)) {
          hits.push({
            type: 'address',
            id: project.id,
            score: addr.startsWith(q) ? 90 : 70,
            label: project.siteAddress,
            subtitle: `${project.projectNumber} (${project.clientName})`,
            jobId: project.id
          });
        }
      }

      for (const { quote } of quotes) {
        const qn = (quote.quoteNumber || '').toLowerCase();
        const title = (quote.title || '').toLowerCase();
        const client = (quote.clientName || '').toLowerCase();
        const addr = (quote.siteAddress || '').toLowerCase();
        if (qn.includes(q) || title.includes(q) || client.includes(q) || addr.includes(q)) {
          hits.push({
            type: 'quote',
            id: quote.id,
            score: qn === q ? 100 : qn.includes(q) ? 85 : 60,
            label: `${quote.quoteNumber} (v${quote.version ?? 1})`,
            subtitle: `${quote.title || quote.siteAddress} · $${quote.totalNZD.toFixed(2)} NZD [${quote.status}]`,
            jobId: quote.projectId ?? null
          });
        }
      }

      hits.sort((a, b) => b.score - a.score);
      const sliced = hits.slice(0, limit);

      return {
        data: {
          query: args.query,
          count: sliced.length,
          hits: sliced
        }
      };
    }
  }
];
