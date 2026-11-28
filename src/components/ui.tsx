import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { getTrashCount } from '../db';
import { replaceRoute, useRoute } from '../router';
import { BackIcon, FilmIcon, HomeIcon, PlayIcon, PlusIcon, TrashIcon, TvIcon } from './icons';

/* ---------- toast + busy overlay + confirm modal ---------- */
export interface ConfirmOpts {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface UiApi {
  toast: (msg: string) => void;
  setBusy: (text: string | null) => void;
  confirm: (opts: ConfirmOpts) => Promise<boolean>;
  trashCount: number;
  refreshTrash: () => void;
}

const UiContext = createContext<UiApi>({
  toast: () => {},
  setBusy: () => {},
  confirm: async () => false,
  trashCount: 0,
  refreshTrash: () => {},
});
export const useUi = () => useContext(UiContext);

export function UiProvider({ children }: { children: ReactNode }) {
  const [toastMsg, setToastMsg] = useState('');
  const [toastOn, setToastOn] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [trashCount, setTrashCount] = useState(0);
  const [dialog, setDialog] = useState<(ConfirmOpts & { resolve: (ok: boolean) => void }) | null>(null);
  const timer = useRef<number>(undefined);

  const refreshTrash = useCallback(() => {
    void getTrashCount().then(setTrashCount).catch(() => {});
  }, []);

  useEffect(() => { refreshTrash(); }, [refreshTrash]);

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    setToastOn(true);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToastOn(false), 2400);
  }, []);

  const confirm = useCallback((opts: ConfirmOpts) => {
    return new Promise<boolean>((resolve) => {
      setDialog({ ...opts, resolve });
    });
  }, []);

  const closeDialog = useCallback((ok: boolean) => {
    setDialog((d) => {
      d?.resolve(ok);
      return null;
    });
  }, []);

  useEffect(() => {
    if (!dialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDialog(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialog, closeDialog]);

  return (
    <UiContext.Provider value={{ toast, setBusy, confirm, trashCount, refreshTrash }}>
      {children}
      {busy !== null && (
        <div id="busy">
          <div>
            <span className="spin" />
            <span>{busy}</span>
          </div>
        </div>
      )}
      {dialog && (
        <div className="modalWrap" onClick={() => closeDialog(false)}>
          <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <h3>{dialog.title}</h3>
            <p className="muted">{dialog.message}</p>
            <div className="modalBtns">
              <button className="btn ghost sm" onClick={() => closeDialog(false)}>
                {dialog.cancelLabel ?? 'Cancel'}
              </button>
              <button
                className={'btn sm ' + (dialog.danger ? 'danger' : 'primary')}
                autoFocus
                onClick={() => closeDialog(true)}
              >
                {dialog.confirmLabel ?? 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
      <div id="toast" className={toastOn ? 'show' : ''}>{toastMsg}</div>
    </UiContext.Provider>
  );
}

/* ---------- page chrome (modern top nav + mobile bottom tab bar) ---------- */
export function Page({ title, parent, children }: { title: string; parent?: string; hideTrash?: boolean; children: ReactNode }) {
  const { trashCount, refreshTrash } = useUi();
  const [a, b] = useRoute();
  document.title = title === "Debojyoti's Movie Collection" ? title : `${title} · Debojyoti's Movie Collection`;
  useEffect(() => { refreshTrash(); }, [refreshTrash, title]);

  const isHome = !a;
  const isMovies = a === 'see' && b === 'movies';
  const isSeries = (a === 'see' && b === 'series') || a === 'series';
  const isAdd = a === 'add';
  const isTrash = a === 'trash';

  return (
    <>
      <header>
        <div className="headInner">
          <div className="headLeft">
            {parent && (
              <button id="backBtn" aria-label="Back" onClick={() => replaceRoute(parent)}>
                <BackIcon size={20} />
              </button>
            )}
            <a className="brandLink" href="#/">
              <span className="brandMark" aria-hidden="true"><PlayIcon size={14} /></span>
              <span className="brandText">
                <strong>Debojyoti&apos;s</strong>
                <small>Movie Collection</small>
              </span>
            </a>
          </div>

          <nav className="topNav" aria-label="Main navigation">
            <a className={'navPill' + (isHome ? ' cur' : '')} href="#/">
              <HomeIcon size={16} /><span>Home</span>
            </a>
            <a className={'navPill' + (isMovies ? ' cur' : '')} href="#/see/movies">
              <FilmIcon size={16} /><span>Movies</span>
            </a>
            <a className={'navPill' + (isSeries ? ' cur' : '')} href="#/see/series">
              <TvIcon size={16} /><span>Series</span>
            </a>
            <a className={'navPill' + (isAdd ? ' cur' : '')} href="#/add">
              <PlusIcon size={16} /><span>Add</span>
            </a>
            <a className={'navPill' + (isTrash ? ' cur' : '')} href="#/trash">
              <TrashIcon size={16} /><span>Trash</span>
              {trashCount > 0 && <span className="trashBadge">{trashCount}</span>}
            </a>
          </nav>

          {!isHome && (
            <div className="headTitle ellip">{title}</div>
          )}
        </div>
      </header>

      <main className="fadeIn">{children}</main>

      <nav className="mobNav" aria-label="Mobile navigation">
        <a className={'mobTab' + (isHome ? ' cur' : '')} href="#/">
          <HomeIcon size={19} /><span>Home</span>
        </a>
        <a className={'mobTab' + (isMovies ? ' cur' : '')} href="#/see/movies">
          <FilmIcon size={19} /><span>Movies</span>
        </a>
        <a className={'mobTab' + (isSeries ? ' cur' : '')} href="#/see/series">
          <TvIcon size={19} /><span>Series</span>
        </a>
        <a className={'mobTab' + (isAdd ? ' cur' : '')} href="#/add">
          <PlusIcon size={19} /><span>Add</span>
        </a>
        <a className={'mobTab' + (isTrash ? ' cur' : '')} href="#/trash">
          <span className="mobIcWrap">
            <TrashIcon size={19} />
            {trashCount > 0 && <i className="mobDot">{trashCount}</i>}
          </span>
          <span>Trash</span>
        </a>
      </nav>
    </>
  );
}

export function Choice({ href, icon, label, sub }: { href: string; icon: ReactNode; label: string; sub: string }) {
  return (
    <a className="choice" href={href}>
      <span className="ic">{icon}</span>
      <b>{label}</b>
      <small>{sub}</small>
    </a>
  );
}

export function Empty({ msg, href, button }: { msg: string; href: string; button: string }) {
  return (
    <div className="empty">
      <div className="emptyIc"><FilmIcon size={34} /></div>
      <p>{msg}</p>
      <a className="btn primary" href={href}>{button}</a>
    </div>
  );
}

export function Loading() {
  return <div className="empty"><span className="spin" style={{ display: 'inline-block' }} /></div>;
}
