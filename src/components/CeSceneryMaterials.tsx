import { useEffect, useMemo, useRef, useState } from 'react';
import { ceShaderChoices, ceShaderPath, type CeMapShaders } from '../ceScenery';
import type { Asset } from '../types';
import { Notice } from './ui';

type ReduceScenery = (targetTriangles: number, maxError: number, signal: AbortSignal) => Promise<void>;

function ReduceCopy({ triangles, onReduce }: { triangles: number; onReduce: ReduceScenery }) {
  const [target, setTarget] = useState('4096');
  const [percent, setPercent] = useState('1');
  const [status, setStatus] = useState<'idle' | 'running' | 'cancelling'>('idle');
  const busy = status !== 'idle';
  const [error, setError] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
  }, []);
  const validTarget = Number.isInteger(Number(target)) && Number(target) >= 4 && Number(target) <= 4096;
  const validError = Number(percent) > 0 && Number(percent) <= 100;
  async function reduce() {
    if (pending.current || !validTarget || !validError) return;
    const task = new AbortController();
    pending.current = task;
    setStatus('running');
    setError('');
    try {
      await onReduce(Number(target), Number(percent) / 100, task.signal);
    } catch (reason) {
      if (!task.signal.aborted) setError((reason instanceof Error ? reason.message : String(reason ?? '')) ||
        'Check that the OBJ is closed and has complete UVs, then try again.');
    } finally {
      if (pending.current === task) {
        pending.current = null;
        setStatus('idle');
      }
    }
  }
  return <div style={{display:'grid',gap:4,minWidth:0}}>
    <strong>{triangles.toLocaleString()} triangles · CE limit 4,096</strong>
    <small>Only this placement uses the copy. Undo restores the original and keeps the new OBJ in the Asset Library.</small>
    <div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:6}}>
      <label>Target triangles
        <input type="number" style={{width:'100%'}} min={4} max={4096} step={1} value={target} disabled={busy}
          aria-invalid={!validTarget} onChange={event => setTarget(event.target.value)}/>
      </label>
      <label>Max error (%)
        <input type="number" style={{width:'100%'}} min={0} max={100} step="any" value={percent} disabled={busy}
          aria-invalid={!validError} onChange={event => setPercent(event.target.value)}/>
      </label>
    </div>
    {!validTarget ? <small role="alert">Enter a whole number from 4 to 4,096.</small>
      : !validError ? <small role="alert">Enter a percentage above 0 and up to 100.</small>
      : <small>Lower error preserves more detail and may prevent reaching the target.</small>}
    <button type="button" disabled={busy || !validTarget || !validError} onClick={reduce}>Create simplified copy</button>
    {busy && <div className="button-row">
      <small role="status">{status === 'running' ? 'Simplifying mesh…' : 'Cancelling…'}</small>
      <button type="button" className="small" disabled={status === 'cancelling'} onClick={() => {
        setStatus('cancelling');
        pending.current?.abort();
      }}>Cancel</button>
    </div>}
    {error && <small role="alert" style={{overflowWrap:'anywhere'}}>{error}</small>}
  </div>;
}

function ShaderField({ material, value, choices, assign, shaderId, preview, onOpenShader }: {
  shaderId?: number; preview: string; onOpenShader?: (id: number) => void;
  material: string; value: string; choices: ReturnType<typeof ceShaderChoices>; assign: (path: string) => void;
}) {
  const [custom, setCustom] = useState(!!value && !choices.some(([path]) => path === value));
  const [error, setError] = useState('');
  return <div style={{display:'grid',gap:4,minWidth:0}}>
    <label style={{overflowWrap:'anywhere'}}>{material}
      <select aria-label={'Halo shader for ' + material} value={custom ? '__custom__' : value}
        style={{width:'100%',minWidth:0}} title={value || 'Choose a shader from this map or enter its path in the editable tags.'}
        onChange={event => {
          const path = event.target.value;
          setError('');
          setCustom(path === '__custom__');
          if (path !== '__custom__') assign(path);
        }}>
        <option value="">Unassigned</option>
        <option value="__custom__">Enter a source tag path…</option>
        {choices.map(([path, kind]) => <option key={path} value={path}>{path} · {kind === 'soso' ? 'Model' : 'Environment'}</option>)}
      </select>
    </label>
    {custom && <input type="text" aria-label={'Shader path for ' + material} defaultValue={value}
      placeholder="levels/example/shaders/stone" aria-invalid={!!error}
      onKeyDown={event => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') { event.currentTarget.value = value; setError(''); event.currentTarget.blur(); }
      }}
      onBlur={event => {
        if (event.target.value === value) return;
        try {
          const path = ceShaderPath(event.target.value);
          event.target.value = path;
          setError('');
          assign(path);
        } catch (problem) { setError(String(problem)); }
      }}/>}
    {value && <div className="button-row">
      <small>{preview}</small>
      {shaderId != null && onOpenShader && <button type="button" className="small"
        aria-label={'Edit shared shader for ' + material} title="Open this shared material in the Tag editor"
        onClick={() => onOpenShader(shaderId)}>Edit shader</button>}
    </div>}
    {error && <small role="alert">{error} Assignment unchanged.</small>}
  </div>;
}

export default function CeSceneryMaterials({ asset, shaders, paths, assign, disabled, setupRequired, textures, textured, onOpenShader, onReduce }: {
  asset: Asset; shaders: CeMapShaders; paths?: Record<string,string>;
  onReduce?: ReduceScenery;
  textures: Readonly<Record<number,unknown>>; textured: boolean; onOpenShader?: (id: number) => void;
  assign: (material: string, path: string) => void; disabled: boolean; setupRequired: boolean;
}) {
  const choices = useMemo(() => ceShaderChoices(shaders), [shaders]);
  const binding = (material: string) => paths && Object.hasOwn(paths, material) ? paths[material] : '';
  const count = asset.materials.filter(binding).length;
  return <fieldset data-asset-id={asset.id} disabled={disabled} style={{minWidth:0,display:'grid',gap:'var(--gs-ui-gap)'}}>
    <legend>CE scenery materials</legend>
    <small>{count}/{asset.materials.length} assigned · Applies to every placement of this model.</small>
    {setupRequired && <Notice tone="warning">In Build &amp; playtest, set the CE target to MCC H1A kit and connect the kit, Invader and matching editable CE tags.</Notice>}
    {asset.kind === 'obj' && asset.hasUvs && asset.triangles > 4096 && onReduce ?
      <ReduceCopy key={asset.id} triangles={asset.triangles} onReduce={onReduce}/> :
      (!asset.hasUvs || asset.triangles > 4096 || asset.vertices > 65535) &&
      <Notice tone="warning">Reimport a closed mesh with complete UVs, up to 4,096 triangles and 65,535 vertices.</Notice>}
    {asset.materials.map(name => {
      const path = binding(name);
      const tag = shaders.get(path);
      const preview = tag === null ? 'Multiple shaders share this path. Choose a unique shader.'
        : !tag ? 'Source tags only. No preview in this map.'
        : !asset.hasUvs ? 'Add UVs to preview this material.'
        : !textured ? 'Switch to Textured to preview.'
        : textures[tag.id] ? 'Map texture ready' : 'Map texture unavailable or loading';
      return <ShaderField key={JSON.stringify([asset.id,name,path])} material={name} value={path}
        choices={choices} assign={value => assign(name,value)} shaderId={tag?.id}
        preview={preview} onOpenShader={onOpenShader}/>;
    })}
    <small>Use a model or environment shader with a unique filename in your editable tags. The build checks the shader sources, UVs and closed collision mesh.</small>
  </fieldset>;
}
