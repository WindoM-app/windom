import { useEffect, useState } from 'react';
import { localStore } from '../../lib/chrome-storage';
import { extensionUrl } from '../../lib/chrome-runtime';
import { DEFAULT_GRADIENT } from '../../lib/background-constants';

/**
 * The CSS `background-image` the page would have with this wallpaper source. Pictures stay on the
 * device, so both sides of a comparison draw from what is here.
 */
export function useWallpaper(source: 'unsplash' | 'local', userId: string | undefined): string {
  const [image, setImage] = useState('');
  useEffect(() => {
    let live = true;
    const load = async () => {
      let url: string | undefined;
      if (source === 'unsplash') {
        url = (await localStore.get<{ imageUrl?: string } | null>('unsplashCache', null))?.imageUrl;
      } else {
        const own = userId ? await localStore.get<string | null>(`localBackgroundImage_${userId}`, null) : null;
        url =
          own ??
          (await localStore.get<string | null>('localBackgroundImage', null)) ??
          extensionUrl('images/bundled-bg.jpg');
      }
      if (live) setImage(url ? `url(${JSON.stringify(url)})` : DEFAULT_GRADIENT);
    };
    void load();
    return () => {
      live = false;
    };
  }, [source, userId]);
  return image;
}
