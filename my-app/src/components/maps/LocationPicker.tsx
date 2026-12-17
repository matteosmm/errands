import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Appear, PressableScale } from '@/components/motion';
import { radii, spacing } from '@/constants/theme';
import { locationService } from '@/lib/location';
import { useLocationStore } from '@/store/locationStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { LatLng, PlaceSelection } from '@/types/models';

import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Input } from '../ui/Input';
import { useDebouncedValue } from '../ui/SearchBar';
import { Text } from '../ui/Text';

import { MapCanvas, type MapCanvasHandle, type MapMarker } from './MapCanvas';

export type LocationPickerProps = {
  value: PlaceSelection | null;
  onChange: (place: PlaceSelection) => void;
  height?: number;
  /** Shows a button that opens the map full screen. On by default. */
  expandable?: boolean;
  /** Heading of the full-screen map, e.g. "Set the drop-off". */
  title?: string;
  /** How the chosen point is drawn. */
  markerKind?: MapMarker['kind'];
  /** Other points for context — e.g. the pickup while choosing the drop-off. */
  otherMarkers?: MapMarker[];
};

/**
 * Tap the map or search a place. Works with location permission denied — the
 * map just starts on Lusaka instead of the user's position.
 *
 * The inline map is deliberately small so the form around it stays visible;
 * the expand button opens the same picker full screen for placing a pin
 * precisely — a gate, a shop front, the right side of the road.
 */
