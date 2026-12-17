import type { StyleProp, ViewStyle } from 'react-native';

import type { MapMarker } from '@/lib/maps/html';
import type { MapType } from '@/lib/maps/provider';
import type { LatLng } from '@/types/models';

/**
 * The contract every map renderer implements.
 *
 * Screens only ever see this shape, which is what lets the app swap between the
 * WebView (Leaflet/OSM) and native (Mapbox) renderers without a single screen
 * changing.
 */
export type MapCanvasProps = {
  center: LatLng;
  zoom?: number;
  markers?: MapMarker[];
  userLocation?: LatLng | null;
  interactive?: boolean;
  /** Basemap to draw. Street tiles by default. */
  mapType?: MapType;
  /** Decoded route polyline to overlay. */
  route?: LatLng[] | null;
  /**
   * `solid` draws directions (thick blue with a casing); `dashed` draws a
   * journey — thin, coloured, a dot at each end — as delivery trackers do.
   */
  routeStyle?: 'solid' | 'dashed';
  /** Colour for a dashed route. Defaults to the tracking orange. */
  routeColor?: string;
  onMarkerPress?: (id: string) => void;
  onMapPress?: (coords: LatLng) => void;
  onRegionChange?: (coords: LatLng, zoom: number) => void;
  /** Frames all markers once they first arrive. */
  fitToMarkers?: boolean;
  /** Frames the whole route whenever it changes, leaving room for the sheet. */
  fitToRoute?: boolean;
  /** Bottom padding to keep clear when framing a route, in points. */
  routeBottomPadding?: number;
  style?: StyleProp<ViewStyle>;
};

/** Imperative handle for chrome that lives outside the map (zoom buttons). */
export type MapCanvasHandle = {
  zoomBy: (delta: number) => void;
  /** Frames the given points — used to open up a tapped cluster. */
  fitTo: (points: LatLng[], maxZoom?: number) => void;
};

export type { MapMarker, MapType };
