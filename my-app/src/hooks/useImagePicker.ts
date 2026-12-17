import * as ImagePicker from 'expo-image-picker';
import { useCallback, useState } from 'react';
import { Alert, Linking } from 'react-native';

type PickOptions = {
  allowsMultipleSelection?: boolean;
  selectionLimit?: number;
  aspect?: [number, number];
};

/**
 * Wraps expo-image-picker with the two things every caller needs: a clear
 * message when permission was denied for good, and compression tuned for
 * uploads over mobile data.
 */
export function useImagePicker() {
  const [isPicking, setIsPicking] = useState(false);

  const ensurePermission = useCallback(async (kind: 'library' | 'camera') => {
    const request =
      kind === 'camera'
        ? ImagePicker.requestCameraPermissionsAsync
        : ImagePicker.requestMediaLibraryPermissionsAsync;

    const result = await request();
    if (result.granted) return true;

    if (!result.canAskAgain) {
      Alert.alert(
        kind === 'camera' ? 'Camera access needed' : 'Photo access needed',
        'Turn it on in Settings to add photos.',
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open settings', onPress: () => void Linking.openSettings() },
        ],
      );
    }
    return false;
  }, []);

  const pickFromLibrary = useCallback(
    async (options: PickOptions = {}): Promise<string[]> => {
      if (!(await ensurePermission('library'))) return [];

      setIsPicking(true);
      try {
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsMultipleSelection: options.allowsMultipleSelection ?? false,
          selectionLimit: options.selectionLimit ?? 1,
          allowsEditing: !options.allowsMultipleSelection,
          aspect: options.aspect,
          // 0.6 keeps photos legible while roughly halving upload size.
          quality: 0.6,
        });
        if (result.canceled) return [];
        return result.assets.map((asset) => asset.uri);
      } finally {
        setIsPicking(false);
      }
    },
    [ensurePermission],
  );

  const takePhoto = useCallback(
    async (options: PickOptions = {}): Promise<string[]> => {
      if (!(await ensurePermission('camera'))) return [];

      setIsPicking(true);
      try {
        const result = await ImagePicker.launchCameraAsync({
          allowsEditing: true,
          aspect: options.aspect,
          quality: 0.6,
        });
        if (result.canceled) return [];
        return result.assets.map((asset) => asset.uri);
      } finally {
        setIsPicking(false);
      }
    },
    [ensurePermission],
  );

  return { pickFromLibrary, takePhoto, isPicking };
}
