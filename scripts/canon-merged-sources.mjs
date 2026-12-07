#!/usr/bin/env node
// Usage: node scripts/canon-merged-sources.mjs YYYY-MM-DD
// Emits the public Jovie canon sources merged on that UTC date for the nightly Ops pass.
// api-budget: github-search 10/hr - one daily merged PR search with up to ten pages
// api-budget: github-app-core 300/hr - one daily scan of merged PR file lists, sized for a busy merge day
import { pathToFileURL } from 'node:url';
import { runGh } from '../packages/api-client/gh.ts';

const repository = 'JovieInc/Jovie';

async function githubPages(endpoint) {
  const result = await runGh(['api', endpoint, '--paginate', '--slurp'], {
    priority: 'report',
  });
  if (result.code !== 0) {
    throw new Error(`GitHub read failed for ${endpoint}: ${result.stderr}`);
  }
  return JSON.parse(result.stdout);
}

export async function collectCanonSources(date, pages = githubPages) {
  const start = new Date(`${date}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(start.getTime()) ||
    start.toISOString().slice(0, 10) !== date
  ) {
    throw new Error('Expected a valid UTC date in YYYY-MM-DD format');
  }

  const query = encodeURIComponent(
    `repo:${repository} is:pr is:merged base:main merged:${date}`
  );
  const search = await pages(`search/issues?q=${query}&per_page=100`);
  const pulls = search.flatMap(page => page.items);
  if (
    !search.length ||
    search.some(
      page => page.incomplete_results || page.total_count !== pulls.length
    ) ||
    new Set(pulls.map(pull => pull.number)).size !== pulls.length
  ) {
    throw new Error(`Incomplete merged pull request search for ${date}`);
  }

  const sources = [];
  for (const pull of pulls.sort((left, right) => left.number - right.number)) {
    const files = (
      await pages(`repos/${repository}/pulls/${pull.number}/files?per_page=100`)
    ).flat();
    if (files.length >= 3000) {
      throw new Error(
        `Cannot verify the full file list for pull request #${pull.number}`
      );
    }
    const paths = files.flatMap(file => [
      file.filename,
      file.previous_filename,
    ]);
    const canonPaths = [
      ...new Set(paths.filter(path => path?.startsWith('canon/'))),
    ].sort();
    if (canonPaths.length) {
      sources.push({
        url: pull.html_url,
        mergedAt: pull.pull_request.merged_at,
        paths: canonPaths,
      });
    }
  }

  return { date, repository, sources };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    console.log(
      JSON.stringify(await collectCanonSources(process.argv[2]), null, 2)
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
