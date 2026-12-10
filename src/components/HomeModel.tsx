import { useEffect, useState } from 'react';
import { native } from '../api';
import type { Bootstrap } from '../types';
import type { ForgeAsset } from '../forge';
import { preloadHomeModels,preloadHomeCharacter } from '../homeShowcase';
import {characterChoice,characterFromChoice,homeCharacters,matchesHomeCharacter} from '../homeCharacters';
import NativeModelPreview from './NativeModelPreview';
import {useMapState} from '../mapSession';
import {sourceSurfaceEnvironment} from '../environment';
import {showcaseKey} from './ShowcaseChoice';

// Home is a studio display, rather than an actor at the source map's sky origin.
// Reuse neutral inspection lighting; native materials and map views stay intact.
const homeLighting=sourceSurfaceEnvironment();

export default function HomeModel({ data }: { data: Bootstrap }) {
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
    return () => {alive=false;};
  }, [data.dataDirectory, data.installation.mccPath,data.settings.preferredHalo,selection]);
  const character = characterFromChoice(selection);
  const model = character
    ? selectedModel && matchesHomeCharacter(selectedModel, character) ? selectedModel : null
    : models.find(asset=>showcaseKey(asset)===selection);
  return (
    <div className="home-native-model" data-lighting="studio" data-model-available={!!model}>
      {model ? (
        <NativeModelPreview key={showcaseKey(model)} asset={model} showcase requireAnimation={character === 'johnson'} environment={homeLighting}/>
      ) : (
        <span className="model-preview-loading">{message}</span>
      )}
        <div className="home-model-caption">
          <span title="Studio lighting for Home. Map lighting is unchanged.">{model?.name}</span>
          <select aria-label="Home model" value={selection} onChange={event=>setSelection(event.target.value)}>
            <option value="automatic">Guilty Spark · default</option>
            {homeCharacters.map(c=><option key={c.id} value={characterChoice(c.id)}>{c.label}</option>)}
            <optgroup label="Other local models">{models.map(asset=><option value={showcaseKey(asset)} key={showcaseKey(asset)}>{asset.name}</option>)}</optgroup>
          </select>
        </div>
    </div>
  );
}
