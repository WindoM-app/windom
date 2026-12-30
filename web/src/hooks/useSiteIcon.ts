import { useEffect, useState } from 'react';
import { cachedLocalIcon, findLocalIcon } from '../lib/site-icon';
import { getFaviconUrl } from '../utils/url';

/**
 * Where to load a link's icon from: Chrome's saved icons, or Google when the
 * user switched that on. `src` is '' while there is none to show.
 */
export function useSiteIcon(url: string, fromGoogle: boolean) {
  const [local, setLocal] = useState({ url: '', src: '' });
  const [failed, setFailed] = useState('');

  useEffect(() => {
    if (fromGoogle) return;
    let current = true;
    void findLocalIcon(url).then((src) => {
      if (current) setLocal({ url, src });
    });
    return () => {
      current = false;
    };
  }, [url, fromGoogle]);

  let src = fromGoogle ? getFaviconUrl(url, true) : cachedLocalIcon(url);
  if (!fromGoogle && local.url === url) src = local.src;

  return { src: src === failed ? '' : src, onError: () => setFailed(src) };
}
