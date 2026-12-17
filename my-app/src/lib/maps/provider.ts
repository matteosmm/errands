import { config } from '@/constants/config';

/**
 * Basemap configuration for the WebView (Leaflet) renderer.
 *
 * Light street tiles are the default: a map is read as a document, and road
 * names on a pale basemap are far easier to scan outdoors than on dark tiles.
 */

export type MapProviderId = 'carto-light' | 'osm' | 'carto-dark' | 'mapbox';
export type MapType = 'streets' | 'satellite';

export type TileProvider = {
  id: MapProviderId;
  label: string;
  tileUrl: string;
  attribution: string;
  maxZoom: number;
  requiresKey: boolean;
  /** Leaflet subdomain rotation, used by the {s} placeholder. */
  subdomains?: string;
};

/**
 * Turns `mapbox://styles/mapbox/streets-v12` into the raster-tiles endpoint.
 *
 * 256px tiles are requested because that is what Leaflet assumes; the 512px
 * variant renders one zoom level off unless the layer also sets
 * `tileSize: 512, zoomOffset: -1`.
 */
function mapboxRasterUrl(styleUrl: string, token: string): string {
  const match = /^mapbox:\/\/styles\/([^/]+)\/([^/?#]+)/.exec(styleUrl.trim());
  const username = match?.[1] ?? 'mapbox';
  const styleId = match?.[2] ?? 'streets-v12';

  return `https://api.mapbox.com/styles/v1/${username}/${styleId}/tiles/256/{z}/{x}/{y}?access_token=${token}`;
}

/** Aerial imagery layer for the satellite toggle. Keyless. */
export const SATELLITE_LAYER: TileProvider = {
  id: 'osm',
  label: 'Satellite',
  // Esri serves this one {z}/{y}/{x} — note the order.
  tileUrl:
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
  maxZoom: 19,
  requiresKey: false,
};

function buildProviders(): Record<MapProviderId, TileProvider> {
  const token = config.map.apiKey;

  return {
    // Carto Voyager: light, full street detail, clear road hierarchy.
    'carto-light': {
      id: 'carto-light',
      label: 'Streets',
      tileUrl: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',
      attribution: '© OpenStreetMap contributors © CARTO',
      maxZoom: 20,
      requiresKey: false,
      subdomains: 'abcd',
    },
    osm: {
      id: 'osm',
      label: 'OpenStreetMap',
      tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '© OpenStreetMap contributors',
      maxZoom: 19,
      requiresKey: false,
    },
    'carto-dark': {
      id: 'carto-dark',
      label: 'Dark',
      tileUrl: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
      attribution: '© OpenStreetMap contributors © CARTO',
      maxZoom: 20,
      requiresKey: false,
      subdomains: 'abcd',
    },
    mapbox: {
      id: 'mapbox',
      label: 'Mapbox',
      tileUrl: mapboxRasterUrl(config.map.styleUrl, token),
      attribution: '© Mapbox © OpenStreetMap',
      maxZoom: 20,
      requiresKey: true,
    },
  };
}

export function getTileProvider(): TileProvider {
  const providers = buildProviders();
  const requested = config.map.provider as MapProviderId;
  const provider = providers[requested] ?? providers['carto-light'];

  // A blank map is worse than a different-looking one, so fall back rather than
  // render an empty grid when the key is missing or is the wrong kind of token.
  if (provider.requiresKey && !config.map.apiKey.startsWith('pk.')) {
    console.warn(
      `[errands] map provider "${provider.id}" needs a public token (pk.…) — using Carto Voyager.`,
    );
    return providers['carto-light'];
  }

  return provider;
}

export const mapProviders = buildProviders;
