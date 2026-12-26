/**
 * Territory specificity rankings. Higher number = more specific.
 * When multiple contacts match, the most specific territory wins.
 */
export const TERRITORY_SPECIFICITY: Record<string, number> = {
  // Individual countries
  USA: 100,
  Canada: 100,
  UK: 100,
  Germany: 100,
  France: 100,
  Japan: 100,
  Australia: 100,
  Brazil: 100,
  Mexico: 100,
  // Regions
  'North America': 50,
  'South America': 50,
  'Latin America': 50,
  Europe: 50,
  'Europe (ex-UK)': 50,
  Asia: 50,
  'Australia & New Zealand': 50,
  'Middle East & North Africa': 50,
  Africa: 50,
  Oceania: 50,
  // Catch-all
  Worldwide: 1,
};

/**
 * Get the specificity score for a territory. Unknown territories get a default score.
 */
export function getTerritorySpecificity(territory: string): number {
  return TERRITORY_SPECIFICITY[territory] ?? 75; // Unknown territories are treated as moderately specific
}

/**
 * Find the contact with the most specific territory match.
 * If no territory is specified, returns the first contact.
 */
export function findBestTerritoryMatch<
  T extends { territories: readonly string[] },
>(contacts: readonly T[], territory: string | null): T | null {
  if (!territory || contacts.length === 1) return contacts[0] ?? null;

  let bestMatch: T | null = null;
  let bestSpecificity = -1;

  for (const contact of contacts) {
    const territories = contact.territories;

    // Empty territories = worldwide (lowest specificity)
    if (territories.length === 0) {
      if (bestSpecificity < 0) {
        bestMatch = contact;
        bestSpecificity = 0;
      }
      continue;
    }

    for (const t of territories) {
      const tLower = t.toLowerCase();
      const territoryLower = territory.toLowerCase();
      // Check if this contact's territory matches or contains the detected territory
      const isMatch =
        tLower === territoryLower || territoryLower.includes(tLower);
      if (!isMatch) continue;

      const specificity = getTerritorySpecificity(t);
      if (specificity > bestSpecificity) {
        bestMatch = contact;
        bestSpecificity = specificity;
      }
    }
  }

  // If no territory match, return the first contact as fallback
  return bestMatch ?? contacts[0] ?? null;
}
