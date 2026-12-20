import * as Notifications from 'expo-notifications';
import { DarkTheme, DefaultTheme, router, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, useColorScheme } from 'react-native';

import { configureNotifications } from '@/lib/notify';
import { useColors } from '@/lib/theme';
import { AuthProvider, useAuth } from '@/providers/auth';
import { WorkspaceProvider } from '@/providers/workspace';

SplashScreen.preventAutoHideAsync();

/** Open the screen a tapped notification points at (`data.url`). */
function useNotificationRouting(enabled: boolean) {
  useEffect(() => {
    if (!enabled || Platform.OS === 'web') return;
    const open = (response: Notifications.NotificationResponse | null | undefined) => {
      const url = response?.notification.request.content.data?.url;
      if (typeof url === 'string' && url.startsWith('/')) router.push(url as never);
    };
    void Notifications.getLastNotificationResponseAsync().then((r) => {
      open(r);
      if (r) void Notifications.clearLastNotificationResponseAsync();
    });
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [enabled]);
}

function RootNavigator() {
  const { session, isLoading } = useAuth();
  const c = useColors();
  const signedIn = Boolean(session);

  useEffect(() => {
    void configureNotifications();
  }, []);

  useEffect(() => {
    if (!isLoading) SplashScreen.hide();
  }, [isLoading]);

  useNotificationRouting(signedIn);

  if (isLoading) return null;

  return (
    <Stack
      screenOptions={{
        headerShadowVisible: false,
        headerStyle: { backgroundColor: c.background },
        headerTintColor: c.primary,
        headerTitleStyle: { color: c.text },
        contentStyle: { backgroundColor: c.background },
      }}>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="task/[id]" options={{ title: 'Task', headerBackTitle: 'Back' }} />
        <Stack.Screen name="task/new" options={{ title: 'New task', presentation: 'modal' }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        <Stack.Screen name="sign-up" options={{ title: 'Create account', headerBackTitle: 'Sign in' }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const scheme = useColorScheme();
  return (
    <ThemeProvider value={scheme === 'dark' ? DarkTheme : DefaultTheme}>
      <AuthProvider>
        <WorkspaceProvider>
          <StatusBar style="auto" />
          <RootNavigator />
        </WorkspaceProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
