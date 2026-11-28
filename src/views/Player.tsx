import { useEffect, useRef, useState } from 'react';
import {
  BackIcon, CloseIcon, EpisodesIcon, FullscreenIcon, LockIcon, NextIcon,
  PauseIcon, PlayIcon, SettingsIcon, SkipBackIcon, SkipFwdIcon, UnlockIcon,
} from '../components/icons';
import { useUi } from '../components/ui';
import { getItem, putItem } from '../db';
import { capturePosterFromVideo, openVideo } from '../files';
import { replaceRoute } from '../router';
import type { Episode } from '../types';
import {
  fmtSize, fmtTime, getPos, getQuality, getSpeed, qualityOptions, setLastEpisode,
  setPos, setQualityPref, setSpeedPref, SPEED_OPTIONS, videoTier, type VideoQuality, useAsync,
} from '../utils';

type Msg = { kind: 'permission' | 'missing' | 'error'; text: string };
type VideoFrameEl = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: () => void) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};

function toMsg(err: unknown): Msg {
  const e = err as Error;
  if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError')
    return { kind: 'permission', text: 'The browser needs your OK to open this video file.' };
  if (e?.name === 'NotFoundError')
    return { kind: 'missing', text: "The video file couldn't be found. It may have been moved, renamed or deleted. Remove it and add it again." };
  return { kind: 'error', text: e?.message || 'This video could not be played.' };
}

function savePosition(v: HTMLVideoElement | null, fileId: string | undefined) {
  if (v && fileId && v.duration && isFinite(v.duration) && v.currentTime > 0) setPos(fileId, v.currentTime, v.duration);
}

