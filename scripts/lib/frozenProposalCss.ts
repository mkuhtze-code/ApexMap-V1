import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROPOSAL_START = '/* A4 proposal document. Screen shows page cards; print gives one sheet per page. */';
export const PROPOSAL_END = '/* Custom Scrollbar for busy trade views */';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * Return the frozen proposal/print block. Phase 1 keeps it inside index.css.
 * Phase 2 and later read it from src/styles/proposal.css. Outer whitespace is
 * normalised for the hash; the block body must stay byte-for-byte equivalent.
 */
export function readFrozenProposalCss(root = REPO_ROOT): string {
  const proposalPath = path.join(root, 'src/styles/proposal.css');
  if (existsSync(proposalPath)) {
    return `${readFileSync(proposalPath, 'utf8').trim()}\n`;
  }

  const indexPath = path.join(root, 'src/index.css');
  const indexCss = readFileSync(indexPath, 'utf8');
  const start = indexCss.indexOf(PROPOSAL_START);
  const end = indexCss.indexOf(PROPOSAL_END);
  if (start < 0 || end <= start) {
    throw new Error('Could not find the frozen proposal block in src/index.css');
  }
  return `${indexCss.slice(start, end).trim()}\n`;
}

export function hashFrozenProposalCss(root = REPO_ROOT): string {
  return createHash('sha256').update(readFrozenProposalCss(root), 'utf8').digest('hex');
}
