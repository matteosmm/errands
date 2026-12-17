import NetInfo from '@react-native-community/netinfo';
import { useEffect, useState } from 'react';

export type NetworkStatus = {
  isOnline: boolean;
  /** Null until the first NetInfo reading arrives. */
  connectionType: string | null;
};

/**
 * Connectivity, treated optimistically: `isInternetReachable` is null on some
 * Android builds, and assuming "offline" there would show a false banner. Only
 * an explicit `false` counts as offline.
 */
export function useNetworkStatus(): NetworkStatus {
  const [status, setStatus] = useState<NetworkStatus>({ isOnline: true, connectionType: null });

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      const reachable = state.isInternetReachable;
      setStatus({
        isOnline: state.isConnected !== false && reachable !== false,
        connectionType: state.type,
      });
    });

    void NetInfo.fetch().then((state) => {
      setStatus({
        isOnline: state.isConnected !== false && state.isInternetReachable !== false,
        connectionType: state.type,
      });
    });

    return unsubscribe;
  }, []);

  return status;
}