export default function Player({ id, idx: requestedIdx }: { id: string; idx: number }) {
  const { toast } = useUi();
  const { data: item, loading } = useAsync(() => getItem(id), [id]);

  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const urlRef = useRef<string | null>(null);
  const lastSave = useRef(0);
  const lastMove = useRef(0);
  const hoveringUi = useRef(false);
  const posterSaved = useRef(false);
  const holdTimer = useRef<number>(undefined);
  const currentEpRef = useRef<HTMLButtonElement>(null);

  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [dur, setDur] = useState(0);
  const [srcSize, setSrcSize] = useState({ w: 0, h: 0 });
  const [drag, setDrag] = useState<number | null>(null); // 0..1 while dragging the seek bar
  const [ui, setUi] = useState(true);
  const [uiPoke, setUiPoke] = useState(0);
  const [locked, setLocked] = useState(false);
  const [unlockHint, setUnlockHint] = useState(false);
  const [hintPoke, setHintPoke] = useState(0);
  const [holding, setHolding] = useState(false);
  const [epOpen, setEpOpen] = useState(false);
  const [setOpen, setSetOpen] = useState(false);
  const [quality, setQuality] = useState<VideoQuality>(getQuality);
  const [speed, setSpeed] = useState<number>(getSpeed);
  const [msg, setMsg] = useState<Msg | null>(null);
  const [retry, setRetry] = useState(0);

  const isSeries = item?.type === 'series';
  const list: Episode[] = !item ? [] : item.type === 'movie' ? [item.file] : item.episodes;
  const idx = Math.max(0, Math.min(requestedIdx, list.length - 1));
  const ep: Episode | undefined = list[idx];
  const hasNext = isSeries && idx < list.length - 1;

  const nativeTier = videoTier(srcSize.w, srcSize.h);
  const scaledSize = quality !== 'auto' && nativeTier > 0 && quality < nativeTier
    ? {
        w: Math.max(2, Math.round((srcSize.w * quality) / nativeTier)),
        h: Math.max(2, Math.round((srcSize.h * quality) / nativeTier)),
      }
    : null;
  const qOpts = qualityOptions(nativeTier);

  const goEp = (i: number) => { if (i >= 0 && i < list.length) replaceRoute(`#/play/${id}/${i}`); };
  const exit = () => replaceRoute(isSeries ? `#/series/${id}` : '#/see/movies');

  /* ----- page-level setup / teardown ----- */
  useEffect(() => {
    document.body.classList.add('playing');
    const v = videoRef.current;
    return () => {
      document.body.classList.remove('playing');
      if (v) { v.pause(); v.removeAttribute('src'); v.load(); }
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, []);

  useEffect(() => { if (!loading && (!item || item.deletedAt !== undefined)) replaceRoute('#/'); }, [loading, item]);

  /* ----- load the current video (streams from disk via an object URL; nothing is read into memory) ----- */
  const epId = ep?.id;
  useEffect(() => {
    const v = videoRef.current;
    if (!epId || !v || !item) return;
    let live = true;
    setMsg(null);
    setEpOpen(false);
    setSetOpen(false);
    setSrcSize({ w: 0, h: 0 });
    posterSaved.current = false;
    document.title = isSeries ? `E${idx + 1} · ${item.name}` : item.name;
    if (isSeries) setLastEpisode(item.id, idx);

    openVideo(epId)
      .then((file) => {
        if (!live) return;
        const old = urlRef.current;
        urlRef.current = URL.createObjectURL(file);
        v.src = urlRef.current;
        if (old) URL.revokeObjectURL(old);
        const saved = getPos(epId);
        v.addEventListener('loadedmetadata', () => {
          v.playbackRate = speed;
          if (saved && saved.t > 10 && saved.t < v.duration - 20) v.currentTime = saved.t;
        }, { once: true });
        v.play().catch(() => {});
      })
      .catch((err) => live && setMsg(toMsg(err)));

    return () => { live = false; savePosition(v, epId); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [epId, retry]);

  /* ----- apply playback speed & optional downscaled resolution canvas ----- */
  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    const el = videoRef.current as VideoFrameEl | null;
    const canvas = canvasRef.current;
    if (!el || !canvas || !scaledSize) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = srcSize.w >= 3840 ? 'low' : 'medium';

    let active = true;
    let vfcId: number | undefined;
    let rafId: number | undefined;

    const draw = () => {
      if (el.readyState >= 2) ctx.drawImage(el, 0, 0, scaledSize.w, scaledSize.h);
    };
    const schedule = () => {
      if (!active) return;
      draw();
      if (!el.paused && !el.ended) {
        if (el.requestVideoFrameCallback) vfcId = el.requestVideoFrameCallback(schedule);
        else rafId = requestAnimationFrame(schedule);
      }
    };
    const onPlay = () => schedule();

    draw();
    if (!el.paused && !el.ended) schedule();
    el.addEventListener('play', onPlay);
    el.addEventListener('seeked', draw);
    el.addEventListener('loadeddata', draw);

    return () => {
      active = false;
      if (vfcId !== undefined) el.cancelVideoFrameCallback?.(vfcId);
      if (rafId !== undefined) cancelAnimationFrame(rafId);
      el.removeEventListener('play', onPlay);
      el.removeEventListener('seeked', draw);
      el.removeEventListener('loadeddata', draw);
    };
  }, [scaledSize]);

  /* ----- controls auto-hide after 3.5s while playing (unless hovering controls) ----- */
  const uiRef = useRef(ui);
  uiRef.current = ui;
  const showUI = () => {
    if (locked) return;
    if (videoRef.current) setTime(videoRef.current.currentTime);
    setUi(true);
    setUiPoke((n) => n + 1);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (locked || e.pointerType === 'touch') return;
    const now = Date.now();
    if (now - lastMove.current < 250) return;
    lastMove.current = now;
    showUI();
  };
  useEffect(() => {
    if (!ui || !playing || epOpen || setOpen || msg || locked) return;
    const t = setTimeout(() => {
      if (!hoveringUi.current) setUi(false);
      else setUiPoke((n) => n + 1);
    }, 3500);
    return () => clearTimeout(t);
  }, [ui, uiPoke, playing, epOpen, setOpen, msg, locked]);

  /* ----- lock: everything hidden; a tap only shows "Hold to unlock" ----- */
  const flashUnlock = () => { setUnlockHint(true); setHintPoke((n) => n + 1); };
  useEffect(() => {
    if (!unlockHint || holding) return;
    const t = setTimeout(() => setUnlockHint(false), 2500);
    return () => clearTimeout(t);
  }, [unlockHint, holding, hintPoke]);

  const lock = () => { setLocked(true); setUi(false); setEpOpen(false); setSetOpen(false); flashUnlock(); };
  const unlock = () => {
    clearTimeout(holdTimer.current);
    setLocked(false); setHolding(false); setUnlockHint(false); setUi(true); setUiPoke((n) => n + 1);
  };
  const holdStart = (e: React.PointerEvent) => {
    e.preventDefault();
    setHolding(true);
    holdTimer.current = window.setTimeout(unlock, 1000);
  };
  const holdEnd = () => {
    if (!locked) return;
    clearTimeout(holdTimer.current);
    setHolding(false);
    flashUnlock();
  };

  /* ----- screen tap ----- */
  const onTap = () => {
    if (locked) return flashUnlock();
    if (setOpen) return setSetOpen(false);
    if (epOpen) return setEpOpen(false);
    if (ui) setUi(false); else showUI();
  };

  /* ----- playback helpers ----- */
  const v = () => videoRef.current!;
  const togglePlay = () => { const el = v(); if (el.paused) el.play().catch(() => {}); else el.pause(); };
  const skip = (s: number) => { const el = v(); el.currentTime = Math.max(0, Math.min(el.duration || 0, el.currentTime + s)); showUI(); };
  const chooseQuality = (q: VideoQuality) => {
    setQuality(q);
    setQualityPref(q);
    showUI();
    if (q === 'auto') {
      toast(nativeTier ? `Quality: Auto (${nativeTier}p)` : 'Quality: Auto');
    } else if (nativeTier > 0 && q > nativeTier) {
      toast(`Quality: ${q}p (source max ${nativeTier}p)`);
    } else if (nativeTier > 0) {
      const w = Math.max(2, Math.round((srcSize.w * q) / nativeTier));
      const h = Math.max(2, Math.round((srcSize.h * q) / nativeTier));
      toast(`Quality: ${q}p (${w}×${h})`);
    } else {
      toast(`Quality: ${q}p`);
    }
  };
  const chooseSpeed = (s: number) => {
    setSpeed(s);
    setSpeedPref(s);
    showUI();
    toast(`Speed: ${s}×`);
  };
  const toggleFullscreen = () => {
    if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
    const el = rootRef.current;
    if (el?.requestFullscreen) {
      el.requestFullscreen()
        .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
        .catch(() => {});
    } else {
      (videoRef.current as HTMLVideoElement & { webkitEnterFullscreen?: () => void })?.webkitEnterFullscreen?.();
    }
  };

  /* ----- keyboard (computer) ----- */
  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(undefined);
  keyHandlerRef.current = (e: KeyboardEvent) => {
    if (locked) return;
    if (e.key === 'Escape') { setSetOpen(false); setEpOpen(false); }
    else if (e.key === ' ' || e.key === 'k') { e.preventDefault(); togglePlay(); }
    else if (e.key === 'ArrowRight') skip(10);
    else if (e.key === 'ArrowLeft') skip(-10);
    else if (e.key === 'f') toggleFullscreen();
    else if (e.key === 'n' && hasNext) goEp(idx + 1);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyHandlerRef.current?.(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const onHide = () => savePosition(videoRef.current, epId);
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, [epId]);

  useEffect(() => { if (epOpen) currentEpRef.current?.scrollIntoView({ block: 'center' }); }, [epOpen]);

  /* ----- video events ----- */
  const onTimeUpdate = () => {
    const el = v();
    if (uiRef.current) setTime(el.currentTime);
    if (item && ep && !posterSaved.current && el.currentTime >= Math.min(8, (el.duration || 60) * 0.12)) {
      const needItemPoster = !item.poster;
      const needEpPoster = item.type === 'series' && !ep.poster;
      if (needItemPoster || needEpPoster) {
        const poster = capturePosterFromVideo(el);
        if (poster) {
          posterSaved.current = true;
          if (item.type === 'movie') {
            void putItem({ ...item, poster });
          } else {
            const episodes = item.episodes.map((e, i) => (i === idx && !e.poster ? { ...e, poster } : e));
            void putItem({ ...item, poster: item.poster ?? poster, episodes });
          }
        }
      } else {
        posterSaved.current = true;
      }
    }
    const now = Date.now();
    if (now - lastSave.current > 5000) { lastSave.current = now; savePosition(el, epId); }
  };
  const onEnded = () => {
    savePosition(v(), epId);
    if (hasNext) { toast('Next episode ▶'); goEp(idx + 1); } else showUI();
  };
  const onError = () => {
    if (videoRef.current?.getAttribute('src'))
      setMsg({ kind: 'error', text: "This browser can't play this video's format. MP4 (H.264) files work best." });
  };

  const shownFrac = drag ?? (dur ? time / dur : 0);
  const remaining = list.length - idx - 1;
  const icon = playing ? <PauseIcon size={20} /> : <PlayIcon size={20} />;
  const centerIcon = playing ? <PauseIcon size={28} /> : <PlayIcon size={28} />;
  const title = !item ? '' : isSeries ? `${item.name} · E${idx + 1} ${ep?.name ?? ''}` : item.name;
  const qualityLabel = quality === 'auto' ? 'Auto' : `${quality}p`;
  const activeDims = scaledSize ? `${scaledSize.w}×${scaledSize.h}` : srcSize.w ? `${srcSize.w}×${srcSize.h}` : '';

  return (
    <div
      id="player"
      ref={rootRef}
      className={[ui && 'ui', locked && 'locked', unlockHint && 'showUnlock'].filter(Boolean).join(' ')}
      onPointerMove={onPointerMove}
      onContextMenu={(e) => e.preventDefault()}
    >
      <video
        id="vid"
        ref={videoRef}
        className={scaledSize ? 'hiddenRaw' : undefined}
        playsInline
        preload="metadata"
        onPlay={() => { setPlaying(true); showUI(); }}
        onPause={() => { setPlaying(false); savePosition(videoRef.current, epId); showUI(); }}
        onLoadedMetadata={() => {
          const el = v();
          setDur(el.duration);
          setSrcSize({ w: el.videoWidth, h: el.videoHeight });
          el.playbackRate = speed;
        }}
        onTimeUpdate={onTimeUpdate}
        onEnded={onEnded}
        onError={onError}
      />
      {scaledSize && <canvas id="vidCanvas" ref={canvasRef} width={scaledSize.w} height={scaledSize.h} />}
      <div id="tap" onClick={onTap} />

      <div id="ui" onPointerDown={showUI}>
        <div
          className="pbar top"
          onPointerEnter={(e) => { if (e.pointerType !== 'touch') hoveringUi.current = true; }}
          onPointerLeave={() => { hoveringUi.current = false; }}
        >
          <button className="pb" aria-label="Back" onClick={exit}><BackIcon size={20} /></button>
          <div id="pTitle">{title}</div>
          <button className="pb txt" title="Lock screen" onClick={lock}><LockIcon size={16} /><span className="lbltxt">Lock</span></button>
        </div>

        <button id="pCenter" aria-label="Play/Pause" onClick={togglePlay}>{centerIcon}</button>

        <div
          className="pbar bottom"
          onPointerEnter={(e) => { if (e.pointerType !== 'touch') hoveringUi.current = true; }}
          onPointerLeave={() => { hoveringUi.current = false; }}
        >
          <div className="seekrow">
            <span>{fmtTime(shownFrac * dur)}</span>
            <input
              type="range" id="pSeek" min={0} max={1000} step={1}
              value={Math.round(shownFrac * 1000)}
              style={{ '--p': `${shownFrac * 100}%` } as React.CSSProperties}
              onChange={(e) => setDrag(Number(e.target.value) / 1000)}
              onPointerUp={() => { if (drag !== null && dur) v().currentTime = drag * dur; setDrag(null); }}
              onKeyUp={() => { if (drag !== null && dur) v().currentTime = drag * dur; setDrag(null); }}
            />
            <span>{fmtTime(dur)}</span>
          </div>
          <div className="btnrow">
            <button className="pb" aria-label="Play/Pause" onClick={togglePlay}>{icon}</button>
            <button className="pb txt" onClick={() => skip(-10)}><SkipBackIcon size={16} /><span>10</span></button>
            <button className="pb txt" onClick={() => skip(10)}><span>10</span><SkipFwdIcon size={16} /></button>
            <span className="grow" />
            {hasNext && (
              <button className="pb txt" onClick={() => goEp(idx + 1)}><NextIcon size={16} /><span className="lbltxt">Next</span></button>
            )}
            {isSeries && (
              <button className="pb txt" id="pEps" onClick={() => { setEpOpen(true); setSetOpen(false); }}><EpisodesIcon size={16} /><span className="lbltxt">Episodes</span></button>
            )}
            <button
              className={'pb txt' + (setOpen ? ' active' : '')}
              id="pSet"
              title="Settings"
              aria-label="Settings"
              aria-expanded={setOpen}
              onClick={() => { setSetOpen((o) => !o); setEpOpen(false); showUI(); }}
            >
              <SettingsIcon size={17} /><span className="lbltxt">{qualityLabel}</span>
            </button>
            <button className="pb" aria-label="Fullscreen" onClick={toggleFullscreen}><FullscreenIcon size={18} /></button>
          </div>
        </div>
      </div>

      <span id="pLockIcon"><LockIcon size={20} /></span>
      <button
        id="pUnlock"
        className={holding ? 'holding' : ''}
        onPointerDown={holdStart}
        onPointerUp={holdEnd}
        onPointerLeave={holdEnd}
        onPointerCancel={holdEnd}
      >
        <UnlockIcon size={17} /><span>Hold to unlock</span>
      </button>

      {setOpen && !locked && (
        <div
          id="setPanel"
          role="dialog"
          aria-label="Player settings"
          onPointerDown={showUI}
          onPointerEnter={(e) => { if (e.pointerType !== 'touch') hoveringUi.current = true; }}
          onPointerLeave={() => { hoveringUi.current = false; }}
        >
          <div className="setHead">
            <div>
              <h3>Settings</h3>
              {activeDims && (
                <div className="setSub">
                  {scaledSize ? `Scaled: ${activeDims}` : `Original: ${activeDims}`}
                </div>
              )}
            </div>
            <button className="pb setClose" aria-label="Close settings" onClick={() => { setSetOpen(false); showUI(); }}><CloseIcon size={16} /></button>
          </div>
          <div className="setSect">Quality</div>
          <div className="qList">
            {qOpts.map((opt) => {
              const cur = quality === opt;
              const tag = opt === 2160 ? '4K' : opt === 1440 ? '2K' : opt === 1080 || opt === 720 ? 'HD' : null;
              const hint = opt === 'auto'
                ? (nativeTier ? `${nativeTier}p` : 'Original')
                : nativeTier > 0 && opt > nativeTier
                  ? `Max ${nativeTier}p`
                  : nativeTier > 0 && opt === nativeTier
                    ? 'Source'
                    : null;
              return (
                <button key={opt} className={'qOpt' + (cur ? ' cur' : '')} onClick={() => chooseQuality(opt)}>
                  <span className="chk">{cur ? '✓' : ''}</span>
                  <span>{opt === 'auto' ? 'Auto' : `${opt}p`}</span>
                  {tag && <span className="tag">{tag}</span>}
                  {hint && <span className="hint">{hint}</span>}
                </button>
              );
            })}
          </div>
          <div className="setSect">Playback Speed</div>
          <div className="spdRow">
            {SPEED_OPTIONS.map((s) => (
              <button key={s} className={'spdBtn' + (speed === s ? ' cur' : '')} onClick={() => chooseSpeed(s)}>
                {s}×
              </button>
            ))}
          </div>
        </div>
      )}

      {isSeries && (
        <aside id="epPanel" className={epOpen ? 'open' : ''}>
          <div className="eh">
            <h3>{remaining ? `${remaining} remaining episode${remaining === 1 ? '' : 's'}` : 'Last episode'}</h3>
            <button className="pb" aria-label="Close episodes" onClick={() => { setEpOpen(false); showUI(); }}><CloseIcon size={17} /></button>
          </div>
          <div id="epList">
            {list.map((e, i) => (
              <div key={e.id} style={{ display: 'contents' }}>
                {i === 0 && idx > 0 && <div className="sect">Watched</div>}
                {i === idx && <div className="sect">Now playing</div>}
                {i === idx + 1 && <div className="sect">Up next</div>}
                <button
                  ref={i === idx ? currentEpRef : undefined}
                  className={'pe' + (i === idx ? ' cur' : i < idx ? ' past' : '')}
                  onClick={() => goEp(i)}
                >
                  <span className="n">E{i + 1}</span>
                  <span className="grow ellip">
                    {e.name}
                    <small>{i === idx ? 'Now playing' : fmtSize(e.size)}</small>
                  </span>
                </button>
              </div>
            ))}
          </div>
        </aside>
      )}

      {msg && (
        <div id="pMsg">
          <div style={{ fontSize: 36 }}>{msg.kind === 'permission' ? '🔐' : msg.kind === 'missing' ? '📁' : '⚠️'}</div>
          <div>{msg.text}</div>
          {msg.kind === 'permission' ? (
            <button className="btn primary" onClick={() => setRetry((n) => n + 1)}>Allow &amp; Play</button>
          ) : (
            <button className="btn ghost" onClick={exit}>Go back</button>
          )}
        </div>
      )}
    </div>
  );
}
