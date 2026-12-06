/**
 * Semantic key-sorted JSON Structural Diff Engine.
 */

function isPlainObject(val) {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

export function sortKeysDeep(value) {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (isPlainObject(value)) {
    const sorted = {};
    const keys = Object.keys(value).sort((a, b) => a.localeCompare(b));
    for (const k of keys) {
      sorted[k] = sortKeysDeep(value[k]);
    }
    return sorted;
  }
  return value;
}

export function prettifyJsonText(text) {
  const parsed = JSON.parse(text);
  return JSON.stringify(sortKeysDeep(parsed), null, 2) + '\n';
}

function formatValue(val) {
  if (val === undefined) return '';
  if (typeof val === 'string') return JSON.stringify(val);
  if (val === null) return 'null';
  if (typeof val === 'object') {
    if (Array.isArray(val)) return `[Array(${val.length})]`;
    return `{Object(${Object.keys(val).length})}`;
  }
  return String(val);
}

function walkCompare(a, b, path, entries) {
  if (a === b) {
    if (!isPlainObject(a) && !Array.isArray(a)) {
      entries.push({
        path: path || '$',
        status: 'unchanged',
        mainValue: formatValue(a),
        prodValue: formatValue(b),
        type: a === null ? 'null' : typeof a
      });
      return;
    }
  }

  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = Array.from(new Set([...Object.keys(a), ...Object.keys(b)])).sort((x, y) =>
      x.localeCompare(y)
    );
    if (keys.length === 0) {
      entries.push({
        path: path || '$',
        status: 'unchanged',
        mainValue: '{}',
        prodValue: '{}',
        type: 'object'
      });
      return;
    }
    for (const key of keys) {
      const childPath = path ? `${path}.${key}` : key;
      const inA = Object.prototype.hasOwnProperty.call(a, key);
      const inB = Object.prototype.hasOwnProperty.call(b, key);
      if (inA && !inB) {
        collectLeaves(a[key], childPath, 'removed', entries);
      } else if (!inA && inB) {
        collectLeaves(b[key], childPath, 'added', entries);
      } else {
        walkCompare(a[key], b[key], childPath, entries);
      }
    }
    return;
  }

  if (Array.isArray(a) && Array.isArray(b)) {
    const maxLen = Math.max(a.length, b.length);
    if (maxLen === 0) {
      entries.push({
        path: path || '$',
        status: 'unchanged',
        mainValue: '[]',
        prodValue: '[]',
        type: 'array'
      });
      return;
    }
    for (let i = 0; i < maxLen; i++) {
      const childPath = `${path || '$'}[${i}]`;
      if (i >= a.length) {
        collectLeaves(b[i], childPath, 'added', entries);
      } else if (i >= b.length) {
        collectLeaves(a[i], childPath, 'removed', entries);
      } else {
        walkCompare(a[i], b[i], childPath, entries);
      }
    }
    return;
  }

  if (a === b) {
    entries.push({
      path: path || '$',
      status: 'unchanged',
      mainValue: formatValue(a),
      prodValue: formatValue(b),
      type: a === null ? 'null' : typeof a
    });
  } else {
    entries.push({
      path: path || '$',
      status: 'changed',
      mainValue: formatValue(a),
      prodValue: formatValue(b),
      type: `${a === null ? 'null' : typeof a} → ${b === null ? 'null' : typeof b}`
    });
  }
}

function collectLeaves(val, path, status, entries) {
  if (isPlainObject(val)) {
    const keys = Object.keys(val).sort((a, b) => a.localeCompare(b));
    if (keys.length === 0) {
      entries.push({
        path,
        status,
        mainValue: status === 'removed' ? '{}' : '',
        prodValue: status === 'added' ? '{}' : '',
        type: 'object'
      });
      return;
    }
    for (const k of keys) {
      collectLeaves(val[k], `${path}.${k}`, status, entries);
    }
    return;
  }
  if (Array.isArray(val)) {
    if (val.length === 0) {
      entries.push({
        path,
        status,
        mainValue: status === 'removed' ? '[]' : '',
        prodValue: status === 'added' ? '[]' : '',
        type: 'array'
      });
      return;
    }
    for (let i = 0; i < val.length; i++) {
      collectLeaves(val[i], `${path}[${i}]`, status, entries);
    }
    return;
  }

  entries.push({
    path,
    status,
    mainValue: status === 'removed' ? formatValue(val) : '',
    prodValue: status === 'added' ? formatValue(val) : '',
    type: val === null ? 'null' : typeof val
  });
}

export function computeJsonDiff(mainText, prodText) {
  let mainParsed;
  let prodParsed;

  try {
    mainParsed = JSON.parse(mainText || '{}');
  } catch (err) {
    return { error: `Invalid MAIN JSON: ${err.message}`, entries: [], stats: { added: 0, removed: 0, changed: 0, unchanged: 0 } };
  }

  try {
    prodParsed = JSON.parse(prodText || '{}');
  } catch (err) {
    return { error: `Invalid PRODUCTION JSON: ${err.message}`, entries: [], stats: { added: 0, removed: 0, changed: 0, unchanged: 0 } };
  }

  const entries = [];
  walkCompare(mainParsed, prodParsed, '', entries);

  const stats = { added: 0, removed: 0, changed: 0, unchanged: 0 };
  for (const e of entries) {
    stats[e.status]++;
  }

  return {
    error: null,
    entries,
    stats,
    prettyMain: JSON.stringify(sortKeysDeep(mainParsed), null, 2) + '\n',
    prettyProd: JSON.stringify(sortKeysDeep(prodParsed), null, 2) + '\n'
  };
}
