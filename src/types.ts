export interface Episode {
  /** id of the stored file (also used for watch progress) */
  id: string;
  name: string;
  size: number;
  poster?: string;
}

export interface Movie {
  id: string;
  type: 'movie';
  name: string;
  created: number;
  file: Episode;
  poster?: string;
  deletedAt?: number;
}

export interface Series {
  id: string;
  type: 'series';
  name: string;
  created: number;
  episodes: Episode[];
  poster?: string;
  deletedAt?: number;
}

export type Item = Movie | Series;

/** What is kept for each video: a link to the file on disk (Chrome/Edge) or the browser's own copy. */
export type StoredFile =
  | { kind: 'handle'; handle: FileSystemFileHandle }
  | { kind: 'blob'; blob: Blob };

export interface PickedFile {
  name: string;
  size: number;
  src: StoredFile;
}