export function LocationPicker({
  value,
  onChange,
  height = 260,
  expandable = true,
  title = 'Pick the location',
  markerKind = 'pin',
  otherMarkers = [],
}: LocationPickerProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const storeLocation = useLocationStore((state) => state.location);
  const [expanded, setExpanded] = useState(false);
  const picking = usePinPicking(onChange, value);

  return (
    <View style={styles.container}>
      <PlaceSearch onPick={onChange} />

      <View style={[styles.mapWrap, { height }]}>
        <PickerMap value={value} onMapPress={picking.dropPin} markerKind={markerKind} otherMarkers={otherMarkers} />

        <Pressable
          onPress={() => void picking.locateMe()}
          style={styles.locateButton}
          accessibilityRole="button"
          accessibilityLabel="Use my current location"
        >
          {picking.locating ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : (
            <Icon name="locate" size={18} color={colors.accent} />
          )}
        </Pressable>

        {expandable ? (
          <PressableScale
            onPress={() => setExpanded(true)}
            haptic="light"
            style={styles.expandButton}
            accessibilityRole="button"
            accessibilityLabel="Expand the map"
          >
            <Icon name="expand-outline" size={16} color={colors.textPrimary} />
            <Text variant="micro">Expand</Text>
          </PressableScale>
        ) : null}
      </View>

      <SelectionRow value={value} />

      {expandable ? (
        <Modal
          visible={expanded}
          animationType="slide"
          presentationStyle="fullScreen"
          statusBarTranslucent
          onRequestClose={() => setExpanded(false)}
        >
          <FullScreenPicker
            title={title}
            value={value}
            onChange={onChange}
            markerKind={markerKind}
            otherMarkers={otherMarkers}
            userLocation={storeLocation.isFallback ? null : storeLocation.coords}
            onClose={() => setExpanded(false)}
          />
        </Modal>
      ) : null}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* Full screen                                                                 */
/* -------------------------------------------------------------------------- */

function FullScreenPicker({
  title,
  value,
  onChange,
  markerKind,
  otherMarkers,
  userLocation,
  onClose,
}: {
  title: string;
  value: PlaceSelection | null;
  onChange: (place: PlaceSelection) => void;
  markerKind: MapMarker['kind'];
  otherMarkers: MapMarker[];
  userLocation: LatLng | null;
  onClose: () => void;
}) {
  const { colors, elevation } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const mapRef = useRef<MapCanvasHandle>(null);
  const picking = usePinPicking(onChange, value);

  return (
    <View style={styles.fullScreen}>
      <View style={[styles.fullHeader, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable onPress={onClose} hitSlop={10} style={styles.roundButton} accessibilityRole="button" accessibilityLabel="Close the map">
          <Icon name="chevron-down" size={22} color={colors.textPrimary} />
        </Pressable>
        <View style={styles.flex}>
          <Text variant="subheading">{title}</Text>
          <Text variant="micro" tone="muted">
            Tap the map to drop the pin, or search for a place.
          </Text>
        </View>
      </View>

      <View style={styles.fullSearch}>
        <PlaceSearch onPick={onChange} />
      </View>

      <View style={styles.fullMap}>
        <PickerMap
          ref={mapRef}
          value={value}
          onMapPress={picking.dropPin}
          markerKind={markerKind}
          otherMarkers={otherMarkers}
          userLocation={userLocation}
          zoom={16}
          frameAll
        />

        <View style={styles.mapControls}>
          <Pressable onPress={() => mapRef.current?.zoomBy(1)} style={[styles.controlButton, elevation.floating]} accessibilityRole="button" accessibilityLabel="Zoom in">
            <Icon name="add" size={20} color={colors.textPrimary} />
          </Pressable>
          <Pressable onPress={() => mapRef.current?.zoomBy(-1)} style={[styles.controlButton, elevation.floating]} accessibilityRole="button" accessibilityLabel="Zoom out">
            <Icon name="remove" size={20} color={colors.textPrimary} />
          </Pressable>
          <Pressable
            onPress={() => void picking.locateMe()}
            style={[styles.controlButton, elevation.floating]}
            accessibilityRole="button"
            accessibilityLabel="Use my current location"
          >
            {picking.locating ? (
              <ActivityIndicator size="small" color={colors.accent} />
            ) : (
              <Icon name="locate" size={19} color={colors.accent} />
            )}
          </Pressable>
        </View>
      </View>

      <Appear from="below" style={[styles.fullFooter, elevation.floating, { paddingBottom: insets.bottom + spacing.md }]}>
        <SelectionRow value={value} large />
        <Button
          label={value ? 'Confirm this location' : 'Tap the map to drop a pin'}
          icon={value ? 'checkmark' : 'hand-left-outline'}
          disabled={!value}
          onPress={onClose}
        />
      </Appear>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* Shared pieces                                                               */
/* -------------------------------------------------------------------------- */

/** Dropping a pin and "use my location", with the address filled in after. */
function usePinPicking(onChange: (place: PlaceSelection) => void, value: PlaceSelection | null) {
  const requestPrecise = useLocationStore((state) => state.requestPrecise);
  const [locating, setLocating] = useState(false);

  const dropPin = async (coords: LatLng) => {
    // Show the pin immediately, then fill in the address once it resolves.
    onChange({ ...coords, label: 'Selected location', city: value?.city ?? null });
    const place = await locationService.reverseGeocode(coords);
    if (place) onChange(place);
  };

  const locateMe = async () => {
    setLocating(true);
    try {
      const resolved = await requestPrecise();
      onChange({
        latitude: resolved.coords.latitude,
        longitude: resolved.coords.longitude,
        label: resolved.label,
        city: resolved.city,
      });
    } finally {
      setLocating(false);
    }
  };

  return { dropPin, locateMe, locating };
}

function PlaceSearch({ onPick }: { onPick: (place: PlaceSelection) => void }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PlaceSelection[]>([]);
  const [searching, setSearching] = useState(false);
  const debouncedQuery = useDebouncedValue(query, 500);

  useEffect(() => {
    let active = true;
    if (debouncedQuery.trim().length < 3) {
      setResults([]);
      return;
    }

    setSearching(true);
    void locationService
      .searchPlaces(debouncedQuery)
      .then((places) => {
        if (active) setResults(places);
      })
      .finally(() => {
        if (active) setSearching(false);
      });

    return () => {
      active = false;
    };
  }, [debouncedQuery]);

  return (
    <View style={styles.searchBlock}>
      <Input
        value={query}
        onChangeText={setQuery}
        placeholder="Search for an area, e.g. Kabulonga"
        icon="search"
        rightIcon={searching ? undefined : query ? 'close-circle' : undefined}
        onRightIconPress={() => setQuery('')}
      />

      {results.length > 0 ? (
        <View style={styles.results}>
          {results.map((place) => (
            <Pressable
              key={`${place.latitude},${place.longitude}`}
              onPress={() => {
                onPick(place);
                setQuery('');
                setResults([]);
              }}
              style={({ pressed }) => [styles.result, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <Icon name="location-outline" size={16} color={colors.textMuted} />
              <Text variant="caption" numberOfLines={1} style={styles.flex}>
                {place.label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const PickerMap = ({
  ref,
  value,
  onMapPress,
  markerKind,
  otherMarkers,
  userLocation,
  zoom = 14,
  frameAll = false,
}: {
  ref?: React.Ref<MapCanvasHandle>;
  value: PlaceSelection | null;
  onMapPress: (coords: LatLng) => void;
  markerKind: MapMarker['kind'];
  otherMarkers: MapMarker[];
  userLocation?: LatLng | null;
  zoom?: number;
  frameAll?: boolean;
}) => {
  const storeLocation = useLocationStore((state) => state.location);
  const center: LatLng = value ? { latitude: value.latitude, longitude: value.longitude } : storeLocation.coords;
  const markers: MapMarker[] = [
    ...otherMarkers,
    ...(value
      ? [{ id: 'selection', latitude: value.latitude, longitude: value.longitude, kind: markerKind, badge: markerKind === 'pin' ? '📍' : undefined }]
      : []),
  ];

  return (
    <MapCanvas
      ref={ref}
      center={center}
      zoom={zoom}
      onMapPress={(coords) => void onMapPress(coords)}
      markers={markers}
      // Both points of a trip in view at once when the big map opens.
      fitToMarkers={frameAll && markers.length > 1}
      userLocation={userLocation === undefined ? (storeLocation.isFallback ? null : storeLocation.coords) : userLocation}
    />
  );
};

/** The chosen address; its text eases in each time the pin moves. */
function SelectionRow({ value, large = false }: { value: PlaceSelection | null; large?: boolean }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View style={[styles.selection, large && styles.selectionLarge]}>
      <Icon name="pin" size={large ? 18 : 16} color={value ? colors.accent : colors.textMuted} />
      <Appear key={value?.label ?? 'none'} from="fade" style={styles.flex}>
        <Text variant={large ? 'bodyStrong' : 'caption'} tone={value ? 'primary' : 'muted'} numberOfLines={large ? 2 : 1}>
          {value?.label ?? 'Tap the map to drop a pin'}
        </Text>
      </Appear>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { gap: spacing.md },
    flex: { flex: 1, minWidth: 0 },
    searchBlock: { gap: spacing.sm },
    results: {
      borderRadius: radii.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    result: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
    pressed: { backgroundColor: colors.surfaceRaised },
    mapWrap: { borderRadius: radii.lg, overflow: 'hidden' },
    locateButton: {
      position: 'absolute',
      right: spacing.md,
      bottom: spacing.md,
      width: 42,
      height: 42,
      borderRadius: 21,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.glass,
      borderWidth: 1,
      borderColor: colors.borderStrong,
    },
    expandButton: {
      position: 'absolute',
      right: spacing.md,
      top: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.md,
      height: 34,
      borderRadius: 17,
      backgroundColor: colors.glass,
      borderWidth: 1,
      borderColor: colors.borderStrong,
    },
    selection: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      borderRadius: radii.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    selectionLarge: { backgroundColor: colors.surfaceRaised, paddingVertical: spacing.lg },

    fullScreen: { flex: 1, backgroundColor: colors.background },
    fullHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.md,
    },
    roundButton: {
      width: 42,
      height: 42,
      borderRadius: 21,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    fullSearch: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, zIndex: 2 },
    fullMap: { flex: 1 },
    mapControls: { position: 'absolute', right: spacing.lg, bottom: spacing.lg, gap: spacing.sm },
    controlButton: {
      width: 46,
      height: 46,
      borderRadius: 23,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    fullFooter: {
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.lg,
      borderTopLeftRadius: radii.xl,
      borderTopRightRadius: radii.xl,
      backgroundColor: colors.surface,
      marginTop: -spacing.lg,
    },
  });
