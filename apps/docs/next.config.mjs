import { relative } from 'node:path';
import nextra from 'nextra';
import {
  articleRegistrySourceFiles,
  DEFAULT_REPOSITORY_ROOT,
  loadArticleRegistry,
} from './lib/article-registry.mjs';
import { buildDocsRedirects } from './lib/help-center-seo.mjs';

const withNextra = nextra({});

export default withNextra({
  reactStrictMode: true,
  outputFileTracingRoot: DEFAULT_REPOSITORY_ROOT,
  outputFileTracingIncludes: {
    '/contact': articleRegistrySourceFiles().map(path =>
      relative(import.meta.dirname, path)
    ),
  },
  turbopack: {
    resolveAlias: {
      'next-mdx-import-source-file': './mdx-components.tsx',
    },
  },
  async redirects() {
    return buildDocsRedirects(loadArticleRegistry()).redirects;
  },
});
