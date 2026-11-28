import { useEffect, useState } from 'react';
import {
  EditIcon, GridIcon, ImageIcon, ListIcon, PlayIcon, PlusIcon, RestoreIcon, SearchIcon, TrashIcon,
} from '../components/icons';
import { Empty, Loading, Page, useUi } from '../components/ui';
import {
  emptyTrash, getItem, getMovies, getSeriesList, getTrashItems, moveToTrash,
  permanentlyDeleteItem, putItem, restoreFromTrash, TRASH_DAYS, TRASH_MS,
} from '../db';
import { capturePosterFromBlob, openVideo, openVideoSilent } from '../files';
import { replaceRoute } from '../router';
import type { Item, Movie, Series } from '../types';
import {
  fmtSize, getLastEpisode, initial, plural, posterStyle, progressPct, useAsync,
} from '../utils';

function itemFileId(it: Item): string | undefined {
  return it.type === 'movie' ? it.file.id : it.episodes[0]?.id;
}

/** Silently fills missing posters when file access is already granted, and counts those needing permission. */
function useBackfillPosters<T extends Item>(items: T[] | undefined) {
  const { toast } = useUi();
  const [posters, setPosters] = useState<Record<string, string>>({});
  const [needsPerm, setNeedsPerm] = useState(0);
  const [fetching, setFetching] = useState(false);

  useEffect(() => {
    if (!items?.length) { setNeedsPerm(0); return; }
    let live = true;
    (async () => {
      let missing = 0;
      for (const it of items) {
        if (!live) return;
        if (it.poster || posters[it.id]) continue;
        const fid = itemFileId(it);
        if (!fid) continue;
        const blob = await openVideoSilent(fid).catch(() => null);
        if (!blob) { missing++; continue; }
        const poster = await capturePosterFromBlob(blob).catch(() => null);
        if (!live) return;
        if (poster) {
          await putItem({ ...it, poster }).catch(() => {});
          setPosters((p) => ({ ...p, [it.id]: poster }));
        }
        // Yield briefly between captures so scrolling & interactions stay silky-smooth.
        await new Promise((r) => setTimeout(r, 60));
      }
      if (live) setNeedsPerm(missing);
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  async function fetchMissing() {
    if (!items?.length || fetching) return;
    setFetching(true);
    let done = 0;
    let denied = 0;
    try {
      for (const it of items) {
        if (it.poster || posters[it.id]) continue;
        const fid = itemFileId(it);
        if (!fid) continue;
        try {
          const blob = await openVideo(fid);
          const poster = await capturePosterFromBlob(blob);
          if (poster) {
            await putItem({ ...it, poster });
            setPosters((p) => ({ ...p, [it.id]: poster }));
            done++;
          }
        } catch {
          denied++;
        }
      }
      setNeedsPerm(denied);
      if (done > 0) toast(`Loaded ${plural(done, 'thumbnail')} ✓`);
    } finally {
      setFetching(false);
    }
  }

  return { posters, needsPerm, fetching, fetchMissing };
}

export function MoviesList() {
  const { toast, confirm, refreshTrash } = useUi();
  const { data: movies, loading, reload } = useAsync(getMovies, []);
  const { posters, needsPerm, fetching, fetchMissing } = useBackfillPosters(movies);
  const [query, setQuery] = useState('');

  async function remove(m: Movie) {
    const ok = await confirm({
      title: 'Are you sure that you want to delete?',
      message: `"${m.name}" will be removed from See and stored in Trash for ${TRASH_DAYS} days before permanent deletion.`,
      confirmLabel: 'Move to Trash',
      danger: true,
    });
    if (!ok) return;
    await moveToTrash(m);
    refreshTrash();
    toast('Moved to Trash ✓');
    reload();
  }

  const q = query.trim().toLowerCase();
  const shown = !movies ? [] : q ? movies.filter((m) => m.name.toLowerCase().includes(q)) : movies;

  return (
    <Page title="Movies" parent="#/see">
      {loading && !movies ? <Loading /> : !movies?.length ? (
        <Empty msg="No movies yet." href="#/add/movie" button="＋ Add a movie" />
      ) : (
        <>
          <div className="toolbar">
            <div className="searchWrap">
              <span className="searchIc" aria-hidden="true"><SearchIcon size={16} /></span>
              <input
                type="search"
                className="searchInput"
                placeholder="Search movies…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <span className="countPill">{plural(shown.length, 'movie')}</span>
            <a className="btn primary sm" href="#/add/movie"><PlusIcon size={15} /><span>Add</span></a>
          </div>
          {needsPerm > 0 && (
            <div className="listbar">
              <span className="muted">Some movies need permission to grab a thumbnail frame.</span>
              <button className="btn ghost sm" disabled={fetching} onClick={fetchMissing}>
                <ImageIcon size={15} />
                <span>{fetching ? 'Loading thumbnails…' : `Load thumbnails (${needsPerm})`}</span>
              </button>
            </div>
          )}
          {!shown.length ? (
            <div className="empty"><p>No movies match "{query}".</p></div>
          ) : (
            <div className="grid">
              {shown.map((m) => {
                const p = progressPct(m.file.id);
                const thumb = m.poster ?? posters[m.id];
                return (
                  <div className="card" key={m.id}>
                    <a className={'poster' + (thumb ? ' has-thumb' : '')} href={`#/play/${m.id}/0`} style={posterStyle(m.name)}>
                      {thumb
                        ? <img className="thumb" src={thumb} alt={m.name} loading="lazy" decoding="async" />
                        : <span className="letter">{initial(m.name)}</span>}
                      <span className="playic"><PlayIcon size={20} /></span>
                      {p > 0 && <i className="prog" style={{ width: `${p}%` }} />}
                    </a>
                    <a className="meta" href={`#/play/${m.id}/0`}>
                      <b className="ellip">{m.name}</b>
                      <small className="muted">{fmtSize(m.file.size)}</small>
                    </a>
                    <button className="del" title="Move to Trash" onClick={() => remove(m)}><TrashIcon size={15} /></button>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </Page>
  );
}

export function SeriesList() {
  const { toast, confirm, refreshTrash } = useUi();
  const { data: list, loading, reload } = useAsync(getSeriesList, []);
  const { posters, needsPerm, fetching, fetchMissing } = useBackfillPosters(list);
  const [query, setQuery] = useState('');

  async function remove(s: Series) {
    const ok = await confirm({
      title: 'Are you sure that you want to delete?',
      message: `"${s.name}" will be removed from See and stored in Trash for ${TRASH_DAYS} days before permanent deletion.`,
      confirmLabel: 'Move to Trash',
      danger: true,
    });
    if (!ok) return;
    await moveToTrash(s);
    refreshTrash();
    toast('Moved to Trash ✓');
    reload();
  }

  const q = query.trim().toLowerCase();
  const shown = !list ? [] : q ? list.filter((s) => s.name.toLowerCase().includes(q)) : list;

  return (
    <Page title="Web Series" parent="#/see">
      {loading && !list ? <Loading /> : !list?.length ? (
        <Empty msg="No web series yet." href="#/add/series" button="＋ Add a web series" />
      ) : (
        <>
          <div className="toolbar">
            <div className="searchWrap">
              <span className="searchIc" aria-hidden="true"><SearchIcon size={16} /></span>
              <input
                type="search"
                className="searchInput"
                placeholder="Search web series…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <span className="countPill">{plural(shown.length, 'series')}</span>
            <a className="btn primary sm" href="#/add/series"><PlusIcon size={15} /><span>Add</span></a>
          </div>
          {needsPerm > 0 && (
            <div className="listbar">
              <span className="muted">Some series need permission to grab a thumbnail frame.</span>
              <button className="btn ghost sm" disabled={fetching} onClick={fetchMissing}>
                <ImageIcon size={15} />
                <span>{fetching ? 'Loading thumbnails…' : `Load thumbnails (${needsPerm})`}</span>
              </button>
            </div>
          )}
          {!shown.length ? (
            <div className="empty"><p>No web series match "{query}".</p></div>
          ) : (
            <div className="grid">
              {shown.map((s) => {
                const thumb = s.poster ?? posters[s.id];
                return (
                  <div className="card" key={s.id}>
                    <a className={'poster' + (thumb ? ' has-thumb' : '')} href={`#/series/${s.id}`} style={posterStyle(s.name)}>
                      {thumb
                        ? <img className="thumb" src={thumb} alt={s.name} loading="lazy" decoding="async" />
                        : <span className="letter">{initial(s.name)}</span>}
                      <span className="tag">{s.episodes.length} EP</span>
                      <span className="playic"><PlayIcon size={20} /></span>
                    </a>
                    <a className="meta" href={`#/series/${s.id}`}>
                      <b className="ellip">{s.name}</b>
                      <small className="muted">{plural(s.episodes.length, 'episode')}</small>
                    </a>
                    <button className="del" title="Move to Trash" onClick={() => remove(s)}><TrashIcon size={15} /></button>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </Page>
  );
}

function epQualityTag(name: string): string | null {
  const m = name.match(/\b(2160p|4k|1440p|1080p|720p|480p)\b/i);
  return m ? m[1].toUpperCase().replace('P', 'p') : null;
}

export function SeriesDetail({ id }: { id: string }) {
  const { toast, confirm, refreshTrash } = useUi();
  const { data: item, loading } = useAsync(() => getItem(id), [id]);
  const [epPosters, setEpPosters] = useState<Record<string, string>>({});
  const [needsPerm, setNeedsPerm] = useState(0);
  const [fetching, setFetching] = useState(false);
  const [view, setView] = useState<'grid' | 'list'>('grid');

  const series: Series | undefined = item?.type === 'series' && item.deletedAt === undefined ? item : undefined;

  useEffect(() => {
    if (!series) { setNeedsPerm(0); return; }
    let live = true;
    (async () => {
      let missing = 0;
      const updated = [...series.episodes];
      let changed = false;
      for (let i = 0; i < updated.length; i++) {
        if (!live) return;
        const ep = updated[i];
        if (ep.poster || epPosters[ep.id]) continue;
        const blob = await openVideoSilent(ep.id).catch(() => null);
        if (!blob) { missing++; continue; }
        const poster = await capturePosterFromBlob(blob).catch(() => null);
        if (!live) return;
        if (poster) {
          updated[i] = { ...ep, poster };
          changed = true;
          setEpPosters((p) => ({ ...p, [ep.id]: poster }));
        }
        await new Promise((r) => setTimeout(r, 60));
      }
      if (changed && live) {
        await putItem({ ...series, poster: series.poster ?? updated[0]?.poster, episodes: updated }).catch(() => {});
      }
      if (live) setNeedsPerm(missing);
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series]);

  if (loading && !item) return <Page title="Web Series" parent="#/see/series"><Loading /></Page>;
  if (!series) { replaceRoute('#/see/series'); return null; }
  const s = series;

  const last = getLastEpisode(s.id);
  const cont = last >= 0 && last < s.episodes.length ? last : 0;
  const heroImg = s.poster ?? epPosters[s.episodes[0]?.id ?? ''] ?? s.episodes[0]?.poster;
  const totalBytes = s.episodes.reduce((acc, e) => acc + (e.size || 0), 0);

  async function fetchEpisodeThumbs() {
    if (fetching) return;
    setFetching(true);
    let done = 0;
    let denied = 0;
    try {
      const updated = [...s.episodes];
      let changed = false;
      for (let i = 0; i < updated.length; i++) {
        const ep = updated[i];
        if (ep.poster || epPosters[ep.id]) continue;
        try {
          const blob = await openVideo(ep.id);
          const poster = await capturePosterFromBlob(blob);
          if (poster) {
            updated[i] = { ...ep, poster };
            changed = true;
            setEpPosters((p) => ({ ...p, [ep.id]: poster }));
            done++;
          }
        } catch {
          denied++;
        }
      }
      if (changed) {
        await putItem({ ...s, poster: s.poster ?? updated[0]?.poster, episodes: updated });
      }
      setNeedsPerm(denied);
      if (done > 0) toast(`Loaded ${plural(done, 'preview')} ✓`);
    } finally {
      setFetching(false);
    }
  }

  async function remove() {
    const ok = await confirm({
      title: 'Are you sure that you want to delete?',
      message: `"${s.name}" and its episodes will be removed from See and stored in Trash for ${TRASH_DAYS} days before permanent deletion.`,
      confirmLabel: 'Move to Trash',
      danger: true,
    });
    if (!ok) return;
    await moveToTrash(s);
    refreshTrash();
    toast('Moved to Trash ✓');
    replaceRoute('#/see/series');
  }

  return (
    <Page title={s.name} parent="#/see/series">
      <section className="sHero">
        {heroImg && <img className="sHeroBg" src={heroImg} alt="" aria-hidden="true" decoding="async" />}
        <div className="sHeroShade" aria-hidden="true" />
        <div className="sHeroBody">
          <div className="sHeroMeta">
            <span className="heroTag" style={{ marginBottom: 0 }}>Web Series</span>
            <span className="countPill">{plural(s.episodes.length, 'episode')}</span>
            {totalBytes > 0 && <span className="countPill">{fmtSize(totalBytes)}</span>}
          </div>
          <h2>{s.name}</h2>
          <p className="muted">
            {last >= 0
              ? `Continue watching from Episode ${cont + 1}`
              : `${plural(s.episodes.length, 'episode')} ready to stream`}
          </p>
          <div className="actions">
            <a className="btn primary" href={`#/play/${s.id}/${cont}`}><PlayIcon size={16} /><span>{last >= 0 ? `Continue E${cont + 1}` : 'Play Episode 1'}</span></a>
            <a className="btn ghost sm" href={`#/add/series/${s.id}`}><EditIcon size={15} /><span>Edit / Add episodes</span></a>
            <button className="btn danger sm" onClick={remove}><TrashIcon size={15} /><span>Delete</span></button>
          </div>
        </div>
      </section>

      <div className="epBar">
        <div className="row">
          <h3 className="sectTitle">Episodes</h3>
          <span className="countPill">{s.episodes.length}</span>
        </div>
        <div className="row">
          {needsPerm > 0 && (
            <button className="btn ghost sm" disabled={fetching} onClick={fetchEpisodeThumbs}>
              <ImageIcon size={15} />
              <span>{fetching ? 'Loading previews…' : `Load previews (${needsPerm})`}</span>
            </button>
          )}
          <div className="viewToggle" role="group" aria-label="Episode layout">
            <button className={view === 'grid' ? 'cur' : ''} title="Card view" onClick={() => setView('grid')}><GridIcon size={16} /></button>
            <button className={view === 'list' ? 'cur' : ''} title="List view" onClick={() => setView('list')}><ListIcon size={16} /></button>
          </div>
        </div>
      </div>

      {view === 'grid' ? (
        <div className="epGrid">
          {s.episodes.map((e, i) => {
            const p = progressPct(e.id);
            const thumb = e.poster ?? epPosters[e.id];
            const tag = epQualityTag(e.name);
            return (
              <a className={'epCard' + (i === last ? ' last' : '')} href={`#/play/${s.id}/${i}`} key={e.id}>
                <span className={'epThumb' + (thumb ? ' has-thumb' : '')} style={posterStyle(s.name + i)}>
                  {thumb
                    ? <img className="thumb" src={thumb} alt={`Episode ${i + 1}`} loading="lazy" decoding="async" />
                    : <span className="epLetter">E{i + 1}</span>}
                  <span className={'epNumPill' + (i === last ? ' cur' : '')}>E{i + 1}</span>
                  {p >= 95 ? (
                    <span className="epStatePill done">Watched</span>
                  ) : i === last ? (
                    <span className="epStatePill cur">{p > 1 ? `${Math.round(p)}%` : 'Resume'}</span>
                  ) : p > 1 ? (
                    <span className="epStatePill">{Math.round(p)}%</span>
                  ) : null}
                  <span className="playic"><PlayIcon size={18} /></span>
                  {p > 0 && <i className="prog" style={{ width: `${p}%` }} />}
                </span>
                <span className="epCardBody">
                  <span className="row between">
                    <b>Episode {i + 1}</b>
                    <span className="row" style={{ gap: 6 }}>
                      {tag && <span className="qChip">{tag}</span>}
                      <small className="muted">{fmtSize(e.size)}</small>
                    </span>
                  </span>
                  <span className="epTitle">{e.name}</span>
                </span>
              </a>
            );
          })}
        </div>
      ) : (
        <div className="eps">
          {s.episodes.map((e, i) => {
            const p = progressPct(e.id);
            const thumb = e.poster ?? epPosters[e.id];
            return (
              <a className={'ep' + (i === last ? ' last' : '')} href={`#/play/${s.id}/${i}`} key={e.id}>
                <span className="epMini" style={posterStyle(s.name + i)}>
                  {thumb
                    ? <img className="thumb" src={thumb} alt="" loading="lazy" decoding="async" />
                    : <span>E{i + 1}</span>}
                </span>
                <span className="num">E{i + 1}</span>
                <span className="grow ellip">{e.name}</span>
                {i === last && <span className="epBadge">Last watched</span>}
                <small className="muted">{fmtSize(e.size)}</small>
                <span className="pl"><PlayIcon size={14} /></span>
                {p > 0 && <i className="prog" style={{ width: `${p}%` }} />}
              </a>
            );
          })}
        </div>
      )}
    </Page>
  );
}

function daysLeft(deletedAt: number | undefined): string {
  if (!deletedAt) return `${TRASH_DAYS} days left`;
  const remMs = deletedAt + TRASH_MS - Date.now();
  const d = Math.max(0, Math.ceil(remMs / 86400000));
  if (d <= 0) return 'Deletes today';
  return d === 1 ? '1 day left' : `${d} days left`;
}

export function TrashView() {
  const { toast, confirm, refreshTrash } = useUi();
  const { data: items, loading, reload } = useAsync(getTrashItems, []);

  async function restore(it: Item) {
    await restoreFromTrash(it);
    refreshTrash();
    toast(`Restored "${it.name}" ✓`);
    reload();
  }

  async function deleteForever(it: Item) {
    const ok = await confirm({
      title: 'Permanently delete?',
      message: `"${it.name}" will be permanently removed from the collection. (Files on your device are not deleted.)`,
      confirmLabel: 'Delete Forever',
      danger: true,
    });
    if (!ok) return;
    await permanentlyDeleteItem(it);
    refreshTrash();
    toast('Permanently deleted');
    reload();
  }

  async function clearAll() {
    if (!items?.length) return;
    const ok = await confirm({
      title: 'Empty Trash?',
      message: `All ${plural(items.length, 'item')} in Trash will be permanently deleted right now.`,
      confirmLabel: 'Empty Trash',
      danger: true,
    });
    if (!ok) return;
    await emptyTrash();
    refreshTrash();
    toast('Trash emptied');
    reload();
  }

  return (
    <Page title="Trash" parent="#/" hideTrash>
      {loading && !items ? <Loading /> : !items?.length ? (
        <div className="empty">
          <div className="emptyIc"><TrashIcon size={34} /></div>
          <p>Trash is empty. Deleted movies &amp; web series stay here for {TRASH_DAYS} days so you can restore them anytime.</p>
          <a className="btn primary" href="#/see">Browse Collection</a>
        </div>
      ) : (
        <>
          <div className="toolbar">
            <span className="muted" style={{ flex: 1 }}>
              Items in Trash are permanently deleted after {TRASH_DAYS} days.
            </span>
            <span className="countPill">{plural(items.length, 'item')}</span>
            <button className="btn danger sm" onClick={clearAll}><TrashIcon size={15} /><span>Empty Trash</span></button>
          </div>
          <div className="trashGrid">
            {items.map((it) => {
              const size = it.type === 'movie'
                ? fmtSize(it.file.size)
                : plural(it.episodes.length, 'episode');
              return (
                <div className="trashCard" key={it.id}>
                  <div className="trashThumb" style={posterStyle(it.name)}>
                    {it.poster
                      ? <img className="thumb" src={it.poster} alt={it.name} loading="lazy" decoding="async" />
                      : <span className="letter">{initial(it.name)}</span>}
                    <span className="trashDays">{daysLeft(it.deletedAt)}</span>
                  </div>
                  <div className="trashBody">
                    <div>
                      <b className="ellip" style={{ display: 'block', fontSize: 16 }}>{it.name}</b>
                      <small className="muted">{it.type === 'movie' ? 'Movie' : 'Web Series'} · {size}</small>
                    </div>
                    <div className="trashActions">
                      <button className="btn primary sm" onClick={() => restore(it)}><RestoreIcon size={15} /><span>Restore</span></button>
                      <button className="btn danger sm" onClick={() => deleteForever(it)}><TrashIcon size={15} /><span>Delete</span></button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </Page>
  );
}
