import { Stack } from 'expo-router';

import { useTheme } from '@/theme';

export default function LaundryLayout() {
  const { colors } = useTheme();

  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.textPrimary,
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen
        name="index"
        options={{
          title: 'Chapa Express',
          headerLargeTitle: false,
        }}
      />
      <Stack.Screen
        name="new"
        options={{
          title: 'New Laundry Order',
          presentation: 'modal',
        }}
      />
      <Stack.Screen
        name="[id]"
        options={{
          title: 'Order Details',
        }}
      />
      <Stack.Screen
        name="driver"
        options={{
          title: 'Driver Dashboard',
          headerShown: false,
        }}
      />
    </Stack>
  );
}
