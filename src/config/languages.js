export const LANGUAGES = [
  { id: 'sql', label: 'SQL', extension: '.sql', highlighter: 'sql' },
  { id: 'typescript', label: 'TypeScript', extension: '.ts', highlighter: 'ts' },
  { id: 'javascript', label: 'JavaScript', extension: '.js', highlighter: 'js' },
  { id: 'angular-ts', label: 'Angular TypeScript', extension: '.ts', highlighter: 'ts' },
  { id: 'angular-html', label: 'Angular HTML', extension: '.html', highlighter: 'html' },
  { id: 'html', label: 'HTML', extension: '.html', highlighter: 'html' },
  { id: 'css', label: 'CSS', extension: '.css', highlighter: 'css' },
  { id: 'scss', label: 'SCSS', extension: '.scss', highlighter: 'css' },
  { id: 'csharp', label: 'C#', extension: '.cs', highlighter: 'csharp' },
  { id: 'json', label: 'JSON', extension: '.json', highlighter: 'json' },
  { id: 'xml', label: 'XML', extension: '.xml', highlighter: 'xml' },
  { id: 'python', label: 'Python', extension: '.py', highlighter: 'python' },
  { id: 'java', label: 'Java', extension: '.java', highlighter: 'java' },
  { id: 'go', label: 'Go', extension: '.go', highlighter: 'go' },
  { id: 'yaml', label: 'YAML', extension: '.yml', highlighter: 'yaml' },
  { id: 'markdown', label: 'Markdown', extension: '.md', highlighter: 'markdown' },
  { id: 'shell', label: 'Shell / Bash', extension: '.sh', highlighter: 'shell' },
  { id: 'plaintext', label: 'Plain Text', extension: '.txt', highlighter: 'plaintext' }
];

export const DEFAULT_LANGUAGE_ID = 'sql';

const EXTENSION_MAP = {
  '.sql': 'sql',
  '.ddl': 'sql',
  '.dml': 'sql',
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.js': 'javascript',
  '.jsx': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.html': 'html',
  '.htm': 'html',
  '.css': 'css',
  '.scss': 'scss',
  '.sass': 'scss',
  '.cs': 'csharp',
  '.csx': 'csharp',
  '.json': 'json',
  '.jsonc': 'json',
  '.xml': 'xml',
  '.xsd': 'xml',
  '.xslt': 'xml',
  '.xsl': 'xml',
  '.csproj': 'xml',
  '.config': 'xml',
  '.svg': 'xml',
  '.py': 'python',
  '.pyw': 'python',
  '.pyi': 'python',
  '.java': 'java',
  '.go': 'go',
  '.yml': 'yaml',
  '.yaml': 'yaml',
  '.md': 'markdown',
  '.markdown': 'markdown',
  '.mdx': 'markdown',
  '.sh': 'shell',
  '.bash': 'shell',
  '.zsh': 'shell',
  '.ksh': 'shell',
  '.txt': 'plaintext',
  '.log': 'plaintext',
  '.env': 'shell',
  '.csv': 'plaintext',
  '.tsv': 'plaintext'
};

export function getLanguageById(id) {
  return LANGUAGES.find((lang) => lang.id === id) || LANGUAGES[LANGUAGES.length - 1];
}

export function detectLanguageFromFilename(filename) {
  if (!filename || typeof filename !== 'string') return null;
  const lower = filename.trim().toLowerCase();
  if (lower.endsWith('.component.html') || lower.endsWith('.directive.html')) {
    return 'angular-html';
  }
  if (
    lower.endsWith('.component.ts') ||
    lower.endsWith('.service.ts') ||
    lower.endsWith('.module.ts') ||
    lower.endsWith('.directive.ts') ||
    lower.endsWith('.pipe.ts')
  ) {
    return 'angular-ts';
  }
  const base = lower.split(/[\\/]/).pop() || '';
  if (base === 'dockerfile' || base === 'makefile' || base === '.bashrc' || base === '.zshrc') {
    return 'shell';
  }
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx === -1) return null;
  const ext = base.slice(dotIdx);
  return EXTENSION_MAP[ext] || null;
}
