import type { LatLng } from '@/types/models';

/**
 * Groups nearby points into clusters for the current zoom level.
 *
 * Done here, in JS, rather than inside either map engine, so the WebView
 * (Leaflet) and native (Mapbox) renderers cluster identically and neither needs
 * a plugin. Points are projected into Web-Mercator pixels at the given zoom and
 * bucketed on a fixed grid: cheap enough to rerun on every zoom change for the
 * few hundred errands a city view holds.
 */

export type Clusterable = LatLng & { id: string };

export type Cluster<T extends Clusterable> = LatLng & {
  /** A single point keeps its own id; a cluster gets a stable synthetic one. */
  id: string;
  members: T[];
};

/** Beyond this zoom, points are individual — street level is for real pins. */
export const CLUSTER_MAX_ZOOM = 16;

export function isClusterId(id: string): boolean {
  return id.startsWith('cluster:');
}

function project(point: LatLng, zoom: number): { x: number; y: number } {
  const scale = 256 * 2 ** zoom;
  const sin = Math.min(Math.max(Math.sin((point.latitude * Math.PI) / 180), -0.9999), 0.9999);
  return {
    x: ((point.longitude + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale,
  };
}

export function clusterPoints<T extends Clusterable>(
  points: T[],
  zoom: number,
  options: { cellPx?: number; keepIds?: ReadonlySet<string> } = {},
): Cluster<T>[] {
  const { cellPx = 72, keepIds } = options;
  const level = Math.floor(zoom);

  if (level >= CLUSTER_MAX_ZOOM || points.length < 3) {
    return points.map((point) => ({ id: point.id, latitude: point.latitude, longitude: point.longitude, members: [point] }));
  }

  const cells = new Map<string, T[]>();
  const loose: T[] = [];

  for (const point of points) {
    // A selected pin must stay a pin, or the sheet would describe something
    // the user can no longer see.
    if (keepIds?.has(point.id)) {
      loose.push(point);
      continue;
    }
    const { x, y } = project(point, level);
    const key = `${Math.floor(x / cellPx)}:${Math.floor(y / cellPx)}`;
    const bucket = cells.get(key);
    if (bucket) bucket.push(point);
    else cells.set(key, [point]);
  }

  const result: Cluster<T>[] = loose.map((point) => ({
    id: point.id,
    latitude: point.latitude,
    longitude: point.longitude,
    members: [point],
  }));

  for (const [key, members] of cells) {
    if (members.length === 1) {
      const [only] = members;
      result.push({ id: only.id, latitude: only.latitude, longitude: only.longitude, members });
      continue;
    }
    const latitude = members.reduce((sum, point) => sum + point.latitude, 0) / members.length;
    const longitude = members.reduce((sum, point) => sum + point.longitude, 0) / members.length;
    result.push({ id: `cluster:${level}:${key}`, latitude, longitude, members });
  }

  return result;
}
