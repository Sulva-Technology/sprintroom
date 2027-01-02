import * as Notifications from 'expo-notifications';
import { DarkTheme, DefaultTheme, router, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, useColorScheme } from 'react-native';

import { unreadItems } from '@/api/inbox';
import { handleAlarmResponse } from '@/lib/alarms';
import { announceInbox, configureNotifications } from '@/lib/notify';
import { useColors } from '@/lib/theme';
import { getSyncStatus, subscribeToData } from '@/offline';
import { registerBackgroundSync } from '@/offline/background';
import { AuthProvider, useAuth } from '@/providers/auth';
import { WorkspaceProvider } from '@/providers/workspace';

SplashScreen.preventAutoHideAsync();

/** Open the screen a tapped notification points at (`data.url`). */
function useNotificationRouting(enabled: boolean) {
  useEffect(() => {
    if (!enabled || Platform.OS === 'web') return;
    const open = (response: Notifications.NotificationResponse | null | undefined) => {
      if (response) handleAlarmResponse(response);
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
  const { userId } = useAuth();
  const c = useColors();
  const signedIn = userId !== null;

  useEffect(() => {
    void configureNotifications();
    void registerBackgroundSync();
    SplashScreen.hide();
  }, []);

  useNotificationRouting(signedIn);

  // A cheer, nudge or assignment that arrives while the app is open shows up at once.
  useEffect(() => {
    if (!userId) return;
    return subscribeToData(() => {
      if (getSyncStatus().ready) void announceInbox(userId, unreadItems());
    });
  }, [userId]);

  return (
    <Stack
      screenOptions={{
        headerShadowVisible: false,
        // Each screen draws its own frosted glass behind the header.
        headerTransparent: true,
        headerTintColor: c.text,
        headerTitleStyle: { color: c.text, fontWeight: '600' },
        contentStyle: { backgroundColor: c.background },
      }}>
      <Stack.Protected guard={signedIn} redirectTo="sign-in">
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="tour" options={{ headerShown: false }} />
        <Stack.Screen name="task/[id]" options={{ title: 'Task', headerBackTitle: 'Back' }} />
        <Stack.Screen name="task/new" options={{ title: 'New task', presentation: 'modal' }} />
        <Stack.Screen name="project/[id]" options={{ title: 'Project', headerBackTitle: 'Back' }} />
        <Stack.Screen name="project/edit" options={{ title: 'Project', presentation: 'modal' }} />
        <Stack.Screen name="workspace/new" options={{ title: 'New workspace', presentation: 'modal' }} />
        <Stack.Screen name="workspace/members" options={{ title: 'Members', headerBackTitle: 'Back' }} />
        <Stack.Screen name="invites" options={{ title: 'Invites', headerBackTitle: 'Back' }} />
        <Stack.Screen name="team" options={{ title: 'Team pulse', headerBackTitle: 'Back' }} />
        <Stack.Screen name="cycle" options={{ title: 'Cycle', headerBackTitle: 'Back' }} />
        <Stack.Screen name="rhythms" options={{ title: 'Rhythms', headerBackTitle: 'Back' }} />
        <Stack.Screen name="friends" options={{ title: 'Friends', headerBackTitle: 'Back' }} />
        <Stack.Screen name="rhythm/edit" options={{ title: 'Rhythm', presentation: 'modal' }} />
        <Stack.Screen name="finances" options={{ title: 'Finances', headerBackTitle: 'Back' }} />
        <Stack.Screen name="alarm/edit" options={{ title: 'Alarm', presentation: 'modal' }} />
        <Stack.Screen name="sync" options={{ title: 'Sync', headerBackTitle: 'Back' }} />
        <Stack.Screen name="account" options={{ title: 'Your account', headerBackTitle: 'Back' }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn} redirectTo="(tabs)">
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        <Stack.Screen name="sign-up" options={{ title: 'Create account', headerBackTitle: 'Sign in' }} />
        <Stack.Screen name="verify" options={{ title: 'Confirm your email', headerBackTitle: 'Back' }} />
        <Stack.Screen name="reset-password" options={{ title: 'Reset password', headerBackTitle: 'Sign in' }} />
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
