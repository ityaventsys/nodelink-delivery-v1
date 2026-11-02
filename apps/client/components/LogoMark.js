import { Image } from 'react-native';

// logo-horizontal.png is 1266x200: the mark and the wordmark in one image.
const HORIZONTAL_RATIO = 1266 / 200;

export default function LogoMark({ size = 40, showWordmark = true }) {
  if (!showWordmark) {
    return (
      <Image
        source={require('../assets/logo-mark.png')}
        style={{ width: size, height: size }}
        resizeMode="contain"
      />
    );
  }
  const height = size * 0.75;
  return (
    <Image
      source={require('../assets/logo-horizontal.png')}
      style={{ height, width: height * HORIZONTAL_RATIO }}
      resizeMode="contain"
    />
  );
}
