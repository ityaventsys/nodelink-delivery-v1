import { View, Image, StyleSheet } from 'react-native';

export default function LogoMark({ size = 40, showWordmark = true }) {
  return (
    <View style={styles.row}>
      <Image
        source={require('../assets/logo-mark.png')}
        style={{ width: size, height: size }}
        resizeMode="contain"
      />
      {showWordmark ? (
        <Image
          source={require('../assets/brand.png')}
          style={{ height: size * 0.55, width: size * 3.4 }}
          resizeMode="contain"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});