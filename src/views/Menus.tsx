import { useRef } from 'react';
import { BackIcon, ChevronRightIcon, FilmIcon, PlayIcon, PlusIcon, TrashIcon, TvIcon } from '../components/icons';
import { Choice, Page, useUi } from '../components/ui';
import { getAllItems } from '../db';
import { HAS_FILE_LINKS } from '../files';
import type { Item } from '../types';
import { getLastEpisode, initial, plural, posterStyle, progressPct, useAsync } from '../utils';

interface ContinueItem {
  id: string;
  name: string;
  poster?: string;
  href: string;
  sub: string;
  pct: number;
  kind: 'Movie' | 'Web Series';
}

function getContinueList(items: Item[] | undefined): ContinueItem[] {
  if (!items?.length) return [];
  const out: ContinueItem[] = [];
  for (const it of items) {
    if (it.type === 'movie') {
      const p = progressPct(it.file.id);
      if (p > 1 && p < 96) {
        out.push({ id: it.id, name: it.name, poster: it.poster, href: `#/play/${it.id}/0`, sub: `${Math.round(p)}% watched`, pct: p, kind: 'Movie' });
      }
    } else {
      const last = getLastEpisode(it.id);
      if (last >= 0 && last < it.episodes.length) {
        const ep = it.episodes[last];
        const p = progressPct(ep.id);
        out.push({
          id: it.id,
          name: it.name,
          poster: it.poster,
          href: `#/play/${it.id}/${last}`,
          sub: `E${last + 1}${p > 1 ? ` · ${Math.round(p)}%` : ''}`,
          pct: p,
          kind: 'Web Series',
        });
      }
    }
  }
  return out;
}

