import { useState, type ComponentType } from 'react';
import { BookOpen, ExternalLink, HeartHandshake, PlusCircle, Search } from 'lucide-react';
import applicationMonitor from '../../src-tauri/icons/icon.png';
import { COMMUNITY_CREDITS, exportCommunitySuggestions, readCommunitySuggestions, saveCommunitySuggestions, validateCommunitySuggestion } from '../communityCredits';
import type { CommunityCredit } from '../communityCredits';
import ExternalBrowserLink from './ExternalBrowserLink';
import { Notice } from './ui';
import '../communityThanks.css';

const creditGroups: {category: CommunityCredit['category']; label: string}[] = [
  {category: 'Historical community', label: 'Early modding communities'},
  {category: 'Preservation', label: 'Map & tool preservation'},
  {category: 'Toolmaking', label: 'Tools & editors'},
  {category: 'Documentation', label: 'Guides & research'},
  {category: 'Runtime development', label: 'Game runtimes'},
  {category: 'Artwork', label: 'Artwork'},
  {category: 'Interface & rendering', label: 'Interface & rendering'},
];

const sparkRepository = 'https://github.com/LeftoverProductionsTeam/Project-Guilty-Spark';
const projectLinks = [
  {label: 'Guilty Spark on GitHub', url: sparkRepository},
  {label: 'Forerunner on GitHub', url: 'https://github.com/LeftoverProductionsTeam/Project-Forerunner'},
  {label: 'Contributor and source credits', url: sparkRepository + '/blob/master/CONTRIBUTORS.md'},
  {label: 'Spark MIT license', url: sparkRepository + '/blob/master/LICENSE'},
  {label: 'Third-party licenses and notices', url: sparkRepository + '/blob/master/THIRD_PARTY_NOTICES.md'},
];

