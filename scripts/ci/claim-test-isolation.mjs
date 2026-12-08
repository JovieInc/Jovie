import { evaluateBranchNameAgainstInventory } from './neon-branch-guard.mjs';
import {
  listAllBranches,
  NEON_API,
  requestJson,
} from './neon-orphan-reaper.mjs';

/** Read-only proof that a host belongs to this run's unprotected branch. */
export async function getIsolatedBranchTarget({
  branchId,
  branchName,
  neonApiKey,
  neonProjectId,
  request = requestJson,
}) {
  if (!branchId || !branchName || !neonApiKey || !neonProjectId) return null;
  try {
    const branches = await listAllBranches({
      neonApiKey,
      neonProjectId,
      request,
    });
    const matches = branches.filter(
      branch => branch.id === branchId && branch.name === branchName
    );
    if (
      matches.length !== 1 ||
      !evaluateBranchNameAgainstInventory(branches, branchName).deletable
    )
      return null;
    const payload = await request(
      `${NEON_API}/projects/${encodeURIComponent(neonProjectId)}/branches/${encodeURIComponent(branchId)}/endpoints`,
      { headers: { Authorization: `Bearer ${neonApiKey}` } }
    );
    const endpoints = payload?.endpoints;
    if (
      !Array.isArray(endpoints) ||
      !endpoints.length ||
      endpoints.some(
        endpoint =>
          endpoint.branch_id !== branchId ||
          !/^ep-[a-z0-9-]+\.[a-z0-9.-]+\.neon\.tech$/.test(endpoint.host ?? '')
      )
    )
      return null;
    return {
      branchId,
      branchName,
      hosts: endpoints.map(endpoint => endpoint.host.replace(/-pooler\./, '.')),
    };
  } catch {
    return null;
  }
}
