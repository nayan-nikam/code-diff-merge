/**
 * Smart filename classification for auto-routing uploaded files to MAIN vs PRODUCTION.
 *
 * Supported patterns (case-insensitive / CamelCase aware):
 * - "before" anywhere at start/separator/CamelCase boundary -> main
 * - "after" anywhere at start/separator/CamelCase boundary -> production
 * - "me" token (e.g. "(me)", "_me", "-me", "[me]", " me", CamelCase "Me") -> production
 * - Paired "name" + "name + me" -> name -> main, name+me -> production
 */

function extractStem(filename) {
  const base = String(filename || '').split(/[\\/]/).pop() || '';
  const dotIdx = base.lastIndexOf('.');
  return dotIdx > 0 ? base.slice(0, dotIdx) : base;
}

/**
 * Classifies a single filename as 'main', 'production', or null if neutral.
 * @param {string} filename
 * @returns {'main' | 'production' | null}
 */
export function detectFileSide(filename) {
  const stem = extractStem(filename);
  if (!stem) return null;

  const isBefore =
    /^before/i.test(stem) ||
    /(?:^|[^a-z0-9])before(?:[^a-z0-9]|$)/i.test(stem) ||
    /Before(?:[^a-z]|$)/.test(stem);

  const isAfter =
    /^after/i.test(stem) ||
    /(?:^|[^a-z0-9])after(?:[^a-z0-9]|$)/i.test(stem) ||
    /After(?:[^a-z]|$)/.test(stem);

  if (isBefore && !isAfter) return 'main';
  if (isAfter && !isBefore) return 'production';

  const isMe =
    /(?:^|[^a-z0-9])me(?:[^a-z0-9]|$)/i.test(stem) ||
    /[a-z0-9]Me(?:[^a-z]|$)/.test(stem);

  if (isMe) return 'production';

  return null;
}

/**
 * Given two files, determines which goes to 'main' and which goes to 'production'.
 * Preserves first -> main, second -> production when names are neutral.
 * @template {{ name: string }} T
 * @param {T} fileA
 * @param {T} fileB
 * @returns {{ main: T, production: T, reason: string }}
 */
export function pairUploadedFiles(fileA, fileB) {
  const sideA = detectFileSide(fileA?.name);
  const sideB = detectFileSide(fileB?.name);

  if (sideA === 'main' && sideB === 'production') {
    return { main: fileA, production: fileB, reason: 'matched filenames' };
  }
  if (sideA === 'production' && sideB === 'main') {
    return { main: fileB, production: fileA, reason: 'matched filenames' };
  }
  if (sideA === 'production' && !sideB) {
    return { main: fileB, production: fileA, reason: 'matched filename tag' };
  }
  if (sideB === 'production' && !sideA) {
    return { main: fileA, production: fileB, reason: 'matched filename tag' };
  }
  if (sideA === 'main' && !sideB) {
    return { main: fileA, production: fileB, reason: 'matched filename tag' };
  }
  if (sideB === 'main' && !sideA) {
    return { main: fileB, production: fileA, reason: 'matched filename tag' };
  }

  // Fallback for glued "name" vs "nameme" (e.g. csp_insert.sql vs csp_insertme.sql)
  const stemA = extractStem(fileA?.name).toLowerCase();
  const stemB = extractStem(fileB?.name).toLowerCase();
  if (stemA && stemB) {
    if (stemB === `${stemA}me`) {
      return { main: fileA, production: fileB, reason: 'matched name + me' };
    }
    if (stemA === `${stemB}me`) {
      return { main: fileB, production: fileA, reason: 'matched name + me' };
    }
  }

  return { main: fileA, production: fileB, reason: 'selection order' };
}