export default function CommunityThanks() {
  const [suggestions, setSuggestions] = useState(readCommunitySuggestions);
  const [name, setName] = useState('');
  const [contribution, setContribution] = useState('');
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [category, setCategory] = useState<CommunityCredit['category'] | ''>('');
  const [readerOpen, setReaderOpen] = useState(false);
  const [Reader, setReader] = useState<ComponentType | null>(null);
  const [readerError, setReaderError] = useState(false);

  async function toggleReader() {
    setReaderOpen(!readerOpen);
    if (readerOpen || Reader) return;
    setReaderError(false);
    try {
      const {default: Notices} = await import('./DependencyNotices');
      setReader(() => Notices);
    } catch {
      setReaderError(true);
    }
  }

  const terms = filter.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const groups = creditGroups.filter(group => !category || group.category === category)
    .map(group => ({...group, entries: COMMUNITY_CREDITS.filter(entry => entry.category === group.category
      && terms.every(term => `${entry.name} ${entry.contribution} ${entry.category} ${group.label}`.toLowerCase().includes(term)))}))
    .filter(group => group.entries.length);

  function updateSuggestions(next: CommunityCredit[]) {
    try {
      saveCommunitySuggestions(next);
      setSuggestions(next);
      setError('');
      return true;
    } catch (reason) {
      setError(String(reason));
      return false;
    }
  }

  function add() {
    try {
      const entry = validateCommunitySuggestion({name, contribution, url});
      if (updateSuggestions([...suggestions.filter(item => item.id !== entry.id), entry])) {
        setName('');
        setContribution('');
        setUrl('');
      }
    } catch (reason) {
      setError(String(reason));
    }
  }

  function downloadSuggestions() {
    const blob = new Blob([exportCommunitySuggestions(suggestions)], {type: 'application/json'});
    const href = URL.createObjectURL(blob);
    try {
      const link = document.createElement('a');
      link.href = href;
      link.download = 'guilty-spark-community-nominations.json';
      link.click();
    } finally {
      setTimeout(() => URL.revokeObjectURL(href), 3000);
    }
  }

  return <div className="analysis-page gs-community">
    <section className="gs-thanks-intro" aria-labelledby="community-dedication">
      <div className="gs-thanks-message">
        <div>To the Halo modding community</div>
        <h2 id="community-dedication">You made this possible.</h2>
        <p>To everyone who made a map, wrote a tool, saved a forum thread, or helped someone fix their first level. The things you shared are still helping people make Halo their own.</p>
        <p>From the Halo Demo days to the tools people build today, Project Guilty Spark carries a little of that work forward. Thank you.</p>
      </div>
      <div className="gs-thanks-monitor" aria-hidden="true">
        <div className="gs-thanks-circuit">
          <img src={applicationMonitor} alt="" width={256} height={256} draggable={false}/>
        </div>
      </div>
    </section>

    <div className="gs-notice-toggle">
      <button type="button" aria-expanded={readerOpen} onClick={toggleReader}>
        <BookOpen size={14} aria-hidden="true"/> Offline licenses and notices
      </button>
      {readerOpen && (Reader ? <Reader/> : readerError
        ? <Notice tone="error">Could not open the bundled notices. Close and reopen this section to retry.</Notice>
        : <span role="status">Opening notices…</span>)}
    </div>

    <div className="gs-thanks-layout">
      <section className="gs-credits-directory" aria-labelledby="community-contributors">
        <div className="gs-credits-toolbar">
          <h2 id="community-contributors">Community Contributors</h2>
          <label className="gs-credits-search">
            <Search size={14} aria-hidden="true"/>
            <input type="search" value={filter} onChange={event=>setFilter(event.target.value)}
              placeholder="Find a person, project, or contribution…" aria-label="Search community credits"/>
          </label>
        </div>
        <div className="gs-credit-filters" role="group" aria-label="Contribution type">
          <button aria-pressed={!category} onClick={()=>setCategory('')}>All</button>
          {creditGroups.map(group=><button key={group.category} aria-pressed={category===group.category}
            onClick={()=>setCategory(group.category)}>{group.label}</button>)}
        </div>
        <div className="gs-credits-grid" data-focused={groups.length===1}>
          {groups.map(group=><section className="gs-credit-group" key={group.category} aria-label={group.label}>
            <h3>{group.label}</h3>
            {group.entries.map(entry=><article className="gs-credit" key={entry.id}>
              <h4>{entry.name}</h4>
              <p>{entry.contribution}</p>
              <ExternalBrowserLink href={entry.url} aria-label={`Reference for ${entry.name}`}>
                Reference <ExternalLink size={12} aria-hidden="true"/>
              </ExternalBrowserLink>
            </article>)}
          </section>)}
        </div>
        {!groups.length&&<p className="gs-credit-empty" role="status">
          Nobody matches these filters. <button onClick={()=>{setCategory('');setFilter('');}}>Clear filters</button>
        </p>}
      </section>

      <aside className="gs-thanks-sidebar">
        <nav className="gs-thanks-panel gs-project-sources" aria-label="Project sources and licenses">
          <h2><BookOpen size={15} aria-hidden="true"/> Sources &amp; licenses</h2>
          {projectLinks.map(link=><ExternalBrowserLink href={link.url} key={link.url}>
            {link.label} <ExternalLink size={12} aria-hidden="true"/>
          </ExternalBrowserLink>)}
        </nav>

        <section className="gs-thanks-panel" aria-labelledby="community-nominations">
          <h2 id="community-nominations"><HeartHandshake size={16} aria-hidden="true"/> Remember someone</h2>
          <p>Help fill in the credits. Save a nomination with a source. It stays on this device until you export it.</p>
          <form className="gs-nomination-form" noValidate onSubmit={event=>{event.preventDefault();add();}}>
            <label>Creator, group or tool name
              <input maxLength={96} value={name} onChange={event=>setName(event.target.value)}/>
            </label>
            <label>HTTPS reference
              <input type="url" maxLength={400} value={url} onChange={event=>setUrl(event.target.value)} placeholder="https://…"/>
            </label>
            <label>What did they contribute?
              <textarea rows={3} maxLength={280} value={contribution} onChange={event=>setContribution(event.target.value)}/>
            </label>
            <div className="gs-nomination-actions">
              <button type="submit"><PlusCircle size={14} aria-hidden="true"/> Save local nomination</button>
              <button type="button" disabled={!suggestions.length} onClick={downloadSuggestions}>Export nominations</button>
            </div>
            {error&&<Notice tone="error">{error}</Notice>}
          </form>
          {!!suggestions.length&&<div className="gs-local-nominations" aria-label="Local nominations">
            {suggestions.map(item=><article key={item.id}>
              <strong>{item.name}</strong>
              <small>Unverified nomination</small>
              <p>{item.contribution}</p>
              <div className="gs-nomination-actions">
                <ExternalBrowserLink href={item.url}>Source <ExternalLink size={12} aria-hidden="true"/></ExternalBrowserLink>
                <button type="button" aria-label={`Remove nomination for ${item.name}`}
                  onClick={()=>updateSuggestions(suggestions.filter(entry=>entry.id!==item.id))}>Remove</button>
              </div>
            </article>)}
          </div>}
        </section>
      </aside>
    </div>
  </div>;
}
