import type { Express } from 'express';
import { canViewBusinessReports } from '../lib/authority';
import type { CompanySettings } from '../lib/companySettings';
import { INITIAL_PROJECTS, INITIAL_QUOTES } from '../data/initialData';
import { filterProjectsForAuthority } from '../lib/jobAssignments';
import {
  redactHomeDashboardCosts,
  redactProjectsCosts,
  redactQuotesCosts
} from '../lib/projectCostRedaction';
import type { Project, Quote } from '../types/crm';
import { buildHomeDashboard, type HomeSource } from '../utils/homeDashboard';
import { loadStoredHomeDashboardData } from './homeDashboardStore';
import {
  applyQuoteFactsBackfill,
  loadQuoteFactsBackfillPlan,
  planQuoteFactsBackfill
} from './quoteFactsBackfill';
import { getServerSupabaseAdmin } from './serverSupabase';
import { requireStaffActor } from './staffAuth';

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

async function requireAdmin(req: Parameters<typeof requireStaffActor>[0]) {
  const admin = getServerSupabaseAdmin();
  if (!admin) {
    return {
      ok: false as const,
      status: 503,
      error: 'Saved records are not available on the server yet.'
    };
  }
  const auth = await requireStaffActor(req);
  if (!auth.ok) return { ok: false as const, status: 401, error: auth.reason };
  if (auth.actor.role !== 'admin') {
    return {
      ok: false as const,
      status: 403,
      error: 'Only an admin can fill quote facts.'
    };
  }
  if (!auth.actor.authority.manageSettings || !auth.actor.authority.viewCosts) {
    return {
      ok: false as const,
      status: 403,
      error: 'Manage company settings and See costs and GP must be on for this account.'
    };
  }
  return { ok: true as const };
}

export function registerHomeDashboardRoutes(app: Express): void {
  app.post('/api/dashboard/home', async (req, res) => {
    const admin = getServerSupabaseAdmin();
    let source: HomeSource = 'demo';
    let projects: Project[] = INITIAL_PROJECTS;
    let quotes: Quote[] = INITIAL_QUOTES;
    let settings: Partial<CompanySettings> | undefined;
    let notes: string[] = [];
    let canSeeDashboardCosts = true;
    let quoteFacts:
      | { missing: number; fillable: number; unfillable: number }
      | undefined;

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
            overrides: auth.actor.authorityOverrides,
            actorId: auth.actor.id,
            crews: stored.crews
          });
          const visibleIds = new Set(visibleProjects.map((project) => project.id));
          const visibleQuotes = stored.quotes.filter(
            (quote) => !quote.projectId || visibleIds.has(quote.projectId)
          );
          canSeeDashboardCosts = auth.actor.authority.viewCosts;
          projects = canSeeDashboardCosts ? visibleProjects : redactProjectsCosts(visibleProjects);
          quotes = canSeeDashboardCosts ? visibleQuotes : redactQuotesCosts(visibleQuotes);
          settings = stored.settings;
          notes = stored.notes;
          source = 'stored';
          const visibleMetaRows = stored.quoteMetaRows.filter(
            (row) => !row.project_id || visibleIds.has(row.project_id)
          );
          const plan = planQuoteFactsBackfill(visibleMetaRows, stored.storedQuotes);
          quoteFacts = {
            missing: plan.missing,
            fillable: plan.fillable,
            unfillable: plan.unfillable
          };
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

      const builtDashboard = buildHomeDashboard({
        projects,
        quotes,
        settings,
        now: new Date().toISOString(),
        source,
        notes,
        ...(quoteFacts ? { quoteFacts } : {})
      });
      const dashboard = canSeeDashboardCosts
        ? builtDashboard
        : redactHomeDashboardCosts(builtDashboard);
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

  app.get('/api/dashboard/quote-facts/backfill', async (req, res) => {
    const access = await requireAdmin(req);
    if (!access.ok) return res.status(access.status).json({ ok: false, error: access.error });
    try {
      const plan = await loadQuoteFactsBackfillPlan();
      if (!plan) {
        return res.status(503).json({
          ok: false,
          error: 'Saved records are not available on the server yet.'
        });
      }
      res.setHeader('Cache-Control', 'no-store');
      return res.json({
        ok: true,
        missing: plan.missing,
        fillable: plan.fillable,
        unfillable: plan.unfillable
      });
    } catch (error) {
      console.error('Quote facts count error:', error);
      return res.status(500).json({
        ok: false,
        error: 'The quote facts count could not be read from saved records.'
      });
    }
  });

  app.post('/api/dashboard/quote-facts/backfill', async (req, res) => {
    const access = await requireAdmin(req);
    if (!access.ok) return res.status(access.status).json({ ok: false, error: access.error });
    try {
      const plan = await loadQuoteFactsBackfillPlan();
      if (!plan) {
        return res.status(503).json({
          ok: false,
          error: 'Saved records are not available on the server yet.'
        });
      }
      const result = await applyQuoteFactsBackfill(plan);
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ ok: true, ...result });
    } catch (error) {
      console.error('Quote facts fill error:', error);
      return res.status(500).json({
        ok: false,
        error: 'The quote facts could not be filled from saved records.'
      });
    }
  });
}
