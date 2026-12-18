import { lazy, Suspense } from 'react';
import { BookOpen, ExternalLink, GraduationCap, Radio, Search } from 'lucide-react';
import type { MapInspection, Project, Settings, Workspace } from '../types';
import type { LearningSection } from '../workflowHistory';
import HowTo from './HowTo';
import ExternalBrowserLink from './ExternalBrowserLink';
import { fieldLogs } from '../learningFieldLogs';
import { useMapState } from '../mapSession';
import { type FeatureNavigation, readFeatureGuide } from '../featureWorkflow';
import '../learningCenter.css';

const Academy = lazy(() => import('./Academy'));
const sections: { id: LearningSection; label: string; icon: typeof BookOpen }[] = [
  { id: 'guides', label: 'Guides', icon: BookOpen },
  { id: 'logs', label: 'Field logs', icon: Radio },
  { id: 'glossary', label: 'Glossary', icon: Search },
  { id: 'academy', label: 'Academy', icon: GraduationCap },
];

export default function LearningCenter({ project, inspection, settings, section, onSection, navigate }: {
  project: Project | null;
  inspection: MapInspection | null;
  settings: Partial<Settings>;
  section: LearningSection;
  onSection: (section: LearningSection) => void;
  navigate: FeatureNavigation;
}) {
  return <div className="analysis-page learning-center">
    <div className="learning-navigation">
      <div role="tablist" aria-label="Learning sections">
        {sections.map(({ id, label, icon: Icon }, index) => <button key={id} role="tab"
          id={`learning-${id}-tab`} aria-controls="learning-content" aria-selected={section === id}
          tabIndex={section === id ? 0 : -1} onClick={() => onSection(id)} onKeyDown={event => {
            const next = event.key === 'ArrowRight' ? (index + 1) % sections.length
              : event.key === 'ArrowLeft' ? (index + sections.length - 1) % sections.length
                : event.key === 'Home' ? 0 : event.key === 'End' ? sections.length - 1 : -1;
            if (next < 0) return;
            event.preventDefault(); onSection(sections[next].id);
            document.getElementById(`learning-${sections[next].id}-tab`)?.focus();
          }}><Icon size={14} />{label}</button>)}
      </div>
      <div className="learning-navigation-tools">
        {project&&<small className="learning-map-context">Using {project.title}</small>}
        <button onClick={() => navigate('features')}>Features &amp; workflows</button>
      </div>
    </div>
    <section role="tabpanel" id="learning-content" aria-labelledby={`learning-${section}-tab`}>
      {section === 'academy' ? <Suspense fallback={<p role="status">Loading lessons…</p>}>
        <Academy embedded project={project} inspection={inspection} settings={settings} navigate={navigate} />
      </Suspense> : section === 'logs' ? <FieldLogs navigate={navigate}/> : <HowTo section={section} navigate={navigate} project={project} openGlossary={()=>onSection('glossary')} />}
    </section>
  </div>;
}

const topics = [...new Set(fieldLogs.map(log=>log.topic))];

function FieldLogs({navigate}: {navigate:(workspace: Workspace)=>void}) {
  const [query, setQuery] = useMapState('global','learning.logSearch','');
  const [topic, setTopic] = useMapState('global','learning.logTopic','All');
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const logs = fieldLogs.filter(log=>(topic==='All'||log.topic===topic)
    && words.every(word=>[log.title,log.takeaway,log.source,log.topic,log.type].join(' ').toLowerCase().includes(word)));

  return <div className="learning-field-logs">
    <div className="learning-search">
      <input aria-label="Search field logs" type="search" placeholder="Find a tutorial, tool, or technique…"
        value={query} maxLength={120} onChange={event=>setQuery(event.target.value)}/>
      <select aria-label="Field log topic" value={topic} onChange={event=>setTopic(event.target.value)}>
        <option value="All">All topics</option>
        {topics.map(item=><option key={item}>{item}</option>)}
      </select>
    </div>
    <div className="learning-log-grid">
      {logs.map(log=><article className="analysis-card learning-log" key={log.title}>
        <small>{log.type} · {log.topic}</small>
        <h2>{log.title}</h2>
        <p>{log.takeaway}</p>
        <div className="learning-log-actions">
          <button onClick={()=>readFeatureGuide(log.guide,navigate)}>Spark guide</button>
          <ExternalBrowserLink href={log.url}>{log.source} <ExternalLink size={12}/></ExternalBrowserLink>
        </div>
      </article>)}
    </div>
    {!logs.length&&<p role="status">No matching field logs. <button onClick={()=>{setQuery('');setTopic('All');}}>Show all logs</button></p>}
  </div>;
}
