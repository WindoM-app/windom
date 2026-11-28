import { lazy, Suspense } from 'react';
import { useSpotifyLibraryOpen } from '../../hooks/useSpotifyLibrary';

// The catalogue is loaded only when someone opens it.
const SpotifyLibraryDialog = lazy(() =>
  import('./SpotifyLibraryDialog').then((m) => ({ default: m.SpotifyLibraryDialog })),
);

export function SpotifyLibrary() {
  const { open, close } = useSpotifyLibraryOpen();
  if (!open) return null;
  return (
    <Suspense>
      <SpotifyLibraryDialog onClose={close} />
    </Suspense>
  );
}
