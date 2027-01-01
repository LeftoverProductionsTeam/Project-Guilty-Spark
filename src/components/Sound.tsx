import { useEffect, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { call } from '../api';
import type { Asset, SoundInspection } from '../types';
import type { CueName, LocalCueReference } from '../interfacePreferences';
import { Notice } from './ui';
import SoundAudition from './SoundAudition';
import {useTextureResourceScope} from '../textureResourceScope';
import '../soundInspector.css';

export default function Sound({ projectId, tagId, sourceHash = '', onAssign, onResources, active = true,
  assets = [], replacement, onImport, onReplace,
}: {
  projectId: string; tagId: number; sourceHash?: string;
  onAssign?: (cue: CueName, ref: LocalCueReference) => void; onResources?: () => void; active?: boolean;
  assets?: Asset[]; replacement?: string[]; onImport?: () => Promise<void>; onReplace?: (assetIds: string[]) => void;
}) {
  const [inspection, setInspection] = useState<SoundInspection | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected,setSelected]=useState(''),[repeat,setRepeat]=useState(false),[volume,setVolume]=useState(.65);
  const [singleSegment,setSingleSegment]=useState(false);
  const [choice, setChoice] = useState('');
  const [importing, setImporting] = useState(false);
  const resources=useTextureResourceScope(projectId);
  const request = useRef(0);
  useEffect(() => {
    const token = ++request.current;
    setInspection(null);
    setSelected('');
    setSingleSegment(false);
    setError('');
    setBusy(true);
    call<SoundInspection>('inspect_sound', { projectId, tagId })
      .then((result) => {
        if (request.current !== token) return;
        if(sourceHash&&result.sourceSha256!==sourceHash)throw Error('Sound source changed; reopen this map.');
        setInspection(result);
        const sample=result.permutations.find(p=>p.available&&p.chainStart)??result.permutations.find(p=>p.available)??result.permutations[0];
        if(sample)setSelected(`${sample.pitchRange}:${sample.permutation}`);
      })
      .catch((e) => {
        if (request.current === token) setError(String(e));
      })
      .finally(() => {
        if (request.current === token) setBusy(false);
      });
    return () => {
      ++request.current;
    };
  }, [projectId, tagId, sourceHash, resources]);
  const sample=inspection?.permutations.find(p=>`${p.pitchRange}:${p.permutation}`===selected);
  const linked=sample?.available&&sample.nextPermutation!=null;
  const followChain=!!linked&&!singleSegment;
  return (
    <section className="analysis-card sound-inspector">
      <div className="sound-preview-strip">
        <Volume2 size={16} aria-hidden />
        <select aria-label="Sound sample" value={selected} disabled={busy||!inspection?.permutations.length} onChange={event=>setSelected(event.target.value)}>
          {!sample&&<option value="">{busy?'Reading sound…':'No decoded samples'}</option>}
          {inspection?.permutations.map(p=><option key={`${p.pitchRange}:${p.permutation}`} value={`${p.pitchRange}:${p.permutation}`}>
            {p.name||`Range ${p.pitchRange} / ${p.permutation}`}{p.durationSeconds!==null?` · ${p.durationSeconds.toFixed(2)} s`:''}
          </option>)}
        </select>
        {sample?.available&&<SoundAudition key={`${projectId}:${tagId}:${selected}:${resources}:${followChain}`} label={followChain?'Play linked sound':'Play sample'} volume={volume} repeat={repeat} enabled={active}
          tracks={async()=>[{projectId,tagId,inspection:inspection!,followChain,sourceHash:sourceHash||inspection!.sourceSha256,pitchRange:sample.pitchRange,permutation:sample.permutation}]}/>}
      </div>
      {linked&&<label><input type="checkbox" checked={singleSegment} onChange={event=>setSingleSegment(event.target.checked)}/> Preview this segment only</label>}
      {busy && <p role="status">Loading sound…</p>}
      {error && <Notice>{error}</Notice>}
      {inspection&&!sample?.available&&<Notice>{sample?.reason??inspection.warnings[0]??'No playable sample. Connect this map’s original sound resources.'}</Notice>}
          {onAssign && sample?.available && sample.sha256 && <div className="sound-assign">
            <small>{linked?'Assign this segment only to a menu event':'Assign to menu event'}</small>
            {([['select', 'Navigate'], ['confirm', 'Confirm'], ['warning', 'Warning']] as const).map(([cue, label]) => (
              <button key={cue} type="button" className="small-button" onClick={() => onAssign(cue, {
                projectId, tagId, pitchRange: sample.pitchRange, permutation: sample.permutation, sampleSha256:sample.sha256!,
                sourceHash:sourceHash||inspection!.sourceSha256, label: `${sample.name || `Tag ${tagId}`} (${label})`,
              })}>{label}</button>
            ))}
          </div>}
      {onImport&&onReplace&&<section aria-label="Native sound replacement">
        <h3>Custom permutations</h3>
        <div className="sound-preview-strip">
          <select aria-label="Imported audio clip" value={choice} onChange={event=>setChoice(event.target.value)}>
            <option value="">Choose a clip</option>
            {assets.filter(asset=>!replacement?.includes(asset.id)).map(asset=><option key={asset.id} value={asset.id}>{asset.name}</option>)}
          </select>
          <button type="button" disabled={!choice || (replacement?.length??0)>=8} onClick={()=>{
            onReplace([...(replacement??[]),choice]);
            setChoice('');
          }}>{replacement?.length?'Add permutation':'Replace sound'}</button>
          <button type="button" disabled={importing} onClick={async()=>{
            setImporting(true);
            try { await onImport(); } finally { setImporting(false); }
          }}>Import WAV…</button>
        </div>
        {choice&&assets.some(asset=>asset.id===choice)&&<SoundAudition label="Preview imported clip" volume={volume} repeat={repeat}
          enabled={active} tracks={async()=>[{projectId,customSound:{assetId:choice,sha256:assets.find(asset=>asset.id===choice)!.sha256}}]}/>}
        {!!replacement?.length&&<ol aria-label="Replacement permutations">
          {replacement.map(id=>{
            const asset=assets.find(asset=>asset.id===id);
            return <li key={id} className="sound-preview-strip">
              <span>{asset?.name??'Missing clip'}</span>
              {asset&&<SoundAudition label={'Preview '+asset.name} volume={volume} repeat={repeat} enabled={active}
                tracks={async()=>[{projectId,customSound:{assetId:id,sha256:asset.sha256}}]}/>}
              <button type="button" aria-label={'Remove '+(asset?.name??'clip')}
                onClick={()=>onReplace(replacement.filter(value=>value!==id))}>Remove</button>
            </li>;
          })}
          <li><button type="button" onClick={()=>onReplace([])}>Restore original sound</button></li>
        </ol>}
        <small>Custom clips replace the original permutations in the next native map export. Every object using this sound tag receives the change.</small>
      </section>}
      <details className="sound-preview-details">
        <summary>Sample details &amp; options</summary>
        {sample&&<small>{sample.format} · {sample.channels} channel(s) · {sample.sampleRate} Hz · {sample.byteLength.toLocaleString()} bytes · {sample.embedded?'Embedded sample':'Verified shared resource'}</small>}
        <div className="sound-preview-options">
          <label><input type="checkbox" checked={repeat} onChange={event=>setRepeat(event.target.checked)}/> Repeat sample</label>
          <label>Preview volume <input aria-label="Sound preview volume" type="range" min="0" max="1" step=".01" value={volume} onChange={event=>setVolume(Number(event.target.value))}/></label>
        </div>
        {onResources&&<button className="small-button" onClick={onResources}>Locate Halo Sounds folder</button>}
        {inspection?.warnings.map((value,i)=><p className="subtle" key={i}>{value}</p>)}
        <small>Audition is independent of map mute. Repeat and volume here do not change Halo’s sound tags, classes or looping tracks.</small>
      </details>
    </section>
  );
}
