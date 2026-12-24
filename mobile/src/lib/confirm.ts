import { Alert, Platform } from 'react-native';

/** Ask before something that can't be undone. Resolves false on cancel or dismiss. */
export function confirm(title: string, message: string, action: string): Promise<boolean> {
  // React Native's Alert does nothing in a browser.
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: action, style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}
