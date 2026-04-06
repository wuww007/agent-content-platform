export interface LintResult {
  isValid: boolean;
  errors: string[];
}

export function lintTypeScript(code: string): LintResult {
  const errors: string[] = [];
  const lines = code.split('\n');
  let braceCount = 0;
  let parenCount = 0;
  let bracketCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const char of line) {
      if (char === '{') braceCount++;
      if (char === '}') braceCount--;
      if (char === '(') parenCount++;
      if (char === ')') parenCount--;
      if (char === '[') bracketCount++;
      if (char === ']') bracketCount--;
    }
    if (braceCount < 0) {
      errors.push(`Line ${i + 1}: Unexpected closing brace`);
      braceCount = 0;
    }
    if (parenCount < 0) {
      errors.push(`Line ${i + 1}: Unexpected closing parenthesis`);
      parenCount = 0;
    }
    if (bracketCount < 0) {
      errors.push(`Line ${i + 1}: Unexpected closing bracket`);
      bracketCount = 0;
    }
  }
  if (braceCount > 0) errors.push('Unclosed braces');
  if (parenCount > 0) errors.push('Unclosed parentheses');
  if (bracketCount > 0) errors.push('Unclosed brackets');

  const typos: Record<string, string> = {
    'fucntion': 'function',
    'funtion': 'function',
    'cons': 'const',
    'improt': 'import',
    'exprot': 'export',
    'retun': 'return',
  };
  for (let i = 0; i < lines.length; i++) {
    for (const [typo, correct] of Object.entries(typos)) {
      if (lines[i].includes(typo)) {
        errors.push(`Line ${i + 1}: Possible typo '${typo}', did you mean '${correct}'?`);
      }
    }
  }

  // Check for async/await consistency
  const asyncFunctionMatches = code.match(/\basync\s+(?:function\s+\w+|\([^)]*\)\s*=>|\w+\s*\([^)]*\)\s*\{)/g) || [];
  const hasAsync = asyncFunctionMatches.length > 0;
  const hasAwait = code.includes('await');
  if (hasAsync && !hasAwait) {
    errors.push('Warning: async function without await');
  }

  // Check for missing imports (basic heuristics)
  const hasImport = code.includes('import');
  const usedTypes = code.match(/\b[A-Z][a-zA-Z]+\b/g) || [];
  const commonTypes = ['Array', 'Promise', 'Record', 'Partial', 'Required', 'Pick', 'Omit', 'ReturnType', 'Parameters', 'Map', 'Set', 'Date', 'Error', 'RegExp', 'String', 'Number', 'Boolean', 'Object', 'JSON', 'Math', 'console', 'window', 'document', 'process', 'Buffer', 'Uint8Array', 'ArrayBuffer', 'DataView'];
  const uniqueTypes = [...new Set(usedTypes)].filter(t => !commonTypes.includes(t) && !t.startsWith('HTML') && !t.startsWith('SVG'));

  if (uniqueTypes.length > 0 && !hasImport) {
    errors.push(`Warning: Using types (${uniqueTypes.slice(0, 3).join(', ')}) without imports - possible missing import statement`);
  }

  // Check for console.log in production code
  const consoleLogCount = (code.match(/console\.log/g) || []).length;
  if (consoleLogCount > 3) {
    errors.push(`Warning: ${consoleLogCount} console.log statements found - consider removing for production`);
  }

  return { isValid: errors.length === 0, errors };
}

export function lintPython(code: string): LintResult {
  const errors: string[] = [];
  const lines = code.split('\n');
  let prevIndent = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const stripped = line.replace(/\n|\r/g, '');
    if (stripped.length === 0) continue;
    const indent = line.match(/^(\s*)/)?.[0].length || 0;
    if (indent % 4 !== 0 && indent > 0) {
      errors.push(`Line ${i + 1}: Indentation should be multiple of 4`);
    }
    if (indent > prevIndent + 4) {
      errors.push(`Line ${i + 1}: Sudden indentation increase`);
    }
    prevIndent = indent;
  }

  const openParens = (code.match(/\(/g) || []).length;
  const closeParens = (code.match(/\)/g) || []).length;
  if (openParens !== closeParens) {
    errors.push('Mismatched parentheses');
  }

  return { isValid: errors.length === 0, errors };
}
