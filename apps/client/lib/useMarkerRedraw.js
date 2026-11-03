import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

// react-native-maps draws a <Marker> with child views into a bitmap. With
// tracksViewChanges on (the default) Android redraws that bitmap every frame
// for as long as the map is open, which costs CPU, battery and memory. This
// turns it on only briefly after what the marker shows has changed, long
// enough for the new content to be captured, then off again.
const SETTLE_MS = 600;

/** @param {string} contentKey changes whenever the marker's view should look different */
export function useMarkerRedraw(contentKey) {
  const [tracking, setTracking] = useState(true);
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    setTracking(true);
    const t = setTimeout(() => setTracking(false), SETTLE_MS);
    return () => clearTimeout(t);
  }, [contentKey]);
  // iOS doesn't redraw custom markers every frame; leave it on there.
  return Platform.OS === 'android' ? tracking : true;
}
