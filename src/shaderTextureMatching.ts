/** Read-only, exact-match local texture attribution.
 * No image data, file paths or copyrighted pixels enter saved projects.
 * Match a shader's verified bitmap dependency first; otherwise match only its
 * exact unique shader basename. Never fuzzy-guess or silently choose duplicates.
 */
import type { MapInspection, Tag } from './types';

export interface LocalTextureCandidate {
  name: string;
  webkitRelativePath?: string;
  size: number;
}
export interface ShaderTextureMatch {
  shaderTagId: number;
  fileIndex: number;
  method: 'bitmap-dependency' | 'shader-basename';
  expectedPath: string;
}
export interface ShaderTextureMatches {
  assignments: ShaderTextureMatch[];
  skipped: { shaderTagId: number; reason: string }[];
}
const extensions = /\.(dds|png|jpe?g|webp)$/i;
const maxFiles = 256;
const maxBatchBytes = 256 * 1024 * 1024;
const safeName = (s: string) => s.trim().replace(/\\/g,'/').replace(/^\/+/, '').replace(/\/+$/, '').toLowerCase();
const stem = (s: string) => safeName(s).replace(extensions, '');
const basename = (s: string) => s.split('/').at(-1) ?? '';
const isSourceFile = (s: LocalTextureCandidate) => extensions.test(s.name) &&
  Number.isSafeInteger(s.size) && s.size > 0 && s.size <= 96*1024*1024;
const shaderClasses = new Set(['senv', 'soso', 'swat', 'sgla', 'schi', 'scex', 'sotr', 'smet', 'spla', 'shdr']);
export const isMaterialShader = (kind:string) => shaderClasses.has(kind);
const primaryLabel = /^(?:base map|base texture|diffuse map|diffuse texture|primary map|albedo map|bitmap)$/i;
const validPath = (path: string) => path.split('/').every(part => part && part !== '.' && part !== '..');

// Keep collisions explicit. A later entry must never win by insertion order.
function indexUnique<T>(index: Map<string, T | null>, key: string, value: T) {
  index.set(key, index.has(key) ? null : value);
}

/** A file is uniquely identified only by its exact normalized path or unique basename. */
export function matchLocalShaderTextures(
  inspection: Pick<MapInspection, 'tags'>,
  shaderTagIds: readonly number[],
  files: readonly LocalTextureCandidate[],
): ShaderTextureMatches {
  if (files.length > maxFiles || files.reduce((n, f) => n + f.size, 0) > maxBatchBytes)
    throw new Error('Choose no more than 256 local images totaling 256 MiB.');
  const byBase = new Map<string, number | null>();
  const byPath = new Map<string, number | null>();
  files.forEach((f, index) => {
    if (!isSourceFile(f)) return;
    const base = stem(f.name);
    const relative = safeName(f.webkitRelativePath ?? '');
    if (!validPath(base) || (relative && (!validPath(relative) || basename(relative) !== safeName(f.name)))) return;
    indexUnique(byBase, base, index);
    // The selected directory can add arbitrary leading folders. Index only
    // complete folder suffixes; a bare filename cannot disambiguate a tag.
    for (let suffix = stem(relative); suffix.includes('/'); suffix = suffix.slice(suffix.indexOf('/') + 1))
      indexUnique(byPath, suffix, index);
  });
  const requested = new Set(shaderTagIds);
  const tags = new Map<number, Tag | null>();
  const paths = new Map<string, Tag | null>(), names = new Map<string, Tag | null>();
  for (const tag of inspection.tags) {
    tags.set(tag.id, tags.has(tag.id) ? null : tag);
    if (tag.class !== 'bitm' && !shaderClasses.has(tag.class)) continue;
    const path = stem(tag.path);
    indexUnique(paths, tag.class + ':' + path, tag);
    if (tag.class === 'bitm' || requested.has(tag.id))
      indexUnique(names, tag.class + ':' + basename(path), tag);
  }
  const identified = (t: Tag) => validPath(stem(t.path)) && paths.get(t.class + ':' + stem(t.path)) === t;
  const exactOwners = new Map<number, Tag | null>(), fallbackOwners = new Map<number, Tag | null>();
  function resolve(shaderTagId: number) {
    const shader = tags.get(shaderTagId);
    if (!shader || !shaderClasses.has(shader.class) || !identified(shader))
      return 'Missing or ambiguous shader datum, class or path';
    const status = shader.primaryBitmapStatus;
    if (status != null && status !== 'resolved')
      return `Native shader bitmap attribution is ${status}; choose a source image manually`;
    // Count declarations before resolving them. A broken second primary
    // reference cannot turn the first one into a verified unique match.
    const refs = shader.references ?? [];
    const primary = refs.filter(r => primaryLabel.test(r.label.trim()));
    let owner = shader;
    if (primary.length) {
      const bitmap = tags.get(primary[0].targetId);
      if (primary.length !== 1 || primary[0].class !== 'bitm' || bitmap?.class !== 'bitm' || !identified(bitmap))
        return 'Missing, invalid or ambiguous primary bitmap dependency';
      owner = bitmap;
    } else if (status === 'resolved' || refs.some(r => r.class === 'bitm' || tags.get(r.targetId)?.class === 'bitm')) {
      return 'No verified base map for the declared bitmap dependencies; select manually';
    }
    const path = stem(owner.path), name = basename(path);
    const exact = byPath.has(path);
    if (!exact && names.get(owner.class + ':' + name) !== owner)
      return 'Shared basename across different Halo tag paths; exact relative path required';
    const fileIndex = exact ? byPath.get(path) : byBase.get(name);
    if (fileIndex == null) return fileIndex === null ? 'Ambiguous local texture filenames' : 'No exact local image match';
    const owners = exact ? exactOwners : fallbackOwners;
    if (owners.get(fileIndex) !== owner) owners.set(fileIndex, owners.has(fileIndex) ? null : owner);
    const match: ShaderTextureMatch = { shaderTagId, fileIndex, expectedPath: owner.path,
      method: owner === shader ? 'shader-basename' : 'bitmap-dependency' };
    return { owner, match };
  }
  const results = Array.from(requested, shaderTagId => ({ shaderTagId, result: resolve(shaderTagId) }));
  const assignments: ShaderTextureMatch[] = [], skipped: ShaderTextureMatches['skipped'] = [];
  for (const { shaderTagId, result } of results) {
    if (typeof result === 'string') {
      skipped.push({ shaderTagId, reason: result });
      continue;
    }
    // A verified shared bitmap may supply multiple shaders. Never let an
    // unrelated basename claim the same file as an exact folder match.
    const { match, owner } = result;
    const owners = exactOwners.has(match.fileIndex) ? exactOwners : fallbackOwners;
    if (owners.get(match.fileIndex) === owner) assignments.push(match);
    else skipped.push({ shaderTagId, reason: 'Local image matches unrelated tags; choose manually' });
  }
  return {assignments,skipped};
}
