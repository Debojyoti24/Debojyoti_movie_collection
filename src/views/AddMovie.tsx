import { useState, type FormEvent } from 'react';
import { FilmIcon, PlusIcon } from '../components/icons';
import { Page, useUi } from '../components/ui';
import { putFile, putItem } from '../db';
import { blobFromStored, capturePosterFromBlob, pickVideos } from '../files';
import { replaceRoute } from '../router';
import type { PickedFile } from '../types';
import { cleanName, errorText, fmtSize, uid } from '../utils';

export default function AddMovie() {
  const { toast, setBusy } = useUi();
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<PickedFile | null>(null);

  async function choose() {
    const [file] = await pickVideos(false);
    if (!file) return;
    setPicked(file);
    if (!name.trim()) setName(cleanName(file.name));
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !picked) return;
    setBusy(picked.src.kind === 'blob' ? 'Saving movie… large files can take a minute.' : 'Saving…');
    try {
      const fileId = uid();
      await putFile(fileId, picked.src);
      const poster = await capturePosterFromBlob(await blobFromStored(picked.src)).catch(() => null);
      await putItem({
        id: uid(),
        type: 'movie',
        name: name.trim(),
        created: Date.now(),
        file: { id: fileId, name: picked.name, size: picked.size },
        ...(poster ? { poster } : {}),
      });
      toast('Movie added ✓');
      replaceRoute('#/see/movies');
    } catch (err) {
      alert('Could not save: ' + errorText(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Page title="Add Movie" parent="#/add">
      <form className="form" onSubmit={save}>
        <label>
          Movie name
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. The Long Road" autoComplete="off" required />
        </label>
        <div className="field">
          <span className="lbl">Movie file</span>
          <button type="button" className="btn ghost" onClick={choose}><PlusIcon size={17} /><span>Choose movie from device</span></button>
          <div className={'picked row' + (picked ? '' : ' muted')}>
            {picked ? <><FilmIcon size={16} /> <span className="ellip">{picked.name}</span> <span className="muted">· {fmtSize(picked.size)}</span></> : 'No file chosen'}
          </div>
        </div>
        <button className="btn primary" disabled={!picked || !name.trim()}>Save Movie</button>
      </form>
    </Page>
  );
}
