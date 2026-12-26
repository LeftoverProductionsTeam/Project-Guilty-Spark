import {useState} from 'react';

// Keep the original texts together in this on-demand chunk, including in portable builds.
const bundled = import.meta.glob<string>([
  '../../docs/licenses/*.txt',
  '../../docs/DEPENDENCY_LICENSES.json',
  '../../LICENSE',
  '../../THIRD_PARTY_NOTICES.md',
  '../../COMMUNITY_CREDITS.md',
  '../../CONTRIBUTORS.md',
  '../../scripts/patches/README.md',
  '../../docs/research/LICENSE-HaloCheckpointManager.txt',
], {eager: true, query: '?raw', import: 'default'});
const files = new Map(Object.entries(bundled).map(([key, text]) => [key.replace(/^(?:\.\.\/)+/, ''), text]));
const inventory = 'docs/DEPENDENCY_LICENSES.json';
const documents = ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'COMMUNITY_CREDITS.md', 'CONTRIBUTORS.md',
  'docs/research/LICENSE-HaloCheckpointManager.txt', 'scripts/patches/README.md', inventory];
type Entry = {title: string; paths: string[]; license?: string; source?: string; standardOnly?: boolean};
type Package = {name: string; version: string; ecosystem: string; license?: string | null; notices: string[]};

function packageEntries(): Entry[] | null {
  try {
    const data = JSON.parse(files.get(inventory) ?? '');
    const sources=new Map<string,string>();
    for(const row of data.upstreamNotices)for(const id of row.packages)sources.set(id,row.source);
    return data.packages.map((pkg: Package) => {
      const standard = !pkg.notices.length && pkg.license?.split(' OR ').map(id=>data.standardTexts[id]).find(Boolean);
      return {
        title: pkg.name + ' ' + (pkg.version || 'unknown version') + ' (' + pkg.ecosystem + ')',
        license: pkg.license || 'Unknown',
        paths: standard ? [standard] : pkg.notices,
        standardOnly: !!standard,
        source: sources.get(pkg.name+'@'+pkg.version),
      };
    });
  } catch {
    return null;
  }
}

const packages = packageEntries();
const entries: Entry[] = [...documents.map(title => ({title, paths: [title]})), ...(packages ?? [])];
const indexed = new Set(entries.flatMap(entry => entry.paths));
for (const path of files.keys()) {
  if (!indexed.has(path)) entries.push({title: path, paths: [path]});
}
// Search copyright holders once per unique file, even when packages share a notice.
const searchable = new Map(Array.from(files, ([path, text]) => [path, text.toLowerCase()]));

export default function DependencyNotices() {
  const [query, setQuery] = useState('');
  const [choice, setChoice] = useState(0);
  const [notice, setNotice] = useState<number | null>(null);
  const term = query.trim().toLowerCase();
  const hits = new Set<string>();
  if (term) {
    for (const [path, text] of searchable) {
      if (path !== inventory && text.includes(term)) hits.add(path);
    }
  }
  const matches = !term ? entries : [
    ...entries.filter(entry => entry.title.toLowerCase().includes(term)),
    ...entries.filter(entry => !entry.title.toLowerCase().includes(term)
      && (entry.license?.toLowerCase().includes(term) || entry.paths.some(path => hits.has(path)))),
  ];
  const selected = matches[choice];
  const fileIndex = notice ?? Math.max(0, selected?.paths.findIndex(path => hits.has(path)) ?? -1);
  const path = selected?.paths[fileIndex];
  const text = files.get(path);
  return <section className="gs-thanks-panel gs-notice-reader" aria-label="Bundled notices">
    <p>Search by name, version or license. The inventory includes development tools and platform dependencies.</p>
    {!packages && <p role="alert">The package inventory is unavailable. You can still read the bundled files individually.</p>}
    <div className="gs-notice-controls">
      <label>Search licenses and notices
        <input type="search" value={query} onChange={event => {
          setQuery(event.target.value);
          setChoice(0);
          setNotice(null);
        }}/>
      </label>
      {selected && <label>Document or package
        <select value={choice} onChange={event => {
          setChoice(Number(event.target.value));
          setNotice(null);
        }}>
          {matches.map((entry, index) => <option key={index} value={index}>{entry.title}</option>)}
        </select>
      </label>}
      {selected?.paths.length > 1 && <label>Notice file
        <select value={fileIndex} onChange={event => setNotice(Number(event.target.value))}>
          {selected.paths.map((file, index) => <option key={index} value={index}>{index + 1}. {file}</option>)}
        </select>
      </label>}
    </div>
    {!selected ? <p role="status">No matching documents or packages.</p> : <>
      {selected.license && <p>Declared license <strong>{selected.license}</strong></p>}
      {selected.standardOnly && <small>Standard license terms only. No package-specific notice was found.</small>}
      {selected.source && <small>Upstream notice · {selected.source}</small>}
      {path && <small>{path}</small>}
      {text ? <pre key={path} tabIndex={0}>{text}</pre>
        : <p role="status">{path ? 'This file is missing or empty in this build.' : 'No notice text is bundled for this package.'}</p>}
    </>}
  </section>;
}
