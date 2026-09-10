import { Stack } from 'expo-router';
import { colors } from '@nodelink/shared';
import StackHeader from '../../components/StackHeader';

export default function MainLayout() {
  return (
    <Stack
      screenOptions={{
        // Custom header so we control the top spacing — native-stack won't
        // honour headerStyle.height. See components/StackHeader.js.
        header: (props) => <StackHeader {...props} />,
        contentStyle: { backgroundColor: colors.canvas },
      }}
    />
  );
}
