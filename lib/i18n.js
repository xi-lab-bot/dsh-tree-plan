// Book text is bilingual by convention: `title`/`text` are the canonical
// strings, and `title_zh`/`text_zh` hold the Chinese variant. A node that has
// no translation for a language falls back to the canonical string, so the
// plugin works with single-language books too.
//
// The agent language and the user (panel) language are configured separately:
// the tree the agent reads uses the agent language; the sidebar can render the
// same state in the user language.

export const LANGS = new Set(['en', 'zh']);

export function normalizeLang(value, fallback = 'en') {
  return LANGS.has(value) ? value : fallback;
}

export function resolveTitle(node, lang = 'en') {
  if (node === null || node === undefined) return '';
  if (lang === 'zh' && typeof node.title_zh === 'string' && node.title_zh.length > 0) return node.title_zh;
  return node.title ?? '';
}

export function resolveText(node, lang = 'en') {
  if (node === null || node === undefined) return '';
  if (lang === 'zh' && typeof node.text_zh === 'string') return node.text_zh;
  return node.text ?? '';
}

export function resolveName(tree, lang = 'en') {
  if (tree === null || tree === undefined) return '';
  if (lang === 'zh' && typeof tree.name_zh === 'string' && tree.name_zh.length > 0) return tree.name_zh;
  return tree.name ?? '';
}
