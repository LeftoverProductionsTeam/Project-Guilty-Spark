import {createPortal} from 'react-dom';
import { useEffect, useState } from 'react';
import { native } from '../api';
import type { Bootstrap } from '../types';
import type { ForgeAsset } from '../forge';
import { hasHomeModels,preloadHomeModels,preloadHomeCharacter } from '../homeShowcase';
import {characterChoice,characterFromChoice,homeCharacters,matchesHomeCharacter} from '../homeCharacters';
import NativeModelPreview from './NativeModelPreview';
import {useMapState} from '../mapSession';
import {sourceSurfaceEnvironment} from '../environment';
import {showcaseKey} from './ShowcaseChoice';
import {useWorkspaceActivity} from './WorkspaceActivity';

// Home is a studio display, rather than an actor at the source map's sky origin.
// Reuse neutral inspection lighting; native materials and map views stay intact.
const homeLighting=sourceSurfaceEnvironment();

export default function HomeModel({ data,busy,picker,controls }: { data: Bootstrap;busy:boolean;picker:boolean;controls:HTMLElement }) {
  const {active}=useWorkspaceActivity();
  const [selection,setSelection]=useMapState('global','home.model','automatic');
  const [models, setModels] = useState<ForgeAsset[]>([]),
    [selectedModel,setSelectedModel]=useState<ForgeAsset|null>(null),
    [message, setMessage] = useState('Loading Halo models…');
  useEffect(() => {
    let alive = true;
    if (!native) {
      setMessage('Connect Halo to preview a character.');
      return;
    }
    if(!active||busy)return;
    function loadCharacter(){
      setMessage('Loading character…');
      const character = characterFromChoice(selection);
      void preloadHomeModels(data).then(choices => {
        if (!alive) return;
        setModels(choices);
        if (!character && !choices.length) setMessage('Link a campaign maps folder to preview characters.');
      }).catch(() => {
        if (alive && !character) setMessage('Halo models unavailable.');
      });
      if (character) {
        void preloadHomeCharacter(data, character).then(asset => {
          if (!alive) return;
          setSelectedModel(asset);
          if (!asset) setMessage(character === "johnson"
            ? 'Johnson’s standing idle is unavailable.'
            : 'Link a campaign maps folder to preview this character.');
        }).catch(() => {
          if (!alive) return;
          setSelectedModel(null);
          setMessage('Character preview unavailable.');
        });
      }
    }
    // A quick visit to open a map should not start reading campaign caches.
    // A cold portrait may open multiple campaign maps. Let the visible map
    // finish first. Explicit portrait selection never waits for that work.
    let timer:ReturnType<typeof setTimeout>|undefined;
    const started=performance.now();
    function startWhenReady(){
      if(!alive)return;
      if(!picker && performance.now()-started<15000 &&
          document.querySelector('.world-layout[data-loading-map="true"]')){
        timer=setTimeout(startWhenReady,250);
        return;
      }
      loadCharacter();
    }
    if(picker || hasHomeModels(data))startWhenReady();
    else timer=setTimeout(startWhenReady,500);
    return () => {alive=false;clearTimeout(timer);};
  }, [data.dataDirectory, data.installation.mccPath,data.settings.preferredHalo,selection,busy,active,picker]);
  const character = characterFromChoice(selection);
  const model = character
    ? selectedModel && matchesHomeCharacter(selectedModel, character) ? selectedModel : null
    : models.find(asset=>showcaseKey(asset)===selection);
  return (
    <div className="home-native-model" data-lighting="studio" data-model-available={!!model}>
      {model ? (
        <NativeModelPreview key={showcaseKey(model)} asset={model} showcase cornerControls={controls}
          monitor={character==='monitor'||/(?:^|[\\/])(?:monitor|343)[\\/]/i.test(model.path)}
          headPortrait={model.class==='bipd' && !/(?:^|[\\/])(?:monitor|343|sentinel|flood[ _-]?(?:carrier|infection))[\\/]/i.test(model.path)} requireAnimation={character === 'johnson'} environment={homeLighting}/>
      ) : (
        createPortal(<small role="status">{message}</small>,controls)
      )}
        {createPortal(<div className="home-model-caption" onClick={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
          <select aria-label="Home model" value={selection==='character:monitor'?'automatic':selection} onChange={event=>setSelection(event.target.value)}>
            <option value="automatic">Guilty Spark · default</option>
            {homeCharacters.filter(c=>c.id!=='monitor').map(c=><option key={c.id} value={characterChoice(c.id)}>{c.label}</option>)}
            <optgroup label="Other local models">{models.map(asset=><option value={showcaseKey(asset)} key={showcaseKey(asset)}>{asset.name}</option>)}</optgroup>
          </select>
        </div>,controls)}
    </div>
  );
}