export function Home() {
  const { data: items } = useAsync(getAllItems, []);
  const rowRef = useRef<HTMLDivElement>(null);

  const movies = items?.filter((i) => i.type === 'movie').length ?? 0;
  const series = items?.filter((i) => i.type === 'series').length ?? 0;
  const cont = getContinueList(items);

  const sortedLatest = items?.slice().sort((a, b) => b.created - a.created)[0];
  const featured = cont[0]
    ?? (sortedLatest
      ? {
          id: sortedLatest.id,
          name: sortedLatest.name,
          poster: sortedLatest.poster,
          href: sortedLatest.type === 'movie' ? `#/play/${sortedLatest.id}/0` : `#/series/${sortedLatest.id}`,
          sub: sortedLatest.type === 'movie' ? 'Ready to stream' : plural(sortedLatest.episodes.length, 'episode'),
          pct: 0,
          kind: sortedLatest.type === 'movie' ? ('Movie' as const) : ('Web Series' as const),
        }
      : null);

  const scrollCont = (dir: -1 | 1) => {
    const el = rowRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(280, el.clientWidth * 0.75), behavior: 'smooth' });
  };

  return (
    <Page title="Debojyoti's Movie Collection">
      {featured ? (
        <section className="sHero homeHero">
          {featured.poster && <img className="sHeroBg" src={featured.poster} alt="" aria-hidden="true" decoding="async" />}
          <div className="sHeroShade" aria-hidden="true" />
          <div className="sHeroBody">
            <div className="sHeroMeta">
              <span className="heroTag" style={{ marginBottom: 0 }}>
                {cont[0] ? 'Continue Watching' : 'Featured'}
              </span>
              <span className="countPill">{featured.kind}</span>
              <span className="countPill">{featured.sub}</span>
            </div>
            <h2>{featured.name}</h2>
            <p className="muted">Private local cinema — instant playback directly from your device.</p>
            <div className="actions">
              <a className="btn primary" href={featured.href}>
                <PlayIcon size={16} />
                <span>{cont[0] ? 'Resume Watching' : 'Watch Now'}</span>
              </a>
              <a className="btn ghost sm" href="#/add">
                <PlusIcon size={16} />
                <span>Add Content</span>
              </a>
            </div>
          </div>
        </section>
      ) : (
        <section className="sHero homeHero">
          <div className="sHeroShade" aria-hidden="true" />
          <div className="sHeroBody">
            <div className="sHeroMeta">
              <span className="heroTag" style={{ marginBottom: 0 }}>Private Cinema</span>
            </div>
            <h2>Welcome to your collection</h2>
            <p className="muted">Add movies and web series from your device to stream anytime with zero buffering.</p>
            <div className="actions">
              <a className="btn primary" href="#/add/movie"><PlusIcon size={16} /><span>Add Movie</span></a>
              <a className="btn ghost sm" href="#/add/series"><PlusIcon size={16} /><span>Add Web Series</span></a>
            </div>
          </div>
        </section>
      )}

      {cont.length > 0 && (
        <section className="homeSect">
          <div className="row between" style={{ marginBottom: 14 }}>
            <div className="row">
              <h3 className="sectTitle">Continue Watching</h3>
              <span className="countPill">{cont.length}</span>
            </div>
            {cont.length > 2 && (
              <div className="carArrows">
                <button className="carBtn" aria-label="Scroll left" onClick={() => scrollCont(-1)}><BackIcon size={16} /></button>
                <button className="carBtn" aria-label="Scroll right" onClick={() => scrollCont(1)}><ChevronRightIcon size={16} /></button>
              </div>
            )}
          </div>
          <div className="contRow" ref={rowRef}>
            {cont.map((c) => (
              <a className="contCard" href={c.href} key={c.id}>
                <span className={'contThumb' + (c.poster ? ' has-thumb' : '')} style={posterStyle(c.name)}>
                  {c.poster
                    ? <img className="thumb" src={c.poster} alt={c.name} loading="lazy" decoding="async" />
                    : <span className="letter">{initial(c.name)}</span>}
                  <span className="contPlayPill"><PlayIcon size={12} /></span>
                  {c.pct > 0 && <i className="prog" style={{ width: `${c.pct}%` }} />}
                </span>
                <span className="contMeta">
                  <b className="ellip">{c.name}</b>
                  <small className="muted">{c.kind} · {c.sub}</small>
                </span>
              </a>
            ))}
          </div>
        </section>
      )}

      <section className="homeSect">
        <div className="row between" style={{ marginBottom: 14 }}>
          <h3 className="sectTitle">Browse &amp; Manage</h3>
        </div>
        <div className="bentoGrid">
          <a className="bento" href="#/see/movies">
            <span className="bentoIc"><FilmIcon size={20} /></span>
            <span className="bentoText">
              <b>Movies</b>
              <small className="muted">{items ? plural(movies, 'movie') : 'Browse movies'}</small>
            </span>
            <ChevronRightIcon size={17} className="bentoArr" />
          </a>
          <a className="bento" href="#/see/series">
            <span className="bentoIc"><TvIcon size={20} /></span>
            <span className="bentoText">
              <b>Web Series</b>
              <small className="muted">{items ? plural(series, 'series') : 'Browse episodes'}</small>
            </span>
            <ChevronRightIcon size={17} className="bentoArr" />
          </a>
          <a className="bento" href="#/add/movie">
            <span className="bentoIc subtle"><PlusIcon size={20} /></span>
            <span className="bentoText">
              <b>Add Movie</b>
              <small className="muted">Pick a video file</small>
            </span>
            <ChevronRightIcon size={17} className="bentoArr" />
          </a>
          <a className="bento" href="#/add/series">
            <span className="bentoIc subtle"><PlusIcon size={20} /></span>
            <span className="bentoText">
              <b>Add Web Series</b>
              <small className="muted">Add episodes</small>
            </span>
            <ChevronRightIcon size={17} className="bentoArr" />
          </a>
        </div>
      </section>

      {!HAS_FILE_LINKS && (
        <div className="tip">
          This browser saves its own copy of each video, so adding large files can take a while. For instant adding of
          large files, open this page in <b>Chrome</b> or <b>Edge</b> on a computer.
        </div>
      )}
    </Page>
  );
}

export function AddMenu() {
  return (
    <Page title="Add" parent="#/">
      <div className="choices">
        <Choice href="#/add/movie" icon={<FilmIcon size={24} />} label="Add Movie" sub="Name + one video file" />
        <Choice href="#/add/series" icon={<TvIcon size={24} />} label="Add Web Series" sub="Name + episodes" />
      </div>
    </Page>
  );
}

export function SeeMenu() {
  const { data: items } = useAsync(getAllItems, []);
  const { trashCount } = useUi();
  const movies = items?.filter((i) => i.type === 'movie').length;
  const series = items?.filter((i) => i.type === 'series').length;

  return (
    <Page title="See" parent="#/">
      <div className="choices">
        <Choice href="#/see/movies" icon={<FilmIcon size={24} />} label="Movies" sub={movies !== undefined ? plural(movies, 'movie') : 'All your movies'} />
        <Choice href="#/see/series" icon={<TvIcon size={24} />} label="Web Series" sub={series !== undefined ? plural(series, 'web series') : 'All your web series'} />
        <Choice
          href="#/trash"
          icon={<TrashIcon size={24} />}
          label="Trash"
          sub={trashCount > 0 ? `${plural(trashCount, 'item')} · auto-deletes after 15 days` : 'Deleted items kept for 15 days'}
        />
      </div>
    </Page>
  );
}
