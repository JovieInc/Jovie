/**
 * Node-only sitemap inventory for Playwright (not bundled into test files).
 */

const SITEMAP_CHILD_GAP_MS = 150;

export async function fetchMarketingSitemapPathnames(
  baseUrl: string
): Promise<string[]> {
  const xmlCache = new Map<string, string>();

  async function fetchXml(urlPath: string): Promise<string> {
    const cached = xmlCache.get(urlPath);
    if (cached) return cached;
    const response = await fetch(new URL(urlPath, baseUrl));
    if (!response.ok) {
      throw new Error(
        `sitemap ${urlPath} returned ${response.status} ${response.statusText}`
      );
    }
    const xml = await response.text();
    xmlCache.set(urlPath, xml);
    return xml;
  }

  async function locations(urlPath: string): Promise<string[]> {
    const xml = await fetchXml(urlPath);
    const locs = Array.from(
      xml.matchAll(/<loc>([^<]+)<\/loc>/g),
      match => new URL(match[1]).pathname
    );
    const paths: string[] = [];
    for (const loc of locs) {
      if (loc.endsWith('.xml')) {
        await new Promise(resolve => setTimeout(resolve, SITEMAP_CHILD_GAP_MS));
        paths.push(...(await locations(loc)));
      } else {
        paths.push(loc);
      }
    }
    return paths;
  }

  return locations('/sitemap.xml');
}
