import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FolderOpen, Move, Undo2, Redo2, Save, X } from 'lucide-react';
import { call } from '../api';
import './editionMaps.css';

type Source = { path: string; member: string | null };
type Item = { label: string; kind: string; pose: number[] };
type Layout = {
  source: Source;
  game: string;
  scenario: string;
  sha: string;
  objects: Item[];
  palettes: Record<string, [number, string][]>;
  tags: string[];
};
type OpenResult = { map: Layout } | { source: Source; members: string[] };
type Edit = { index: number; after: number[] };
const axes = ['X', 'Y', 'Z', 'Yaw', 'Pitch', 'Roll'];

export default function EditionMaps() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [map, setMap] = useState<Layout>();
  const [disc, setDisc] = useState<Extract<OpenResult, { members: string[] }>>();
  const [pending, setPending] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [input, setInput] = useState(''),
    [query, setQuery] = useState(''),
    [tags, setTags] = useState(false);
  const [index, select] = useState(0),
    [history, setHistory] = useState<Edit[]>([]),
    [step, setStep] = useState(0);
  const [libraryCopy, setLibraryCopy] = useState(false);
  const [armed, setArmed] = useState(false);
  const [page, setPage] = useState(0);
  const edits = useMemo(() => {
    const changed = new Map<number, number[]>();
    for (const { index, after } of history.slice(0, step)) changed.set(index, after);
    for (const [i, pose] of changed)
      if (pose.every((v, j) => v === map?.objects[i].pose[j])) changed.delete(i);
    return changed;
  }, [map, history, step]);
  const item = map?.objects[index],
    pose = edits.get(index) ?? item?.pose;
  const matches = useMemo(() => {
    const names = tags ? map?.tags : map?.objects.map((o) => o.label);
    return (
      names
        ?.map((label, i) => ({ label, i }))
        .filter((o) => o.label.toLowerCase().includes(query.toLowerCase())) ?? []
    );
  }, [map, query, tags]);
  const frame = useMemo(() => {
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    map?.objects.forEach(({ pose }, i) => {
      const [x, y] = edits.get(i) ?? pose;
      minX = Math.min(x, minX);
      maxX = Math.max(x, maxX);
      minY = Math.min(y, minY);
      maxY = Math.max(y, maxY);
    });
    const span = Math.max(maxX - minX, maxY - minY, 1);
    return { x: (maxX + minX) / 2, y: (maxY + minY) / 2, scale: 940 / span };
  }, [map, edits]);
  function apply(next: number[]) {
    if (!pose || pending || next.every((v, i) => v === pose[i])) return;
    setHistory([...history.slice(0, step), { index, after: next }]);
    setStep(step + 1);
    setNotice('');
    setArmed(false);
  }
  function replace(next?: Layout) {
    setMap(next);
    setDisc(undefined);
    select(0);
    setHistory([]);
    setStep(0);
    setQuery('');
    setPage(0);
    setTags(false);
    setArmed(false);
    setInput('');
  }
  async function open(source?: Source) {
    if (
      pending ||
      (edits.size && !window.confirm('Discard your unsaved placement edits and open another map?'))
    )
      return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      const result = await call<OpenResult | null>('edition_map_open', { source });
      if (!result) return;
      if ('map' in result) replace(result.map);
      else {
        replace();
        setDisc(result);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setPending(false);
    }
  }
  async function save() {
    if (!map || !edits.size || pending) return;
    setPending(true);
    setError('');
    try {
      const saved = await call<Layout | null>('edition_map_save', {
        source: map.source,
        libraryCopy,
        sha: map.sha,
        changes: Array.from(edits, ([index, pose]) => ({ index, pose })),
      });
      if (saved) {
        replace(saved);
        select(index);
        setNotice('Saved and reopened ' + saved.source.path);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setPending(false);
    }
  }
  const choose = (i: number) => {
    select(i);
    setArmed(false);
  };
  const undo = (delta: number) => {
    const edit = history[step + (delta < 0 ? -1 : 0)];
    if (edit && !pending) {
      choose(edit.index);
      setStep(step + delta);
    }
  };
  return (
    <>
      <button
        onClick={() => dialog.current?.showModal()}
        title="Edit map placements and browse tags in a separate copy"
      >
        <Move size={15} />
        Halo 2 &amp; Stubbs{edits.size ? ' •' : ''}
      </button>
      {createPortal(
        <dialog
          className="edition-map"
          ref={dialog}
          aria-label="Halo 2 and Stubbs map editor"
          onCancel={(e) => {
            if (pending || (edits.size && !window.confirm('Close without saving these map changes?')))
              e.preventDefault();
            else replace();
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if ((e.ctrlKey || e.metaKey) && e.target instanceof Element && !e.target.closest('input')) {
              if (e.key.toLowerCase() === 'z') {
                e.preventDefault();
                undo(e.shiftKey ? 1 : -1);
              }
              if (e.key.toLowerCase() === 'y') {
                e.preventDefault();
                undo(1);
              }
              if (e.key.toLowerCase() === 's') {
                e.preventDefault();
                void save();
              }
            }
          }}
        >
          <header>
            <strong>{map?.game ?? 'Halo 2 & Stubbs the Zombie'}</strong>
            <button disabled={pending} onClick={() => void open()}>
              <FolderOpen size={15} />
              Open map or Xbox ISO
            </button>
            {map && (
              <>
                <button disabled={!step || pending} onClick={() => undo(-1)}>
                  <Undo2 size={14} />
                  Undo
                </button>
                <button disabled={step === history.length || pending} onClick={() => undo(1)}>
                  <Redo2 size={14} />
                  Redo
                </button>
                <select
                  aria-label="Save destination"
                  value={libraryCopy ? 'exports' : 'choose'}
                  onChange={(e) => setLibraryCopy(e.target.value === 'exports')}
                  disabled={pending}
                >
                  <option value="choose">Choose location…</option>
                  <option value="exports">Spark exports folder</option>
                </select>
                <button className="primary" disabled={!edits.size || pending} onClick={() => void save()}>
                  <Save size={14} />
                  Save a copy{edits.size ? ' · ' + edits.size : ''}
                </button>
              </>
            )}
            <button
              style={{ marginLeft: 'auto' }}
              disabled={pending}
              aria-label="Close map editor"
              onClick={() => {
                if (!edits.size || window.confirm('Close without saving these map changes?')) {
                  replace();
                  dialog.current?.close();
                }
              }}
            >
              <X size={15} />
            </button>
          </header>
          {pending && <p role="status">Checking map data…</p>}
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          {!map && !disc && (
            <section>
              <h2>Edit an existing map</h2>
              <p>
                Choose Halo 2 for MCC or original Xbox, or Stubbs for PC. Select a placement to move or rotate
                it. Save a separate map to keep your original intact.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void open({ path: input.trim().replace(/^"|"$/g, ''), member: null });
                }}
              >
                <input
                  aria-label="Map or Xbox ISO path"
                  placeholder="Or paste the path to a .map or .iso file"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                />
                <button disabled={!input.trim() || pending}>Open file</button>
              </form>
            </section>
          )}
          {disc && (
            <section>
              <h2>Choose a map from the disc</h2>
              {disc.members.map((member) => (
                <button disabled={pending} key={member} onClick={() => void open({ ...disc.source, member })}>
                  {member}
                </button>
              ))}
            </section>
          )}
          {map && (
            <>
              <p title={map.source.path}>{map.scenario}</p>
              <div className="edition-columns">
                <section>
                  <header>
                    {['Placements', 'Tags'].map((title, i) => (
                      <button
                        key={title}
                        aria-pressed={tags === !!i}
                        onClick={() => {
                          setTags(!!i);
                          setPage(0);
                          setQuery('');
                        }}
                      >
                        {title} {i ? map.tags.length : map.objects.length}
                      </button>
                    ))}
                  </header>
                  <input
                    placeholder={tags ? 'Search tag paths…' : 'Find a placement…'}
                    aria-label="Search this map"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setPage(0);
                    }}
                  />
                  <header>
                    <button disabled={!page} onClick={() => setPage(page - 1)}>
                      Previous
                    </button>
                    {page + 1} / {Math.max(1, Math.ceil(matches.length / 60))}
                    <button disabled={(page + 1) * 60 >= matches.length} onClick={() => setPage(page + 1)}>
                      Next
                    </button>
                  </header>
                  <div key={page + query + String(tags)} className="edition-list">
                    {!matches.length && <p>No matches</p>}
                    {matches.slice(page * 60, page * 60 + 60).map(({ label, i }) =>
                      tags ? (
                        <p key={i} title={label}>
                          {label}
                        </p>
                      ) : (
                        <button key={i} aria-pressed={i === index} onClick={() => choose(i)}>
                          {label}
                          {edits.has(i) ? ' •' : ''}
                        </button>
                      ),
                    )}
                  </div>
                </section>
                <section>
                  <strong>
                    {armed ? 'Click the new position · height stays fixed' : 'Top view · select a point'}
                  </strong>
                  {item ? (
                    <svg
                      aria-label="Placement map"
                      viewBox="0 0 1000 1000"
                      onClick={(e) => {
                        const inv = e.currentTarget.getScreenCTM()?.inverse();
                        if (!inv || !armed || !pose) return;
                        const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(inv);
                        if (pt.x < 0 || pt.x > 1000 || pt.y < 0 || pt.y > 1000) return;
                        apply([
                          frame.x + (pt.x - 500) / frame.scale,
                          frame.y + (500 - pt.y) / frame.scale,
                          ...pose.slice(2),
                        ]);
                      }}
                    >
                      {map.objects.map((obj, i) => {
                        const [x, y] = edits.get(i) ?? obj.pose;
                        return (
                          <circle
                            key={i}
                            cx={500 + (x - frame.x) * frame.scale}
                            cy={500 - (y - frame.y) * frame.scale}
                            r={i === index ? 16 : 8}
                            fill={i === index ? '#ffd476' : edits.has(i) ? '#9dffb8' : '#69cdda'}
                            onClick={() => {
                              if (!armed) choose(i);
                            }}
                          >
                            <title>{obj.label}</title>
                          </circle>
                        );
                      })}
                      {pose && (
                        <circle
                          pointerEvents="none"
                          cx={500 + (pose[0] - frame.x) * frame.scale}
                          cy={500 - (pose[1] - frame.y) * frame.scale}
                          r="24"
                          stroke="#ffd476"
                          strokeWidth={5}
                          fill="none"
                        />
                      )}
                    </svg>
                  ) : (
                    <p>No supported placements in this map.</p>
                  )}
                </section>
                <section>
                  <strong>{item?.label}</strong>
                  {pose && (
                    <>
                      <button disabled={pending} aria-pressed={armed} onClick={() => setArmed(!armed)}>
                        {armed ? 'Cancel move' : 'Move on map'}
                      </button>
                      {pose.length === 7 && item && (
                        <label>
                          Asset
                          <select
                            disabled={pending}
                            aria-label="Asset from this map"
                            value={pose[6]}
                            onChange={(e) => apply([...pose.slice(0, 6), Number(e.target.value)])}
                          >
                            {map.palettes[item.kind].map(([id, path]) => (
                              <option key={id} value={id}>
                                {path}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {pose.slice(0, 6).map((value, i) => {
                        const shown = i >= 3 ? (value * 180) / Math.PI : value;
                        return (
                          <label key={map.sha + '-' + index + '-' + step + '-' + i}>
                            {axes[i]}
                            {i >= 3 ? ' °' : ''}
                            <input
                              type="number"
                              disabled={pending}
                              step="any"
                              defaultValue={Number(shown.toFixed(6))}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') e.currentTarget.blur();
                              }}
                              onBlur={(e) => {
                                const n = e.target.valueAsNumber;
                                if (!Number.isFinite(n) || Math.abs(n) > (i < 3 ? 32768 : 720)) {
                                  setError(
                                    i < 3
                                      ? 'Enter a coordinate between −32768 and 32768.'
                                      : 'Enter an angle between −720° and 720°.',
                                  );
                                  e.target.value = String(Number(shown.toFixed(6)));
                                  return;
                                }
                                setError('');
                                if (n === Number(shown.toFixed(6))) {
                                  e.target.value = String(Number(shown.toFixed(6)));
                                  return;
                                }
                                apply(
                                  pose.map((v, j) =>
                                    i === j ? Math.fround(i >= 3 ? (n * Math.PI) / 180 : n) : v,
                                  ),
                                );
                              }}
                            />
                          </label>
                        );
                      })}
                    </>
                  )}
                </section>
              </div>
              <small>
                Existing placements only. Tags are listed for reference. Save validates the copy’s data. Game
                loading and collision are unverified.
              </small>
            </>
          )}
        </dialog>,
        document.body,
      )}
    </>
  );
}
