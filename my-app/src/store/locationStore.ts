import { create } from 'zustand';

import {
  fallbackLocation,
  locationService,
  type LocationPermission,
  type ResolvedLocation,
} from '@/lib/location';
import type { LatLng, PlaceSelection } from '@/types/models';

type LocationState = {
  location: ResolvedLocation;
  permission: LocationPermission;
  isResolving: boolean;
  /** True once the user has picked a place by hand; stops GPS overriding it. */
  isManual: boolean;

  initialize: () => Promise<void>;
  requestPrecise: () => Promise<ResolvedLocation>;
  setManualLocation: (place: PlaceSelection) => void;
  clearManualLocation: () => Promise<void>;
};

export const useLocationStore = create<LocationState>((set, get) => ({
  location: fallbackLocation,
  permission: 'undetermined',
  isResolving: false,
  isManual: false,

  async initialize() {
    set({ isResolving: true });
    try {
      const permission = await locationService.getPermissionStatus();
      set({ permission });

      if (permission === 'granted' && !get().isManual) {
        const location = await locationService.getCurrentLocation();
        set({ location });
      }
    } finally {
      set({ isResolving: false });
    }
  },

  /** Asks for permission if needed. Denial is handled, not thrown. */
  async requestPrecise() {
    set({ isResolving: true });
    try {
      const location = await locationService.getCurrentLocation({ requestIfNeeded: true });
      const permission = await locationService.getPermissionStatus();
      set({ location, permission, isManual: false });
      return location;
    } finally {
      set({ isResolving: false });
    }
  },

  setManualLocation(place: PlaceSelection) {
    set({
      isManual: true,
      location: {
        coords: { latitude: place.latitude, longitude: place.longitude },
        label: place.label,
        city: place.city ?? null,
        isFallback: false,
      },
    });
  },

  async clearManualLocation() {
    set({ isManual: false });
    await get().initialize();
  },
}));

export const useCoords = (): LatLng => useLocationStore((state) => state.location.coords);
