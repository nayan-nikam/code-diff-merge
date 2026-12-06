/**
 * 100% offline heuristic Change Analyzer ("Explain Changes").
 * Computes net line delta, added/removed symbol signatures, and risk/hygiene flags.
 */

const SYMBOL_PATTERNS = [
  { regex: /\b(?:CREATE|ALTER)\s+(?:OR\s+ALTER\s+)?(?:PROC(?:EDURE)?|FUNCTION|VIEW|TABLE|TRIGGER)\s+([A-Za-z0-9_.\[\]]+)/i, label: 'SQL object' },
  { regex: /\b(?:export\s+)?(?:async\s+)?(?:class|interface|type|enum|function)\s+([A-Za-z_][A-Za-z0-9_]*)/, label: 'Symbol' },
  { regex: /\b(?:public|private|protected|internal)\s+(?:static\s+)?(?:async\s+)?[A-Za-z0-9_<>\[\]?]+\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/, label: 'Method' },
  { regex: /^\s*(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/, label: 'Python def' },
  { regex: /^\s*func\s+(?:\([^)]+\)\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*\(/, label: 'Go func' }
];

const RISK_RULES = [
  {
    id: 'sql-nolock',
    severity: 'warning',
    regex: /\bWITH\s*\(\s*NOLOCK\s*\)/i,
    message: 'SQL WITH (NOLOCK) hint added — can introduce dirty/phantom reads.'
  },
  {
    id: 'sql-destructive-ddl',
    severity: 'high',
    regex: /\b(?:DROP\s+(?:TABLE|DATABASE|PROCEDURE|PROC|VIEW|SCHEMA)|TRUNCATE\s+TABLE)\b/i,
    message: 'Destructive SQL DDL (DROP / TRUNCATE) detected.'
  },
  {
    id: 'sql-unfiltered-dml',
    severity: 'high',
    regex: /^\s*(?:DELETE\s+FROM|UPDATE\s+[A-Za-z0-9_.\[\]]+\s+SET)\b/i,
    checkBlock: (blockText) => !/\bWHERE\b/i.test(blockText),
    message: 'SQL DELETE / UPDATE detected without an apparent WHERE clause in the hunk.'
  },
  {
    id: 'debug-console',
    severity: 'info',
    regex: /\b(?:console\.(?:log|debug|warn)|debugger)\b/,
    message: 'Debug statement (console.log / debugger) present in Production.'
  },
  {
    id: 'todo-fixme',
    severity: 'info',
    regex: /\b(?:TODO|FIXME|HACK|XXX)\b/,
    message: 'Unresolved TODO / FIXME / HACK marker introduced.'
  },
  {
    id: 'hardcoded-secret',
    severity: 'high',
    regex: /(?:(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)\s*[:=]\s*['"][^'"]{4,}['"]|AKIA[0-9A-Z]{16}|Bearer\s+[A-Za-z0-9\-._~+/]+=*)/i,
    message: 'Potential hardcoded secret, API key, or bearer token detected.'
  }
];

function extractSymbols(lines) {
  const found = [];
  const seen = new Set();
  for (const line of lines) {
    for (const pat of SYMBOL_PATTERNS) {
      const m = line.text.match(pat.regex);
      if (m && m[1] && !seen.has(m[1])) {
        seen.add(m[1]);
        found.push({ name: m[1], kind: pat.label, lineNo: line.lineNo });
      }
    }
  }
  return found;
}

export function analyzeChanges(diffResult) {
  if (!diffResult || diffResult.isEmpty) {
    return {
      summary: 'No code to analyze yet.',
      netDelta: 0,
      addedLines: 0,
      deletedLines: 0,
      modifiedBlocks: 0,
      totalChanges: 0,
      addedSymbols: [],
      removedSymbols: [],
      flags: []
    };
  }

  const { addedLines, deletedLines, modifiedBlocks, totalChanges } = diffResult.stats;
  const netDelta = addedLines - deletedLines;

  if (diffResult.isIdentical) {
    return {
      summary: 'MAIN and PRODUCTION are identical under the active comparison options.',
      netDelta: 0,
      addedLines: 0,
      deletedLines: 0,
      modifiedBlocks: 0,
      totalChanges: 0,
      addedSymbols: [],
      removedSymbols: [],
      flags: []
    };
  }

  const allMainChanged = [];
  const allProdChanged = [];
  const flags = [];

  for (const block of diffResult.changeBlocks) {
    for (const l of block.mainLines) allMainChanged.push(l);
    for (const l of block.prodLines) allProdChanged.push(l);

    const prodBlockText = block.prodLines.map((l) => l.text).join('\n');
    for (const line of block.prodLines) {
      for (const rule of RISK_RULES) {
        if (rule.regex.test(line.text)) {
          if (rule.checkBlock && !rule.checkBlock(prodBlockText)) continue;
          flags.push({
            id: rule.id,
            severity: rule.severity,
            message: rule.message,
            lineNo: line.lineNo,
            changeIndex: block.changeIndex
          });
        }
      }
    }
  }

  const mainSyms = extractSymbols(allMainChanged);
  const prodSyms = extractSymbols(allProdChanged);
  const mainNames = new Set(mainSyms.map((s) => s.name));
  const prodNames = new Set(prodSyms.map((s) => s.name));

  const addedSymbols = prodSyms.filter((s) => !mainNames.has(s.name));
  const removedSymbols = mainSyms.filter((s) => !prodNames.has(s.name));

  const deltaSign = netDelta > 0 ? `+${netDelta}` : String(netDelta);
  const parts = [
    `${totalChanges} change block${totalChanges === 1 ? '' : 's'} detected (+${addedLines} / -${deletedLines} lines, net ${deltaSign}).`
  ];
  if (diffResult.isThreeWay) {
    parts.push(`${diffResult.conflictCount} true conflict${diffResult.conflictCount === 1 ? '' : 's'} require manual review.`);
  }
  if (addedSymbols.length > 0) {
    parts.push(`Added symbols: ${addedSymbols.map((s) => s.name).join(', ')}.`);
  }
  if (removedSymbols.length > 0) {
    parts.push(`Removed symbols: ${removedSymbols.map((s) => s.name).join(', ')}.`);
  }
  if (flags.length > 0) {
    parts.push(`${flags.length} risk/hygiene flag${flags.length === 1 ? '' : 's'} raised.`);
  }

  return {
    summary: parts.join(' '),
    netDelta,
    addedLines,
    deletedLines,
    modifiedBlocks,
    totalChanges,
    addedSymbols,
    removedSymbols,
    flags
  };
}
