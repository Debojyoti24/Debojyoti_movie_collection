import { useEffect, useState } from 'react';

/** Tiny hash router: "#/see/movies" -> ["see", "movies"]. Hash routes keep the browser/phone Back button working. */
export function useRoute(): string[] {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const onChange = () => { setHash(location.hash); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash.slice(2).split('/').filter(Boolean);
}

/** Navigate without adding a history entry. */
export const replaceRoute = (hash: string) => location.replace(hash);
