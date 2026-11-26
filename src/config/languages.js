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
  { id: 'plaintext', label: 'Plain Text', extension: '.txt', highlighter: 'plaintext' }
];

export const DEFAULT_LANGUAGE_ID = 'sql';

export function getLanguageById(id) {
  return LANGUAGES.find((lang) => lang.id === id) || LANGUAGES[LANGUAGES.length - 1];
}
