import { useState } from 'react';
import type { Bootstrap, Settings } from '../types';
import StartupSetup from './StartupSetup';
import type { OpenCeFlavor } from '../runtimeWorkbench';
import { STARTER_PATHS } from '../firstRun';
import type { StarterDestination, StarterId } from '../firstRun';
import { PageTitle } from './ui';
import '../onboarding.css';

export default function GettingStarted({
  data, navigate, onApply, onWalkthrough, onSetupFlavor, onImport, onCreateMap, importing,
}: {
  data: Bootstrap;
  navigate: (target: StarterDestination) => void;
  onApply: (settings: Settings) => Promise<void>;
  onWalkthrough: () => void;
  onSetupFlavor: (flavor: OpenCeFlavor) => void;
  onImport: () => void;
  onCreateMap: () => void;
  importing: boolean;
}) {
  const [selected, setSelected] = useState<StarterId>('inspect');
  const path = STARTER_PATHS.find(item => item.id === selected)!;
  return (
    <div className="analysis-page gs-get-started">
      <PageTitle title="Start here" actions={<>
        <button onClick={onWalkthrough}>Start guided walkthrough</button>
        <button onClick={() => navigate('features')}>Explore Spark features &amp; workflows</button>
      </>} />
      <StartupSetup data={data} onApply={onApply} navigate={navigate} onSetupFlavor={onSetupFlavor}
        onImport={onImport} importing={importing}>
        <section className="gs-project-paths" aria-labelledby="gs-project-paths-title">
          <h2 id="gs-project-paths-title">What do you want to do?</h2>
          <div className="gs-starter-picker" role="group" aria-label="Choose a project goal">
            {STARTER_PATHS.map(item => (
              <button key={item.id} type="button" aria-pressed={selected === item.id} onClick={() => setSelected(item.id)}>
                {item.title}
              </button>
            ))}
          </div>
          <div className="gs-starter-content">
            <p>{path.description}</p>
            <div className="analysis-actions">
              {path.actions.map(({ label, target }) => (
                <button key={label} type="button" className="small-button" disabled={importing && (target === 'import' || target === 'create-map')}
                  onClick={target === 'import' ? onImport : target === 'create-map' ? onCreateMap : () => navigate(target)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        </section>
      </StartupSetup>
    </div>
  );
}
