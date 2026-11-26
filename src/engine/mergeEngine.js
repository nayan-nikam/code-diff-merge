/**
 * Deterministic merge state manager with Undo/Redo history.
 * Always rebuilds merged output from original source lines + block decisions.
 */

function cloneDecisions(decisions) {
  const copy = {};
  for (const [key, val] of Object.entries(decisions)) {
    copy[key] = { choice: val.choice, resolved: val.resolved };
  }
  return copy;
}

/**
 * Create initial merge state where every change block defaults to 'main' and unresolved.
 */
export function createMergeState(diffResult) {
  const decisions = {};
  for (const block of diffResult.changeBlocks) {
    decisions[block.id] = { choice: 'main', resolved: false };
  }
  return {
    decisions,
    undoStack: [],
    redoStack: []
  };
}

/**
 * Set merge decision for an individual change block and push previous state to undo stack.
 * @param {object} state
 * @param {string} blockId
 * @param {'main' | 'production'} choice
 */
export function setBlockDecision(state, blockId, choice) {
  const current = state.decisions[blockId];
  if (!current) return state;
  if (current.choice === choice && current.resolved === true) {
    return state;
  }

  const nextDecisions = cloneDecisions(state.decisions);
  nextDecisions[blockId] = { choice, resolved: true };

  return {
    decisions: nextDecisions,
    undoStack: [...state.undoStack, cloneDecisions(state.decisions)],
    redoStack: []
  };
}

/**
 * Apply 'main' or 'production' to every change block in a single undoable step.
 */
export function setAllDecisions(state, choice) {
  const keys = Object.keys(state.decisions);
  if (keys.length === 0) return state;

  const alreadyAll = keys.every(
    (k) => state.decisions[k].choice === choice && state.decisions[k].resolved === true
  );
  if (alreadyAll) return state;

  const nextDecisions = {};
  for (const k of keys) {
    nextDecisions[k] = { choice, resolved: true };
  }

  return {
    decisions: nextDecisions,
    undoStack: [...state.undoStack, cloneDecisions(state.decisions)],
    redoStack: []
  };
}

/**
 * Reset all change blocks back to default ('main', unresolved) as an undoable step.
 */
export function resetAllDecisions(state) {
  const keys = Object.keys(state.decisions);
  if (keys.length === 0) return state;

  const alreadyReset = keys.every(
    (k) => state.decisions[k].choice === 'main' && state.decisions[k].resolved === false
  );
  if (alreadyReset) return state;

  const nextDecisions = {};
  for (const k of keys) {
    nextDecisions[k] = { choice: 'main', resolved: false };
  }

  return {
    decisions: nextDecisions,
    undoStack: [...state.undoStack, cloneDecisions(state.decisions)],
    redoStack: []
  };
}

/**
 * Undo the most recent merge decision change.
 */
export function undoDecision(state) {
  if (state.undoStack.length === 0) return state;
  const previous = state.undoStack[state.undoStack.length - 1];
  return {
    decisions: cloneDecisions(previous),
    undoStack: state.undoStack.slice(0, -1),
    redoStack: [...state.redoStack, cloneDecisions(state.decisions)]
  };
}

/**
 * Redo the most recently undone merge decision change.
 */
export function redoDecision(state) {
  if (state.redoStack.length === 0) return state;
  const next = state.redoStack[state.redoStack.length - 1];
  return {
    decisions: cloneDecisions(next),
    undoStack: [...state.undoStack, cloneDecisions(state.decisions)],
    redoStack: state.redoStack.slice(0, -1)
  };
}

/**
 * Count unresolved and per-side decisions.
 */
export function getMergeStats(state) {
  let unresolved = 0;
  let mainSelected = 0;
  let prodSelected = 0;
  let resolved = 0;

  for (const d of Object.values(state.decisions)) {
    if (d.choice === 'production') prodSelected++;
    else mainSelected++;
    if (d.resolved) resolved++;
    else unresolved++;
  }

  return {
    total: mainSelected + prodSelected,
    unresolved,
    resolved,
    mainSelected,
    prodSelected,
    canUndo: state.undoStack.length > 0,
    canRedo: state.redoStack.length > 0
  };
}

/**
 * Deterministically assemble merged output from original diff blocks and merge decisions.
 * Preserves exact original text, indentation, whitespace, and line endings.
 */
export function assembleMergedCode(diffResult, decisions) {
  if (!diffResult || !diffResult.blocks || diffResult.blocks.length === 0) {
    return '';
  }

  const emittedLines = [];
  const defaultEol = diffResult.defaultEol || '\n';

  for (const block of diffResult.blocks) {
    if (block.kind === 'unchanged') {
      // Emit original Main lines verbatim (preserves Main's formatting/whitespace)
      for (const line of block.mainLines) {
        emittedLines.push(line);
      }
    } else {
      const decision = decisions[block.id];
      const choice = decision ? decision.choice : 'main';
      const chosenLines = choice === 'production' ? block.prodLines : block.mainLines;
      for (const line of chosenLines) {
        emittedLines.push(line);
      }
    }
  }

  if (emittedLines.length === 0) {
    return '';
  }

  // Reconstruct string safely: every line except the final line must terminate with an EOL
  // so appending a Production block after a Main line without trailing newline never concatenates lines.
  const parts = new Array(emittedLines.length);
  const lastIdx = emittedLines.length - 1;

  for (let i = 0; i < emittedLines.length; i++) {
    const line = emittedLines[i];
    if (i < lastIdx) {
      parts[i] = line.text + (line.eol || defaultEol);
    } else {
      parts[i] = line.text + line.eol;
    }
  }

  return parts.join('');
}
