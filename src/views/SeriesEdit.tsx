import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CloseIcon, PlusIcon } from '../components/icons';
import { Loading, Page, useUi } from '../components/ui';
import { deleteFile, getItem, putFile, putItem } from '../db';
import { capturePosterFromBlob, openVideo, pickVideos } from '../files';
import { replaceRoute } from '../router';
import type { Episode, StoredFile } from '../types';
import { cleanName, errorText, fmtSize, natCmp, plural, uid, useAsync } from '../utils';

/** An episode in the form: either already saved (has id) or newly picked (has src). */
interface Draft {
  key: string;
  id?: string;
  name: string;
  size: number;
  src?: StoredFile;
  poster?: string;
}

/** Add a new web series, or (with seriesId) edit one and add more episodes. */
export default function SeriesEdit({ seriesId }: { seriesId?: string }) {
  const { data: existing, loading } = useAsync(
    () => (seriesId ? getItem(seriesId) : Promise.resolve(undefined)),
    [seriesId],
  );
  const series = existing?.type === 'series' ? existing : undefined;

  const { toast, setBusy } = useUi();
  const [name, setName] = useState('');
  const [eps, setEps] = useState<Draft[]>([]);
  const [bump, setBump] = useState(false);
  const removed = useRef<Episode[]>([]);

  // Fill the form once the existing series is loaded.
  useEffect(() => {
    if (!series) return;
    setName(series.name);
    setEps(series.episodes.map((e) => ({ ...e, key: e.id })));
  }, [series]);

  // Little "pop" on the episode counter whenever the number changes.
  const count = eps.length;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setBump(true);
    const t = setTimeout(() => setBump(false), 200);
    return () => clearTimeout(t);
  }, [count]);

  if (seriesId && loading) return <Page title="Edit Web Series" parent="#/see/series"><Loading /></Page>;

  async function addEpisodes() {
    const files = await pickVideos(true);
    if (!files.length) return;
    files.sort((a, b) => natCmp(a.name, b.name));
    setEps((prev) => [
      ...prev,
      ...files.map((f) => ({ key: uid(), name: cleanName(f.name), size: f.size, src: f.src })),
    ]);
  }

  function remove(i: number) {
    setEps((prev) => {
      const next = [...prev];
      const [r] = next.splice(i, 1);
      if (r.id) removed.current.push({ id: r.id, name: r.name, size: r.size });
      return next;
    });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !eps.length) return;
    const fresh = eps.filter((x) => !x.id);
    const copying = fresh.some((x) => x.src?.kind === 'blob');
    setBusy('Saving…');
    try {
      const saved: Episode[] = [];
      let n = 0;
      for (const ep of eps) {
        if (ep.id) {
          saved.push({ id: ep.id, name: ep.name, size: ep.size, ...(ep.poster ? { poster: ep.poster } : {}) });
          continue;
        }
        n++;
        if (copying) setBusy(`Saving episode ${n} of ${fresh.length}… large files can take a minute.`);
        const id = uid();
        await putFile(id, ep.src!);
        saved.push({ id, name: ep.name, size: ep.size });
      }
      for (const r of removed.current) await deleteFile(r.id);
      const id = series?.id ?? uid();
      let poster = series?.poster;
      if (saved[0] && (!poster || saved[0].id !== series?.episodes[0]?.id)) {
        poster = (await capturePosterFromBlob(await openVideo(saved[0].id)).catch(() => null)) ?? poster;
        if (poster && !saved[0].poster) saved[0].poster = poster;
      }
      await putItem({
        id,
        type: 'series',
        name: name.trim(),
        created: series?.created ?? Date.now(),
        episodes: saved,
        ...(poster ? { poster } : {}),
      });
      toast(series ? 'Web series updated ✓' : 'Web series added ✓');
      replaceRoute('#/series/' + id);
    } catch (err) {
      alert('Could not save: ' + errorText(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Page title={series ? 'Edit Web Series' : 'Add Web Series'} parent={series ? '#/series/' + series.id : '#/add'}>
      <form className="form" onSubmit={save}>
        <label>
          Web series name
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. City of Night" autoComplete="off" required />
        </label>
        <div className="field">
          <div className="row between">
            <span className="lbl">Episodes</span>
            <span className={'badge' + (bump ? ' bump' : '')}>{plural(count, 'episode')}</span>
          </div>
          <button type="button" className="btn ghost" onClick={addEpisodes}><PlusIcon size={17} /><span>Add Episodes</span></button>
          <ol className="eplist">
            {eps.map((ep, i) => (
              <li key={ep.key}>
                <span className="epn">E{i + 1}</span>
                <span className="grow ellip">{ep.name}</span>
                <small className="muted">{fmtSize(ep.size)}</small>
                <button type="button" className="x" title="Remove" onClick={() => remove(i)}><CloseIcon size={16} /></button>
              </li>
            ))}
          </ol>
        </div>
        <button className="btn primary" disabled={!eps.length || !name.trim()}>Save Web Series</button>
      </form>
    </Page>
  );
}
