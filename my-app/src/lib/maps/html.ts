import { mapTheme } from '@/constants/theme';
import type { LatLng } from '@/types/models';

import { getTileProvider, SATELLITE_LAYER } from './provider';

export type MapMarker = {
  id: string;
  latitude: number;
  longitude: number;
  label?: string;
  /** Short text drawn inside the pin, e.g. "K120". */
  badge?: string;
  kind?: 'errand' | 'worker' | 'pin' | 'me' | 'cluster' | 'store' | 'courier' | 'start' | 'end';
  /** Raises the pin and darkens it, the way a selected result reads. */
  selected?: boolean;
  /** For clusters: how many pins it stands for. */
  count?: number;
  /** Urgent errands get a pulsing ring so they stand out at a glance. */
  urgent?: boolean;
  /** Drawn faded — e.g. a store that is closed right now. */
  muted?: boolean;
};

export type MapBridgeMessage =
  | { type: 'ready' }
  | { type: 'markerPress'; id: string }
  | { type: 'mapPress'; latitude: number; longitude: number }
  | { type: 'regionChange'; latitude: number; longitude: number; zoom: number }
  | { type: 'error'; message: string };

/**
 * Builds the map document.
 *
 * Leaflet over raster tiles is deliberate: a fraction of the payload of a
 * vector GL renderer, which matters on the mid-range Android handsets and
 * mobile data this app targets.
 *
 * Everything is driven from React through the `window.__*` functions at the
 * bottom — markers, camera, route and basemap all update without reloading the
 * document, so tiles are never re-fetched.
 */
export function buildMapHtml(options: {
  center: LatLng;
  zoom: number;
  interactive: boolean;
}): string {
  const provider = getTileProvider();

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<style>
  html, body, #map { height: 100%; width: 100%; margin: 0; padding: 0; background: ${mapTheme.surfaceSunken}; }
  .leaflet-container {
    background: ${mapTheme.surfaceSunken};
    font-family: -apple-system, system-ui, Roboto, 'Helvetica Neue', sans-serif;
  }
  .leaflet-control-attribution {
    font-size: 9px;
    background: rgba(255,255,255,.78);
    color: ${mapTheme.textMuted};
    padding: 1px 5px;
  }
  .leaflet-control-attribution a { color: ${mapTheme.textSecondary}; }

  /* --- Pins: teardrop with a white ring, the shape people expect on a map --- */
  .pin-wrap { position: relative; display: flex; flex-direction: column; align-items: center; }
  .pin-badge {
    display: inline-flex; align-items: center;
    padding: 5px 10px; border-radius: 999px;
    background: #8BE04E; color: #10250B;
    font-size: 12px; font-weight: 700; white-space: nowrap;
    border: 2px solid #fff;
    box-shadow: 0 2px 6px ${mapTheme.shadow};
  }
  .pin-wrap.worker .pin-badge { background: ${mapTheme.route}; color: #fff; }
  .pin-wrap.pin .pin-badge    { background: #F5A524; color: #2A1B00; }
  .pin-wrap.selected .pin-badge {
    background: #202124; color: #fff;
    transform: scale(1.08);
    box-shadow: 0 4px 12px rgba(32,33,36,.45);
  }
  .pin-tail {
    width: 2px; height: 8px; background: #fff;
    box-shadow: 0 1px 3px ${mapTheme.shadow};
  }
  .pin-dot {
    width: 7px; height: 7px; border-radius: 50%;
    background: #fff; border: 2px solid ${mapTheme.textPrimary};
    margin-top: -1px;
  }

  /* --- Motion: pins drop in once, selection pops, urgent pins breathe --- */
  @keyframes pin-in {
    0%   { opacity: 0; transform: translateY(-10px) scale(.6); }
    70%  { opacity: 1; transform: translateY(1px) scale(1.04); }
    100% { opacity: 1; transform: translateY(0) scale(1); }
  }
  @keyframes pin-pop {
    0% { transform: scale(1); } 45% { transform: scale(1.16); } 100% { transform: scale(1.08); }
  }
  @keyframes ring {
    0%   { transform: scale(.7); opacity: .55; }
    100% { transform: scale(1.9); opacity: 0; }
  }
  .pin-wrap.fresh { animation: pin-in .38s cubic-bezier(.2,.9,.3,1.2) both; transform-origin: 50% 100%; }
  .pin-wrap.selected .pin-badge { animation: pin-pop .32s ease-out both; }
  .pin-wrap.urgent .pin-badge { position: relative; }
  .pin-wrap.urgent .pin-badge::after {
    content: ''; position: absolute; inset: -4px; border-radius: 999px;
    border: 2px solid #F5A524; animation: ring 1.6s ease-out infinite;
  }
  @media (prefers-reduced-motion: reduce) {
    .pin-wrap.fresh, .pin-wrap.selected .pin-badge, .cluster.fresh { animation: none; }
    .pin-wrap.urgent .pin-badge::after, .me-dot::after { animation: none; display: none; }
  }

  /* --- Clusters: a count in a soft ring, sized by how many it holds --- */
  .cluster {
    display: flex; align-items: center; justify-content: center;
    border-radius: 50%; background: rgba(139,224,78,.28);
  }
  .cluster span {
    display: flex; align-items: center; justify-content: center;
    width: 70%; height: 70%; border-radius: 50%;
    background: #8BE04E; color: #10250B; border: 2px solid #fff;
    font-size: 13px; font-weight: 800; box-shadow: 0 2px 6px ${mapTheme.shadow};
  }
  .cluster.fresh { animation: pin-in .38s cubic-bezier(.2,.9,.3,1.2) both; }

  /* --- Stores: a white storefront tag, green dot when open --- */
  .pin-wrap.store .pin-badge {
    background: #fff; color: ${mapTheme.textPrimary};
    border: 2px solid #163D2B; display: inline-flex; gap: 5px;
  }
  .pin-wrap.store .pin-badge::before {
    content: ''; width: 8px; height: 8px; border-radius: 50%; background: #34D399; flex: none;
  }
  .pin-wrap.store.muted { opacity: .62; }
  .pin-wrap.store.muted .pin-badge::before { background: #9AA0A6; }
  .pin-wrap.store.selected .pin-badge { background: #163D2B; color: #fff; }

  /* --- Journey pins: a dark start disc and a classic end pin --- */
  .start-pin {
    width: 28px; height: 28px; border-radius: 50%;
    display: flex; align-items: center; justify-content: center;
    background: #1F2126; border: 3px solid #fff;
    box-shadow: 0 3px 8px rgba(0,0,0,.28);
  }
  .end-pin { filter: drop-shadow(0 3px 4px rgba(0,0,0,.3)); }
  .pin-label {
    position: absolute; top: -22px; left: 50%; transform: translateX(-50%);
    white-space: nowrap; font-size: 11px; font-weight: 700; color: #1F2126;
    background: rgba(255,255,255,.92); padding: 2px 7px; border-radius: 999px;
  }

  /* --- The courier: a moving disc with a soft wake --- */
  .courier {
    position: relative; width: 38px; height: 38px; border-radius: 50%;
    display: flex; align-items: center; justify-content: center;
    background: ${mapTheme.route}; border: 3px solid #fff; font-size: 18px;
    box-shadow: 0 3px 10px rgba(26,115,232,.45);
  }
  .courier::after {
    content: ''; position: absolute; inset: -8px; border-radius: 50%;
    background: rgba(26,115,232,.25); animation: ring 1.8s ease-out infinite; z-index: -1;
  }
  @media (prefers-reduced-motion: reduce) { .courier::after { animation: none; display: none; } }

  /* --- Blue "you are here" dot with a slowly pulsing accuracy halo --- */
  .me-dot {
    position: relative;
    width: 16px; height: 16px; border-radius: 50%;
    background: ${mapTheme.userDot}; border: 3px solid #fff;
    box-shadow: 0 1px 4px ${mapTheme.shadow};
  }
  .me-dot::after {
    content: ''; position: absolute; inset: -10px; border-radius: 50%;
    background: rgba(26,115,232,.22); animation: ring 2.2s ease-out infinite; z-index: -1;
  }

  #offline {
    position: absolute; inset: 0; display: none;
    align-items: center; justify-content: center; text-align: center;
    color: ${mapTheme.textSecondary}; font-family: system-ui, sans-serif; font-size: 13px;
    padding: 24px; background: ${mapTheme.surfaceMuted}; z-index: 500;
  }
</style>
</head>
<body>
<div id="map"></div>
<div id="offline">Map tiles could not be loaded.<br/>Check your connection.</div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
(function () {
  var post = function (payload) {
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    }
  };

  if (typeof L === 'undefined') {
    document.getElementById('offline').style.display = 'flex';
    post({ type: 'error', message: 'Leaflet failed to load' });
    return;
  }

  var interactive = ${options.interactive ? 'true' : 'false'};
  var map = L.map('map', {
    zoomControl: false,          // React draws its own, to match the app chrome
    attributionControl: true,
    dragging: interactive,
    scrollWheelZoom: interactive,
    doubleClickZoom: interactive,
    touchZoom: interactive,
    tap: interactive
  }).setView([${options.center.latitude}, ${options.center.longitude}], ${options.zoom});

  /* ---------------------------------------------------------------- basemap */
  var BASEMAPS = {
    streets: {
      url: ${JSON.stringify(provider.tileUrl)},
      attribution: ${JSON.stringify(provider.attribution)},
      maxZoom: ${provider.maxZoom},
      subdomains: ${JSON.stringify(provider.subdomains || 'abc')}
    },
    satellite: {
      url: ${JSON.stringify(SATELLITE_LAYER.tileUrl)},
      attribution: ${JSON.stringify(SATELLITE_LAYER.attribution)},
      maxZoom: ${SATELLITE_LAYER.maxZoom},
      subdomains: 'abc'
    }
  };

  var tileErrors = 0;
  var baseLayer = null;

  function applyBasemap(kind) {
    var spec = BASEMAPS[kind] || BASEMAPS.streets;
    if (baseLayer) map.removeLayer(baseLayer);

    baseLayer = L.tileLayer(spec.url, {
      maxZoom: spec.maxZoom,
      attribution: spec.attribution,
      subdomains: spec.subdomains
    });
    baseLayer.on('tileerror', function () {
      tileErrors += 1;
      if (tileErrors > 6) document.getElementById('offline').style.display = 'flex';
    });
    baseLayer.on('tileload', function () {
      tileErrors = 0;
      document.getElementById('offline').style.display = 'none';
    });
    baseLayer.addTo(map);
    if (routeCasing) routeCasing.bringToFront();
    if (routeLine) routeLine.bringToFront();
  }

  applyBasemap('streets');

  /* ---------------------------------------------------------------- layers */
  var layer = L.layerGroup().addTo(map);
  var meMarker = null;
  var routeLine = null;
  var routeCasing = null;

  var escapeHtml = function (value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };

  var ALLOWED_KINDS = { errand: 1, worker: 1, pin: 1, me: 1, cluster: 1, store: 1, courier: 1, start: 1, end: 1 };

  // Markers are redrawn on every update (selection, filters, zoom), but only
  // ones the user has not seen yet animate in — otherwise every tap would make
  // the whole map flicker.
  var seen = {};

  window.__setMarkers = function (markers) {
    layer.clearLayers();
    var nextSeen = {};
    markers.forEach(function (m) {
      var kind = ALLOWED_KINDS[m.kind] ? m.kind : 'errand';
      var fresh = !seen[m.id];
      nextSeen[m.id] = 1;

      var html;
      var size = null;
      var anchor = [26, 40];
      if (kind === 'me') {
        html = '<div class="me-dot"></div>';
        anchor = [8, 8];
      } else if (kind === 'start') {
        html =
          '<div style="position:relative">' +
            (m.badge ? '<div class="pin-label">' + escapeHtml(m.badge) + '</div>' : '') +
            '<div class="start-pin"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></div>' +
          '</div>';
        size = [28, 28];
        anchor = [14, 14];
      } else if (kind === 'end') {
        html =
          '<div style="position:relative">' +
            (m.badge ? '<div class="pin-label">' + escapeHtml(m.badge) + '</div>' : '') +
            '<svg class="end-pin" width="30" height="38" viewBox="0 0 30 38"><path d="M15 0C6.7 0 0 6.6 0 14.8 0 25.9 15 38 15 38s15-12.1 15-23.2C30 6.6 23.3 0 15 0z" fill="#1F2126"/><circle cx="15" cy="14.5" r="5.2" fill="#fff"/></svg>' +
          '</div>';
        size = [30, 38];
        anchor = [15, 37];
      } else if (kind === 'courier') {
        html = '<div class="courier">' + escapeHtml(m.badge || '\u{1F6F5}') + '</div>';
        size = [38, 38];
        anchor = [19, 19];
      } else if (kind === 'cluster') {
        var count = Math.max(2, Number(m.count) || 2);
        var d = Math.min(64, 34 + Math.round(Math.log(count) * 8));
        size = [d, d];
        anchor = [d / 2, d / 2];
        html =
          '<div class="cluster' + (fresh ? ' fresh' : '') + '" style="width:' + d + 'px;height:' + d + 'px">' +
            '<span>' + escapeHtml(count > 99 ? '99+' : String(count)) + '</span>' +
          '</div>';
      } else {
        html =
          '<div class="pin-wrap ' + kind + (m.selected ? ' selected' : '') + (m.urgent ? ' urgent' : '') + (m.muted ? ' muted' : '') + (fresh ? ' fresh' : '') + '">' +
            '<div class="pin-badge">' + escapeHtml(m.badge || '') + '</div>' +
            '<div class="pin-tail"></div>' +
            '<div class="pin-dot"></div>' +
          '</div>';
      }

      var icon = L.divIcon({
        html: html,
        className: '',
        iconSize: size,
        iconAnchor: anchor
      });

      var marker = L.marker([m.latitude, m.longitude], {
        icon: icon,
        title: m.label || '',
        zIndexOffset: m.selected ? 1000 : kind === 'cluster' ? 500 : 0
      });
      marker.on('click', function () { post({ type: 'markerPress', id: m.id }); });
      layer.addLayer(marker);
    });
    seen = nextSeen;
  };

  // Programmatic camera moves are deliberately NOT animated.
  //
  // Leaflet animates on requestAnimationFrame, which Android throttles to
  // nothing when the WebView is off-screen, backgrounded or in power-saver
  // mode. An animated setView in that state silently never arrives and never
  // fires moveend, so "locate me" would quietly do nothing.
  window.__setCenter = function (lat, lng, zoom) {
    map.setView([lat, lng], zoom || map.getZoom(), { animate: false });
  };

  window.__zoomBy = function (delta) {
    map.setZoom(map.getZoom() + delta, { animate: false });
  };

  window.__setUserLocation = function (lat, lng) {
    if (meMarker) map.removeLayer(meMarker);
    if (lat == null || lng == null) { meMarker = null; return; }
    meMarker = L.marker([lat, lng], {
      icon: L.divIcon({ html: '<div class="me-dot"></div>', className: '', iconSize: null, iconAnchor: [8, 8] }),
      interactive: false,
      zIndexOffset: 500
    }).addTo(map);
  };

  window.__setBasemap = function (kind) { applyBasemap(kind); };

  /* ------------------------------------------------------------- route line */
  var routeEnds = null;

  window.__setRoute = function (points, style) {
    if (routeCasing) { map.removeLayer(routeCasing); routeCasing = null; }
    if (routeLine) { map.removeLayer(routeLine); routeLine = null; }
    if (routeEnds) { map.removeLayer(routeEnds); routeEnds = null; }
    if (!points || points.length < 2) return;

    var latlngs = points.map(function (p) { return [p.latitude, p.longitude]; });

    // Dashed: a journey line rather than turn-by-turn directions — thin,
    // coloured, with a dot at each end, the way delivery trackers draw it.
    if (style && style.dashed) {
      var color = style.color || '#F26B1D';
      routeLine = L.polyline(latlngs, {
        color: color, weight: 3.5, opacity: 1, dashArray: '2 9', lineCap: 'round', lineJoin: 'round'
      }).addTo(map);
      routeEnds = L.layerGroup([
        L.circleMarker(latlngs[0], { radius: 4.5, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1 }),
        L.circleMarker(latlngs[latlngs.length - 1], { radius: 4.5, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1 })
      ]).addTo(map);
      return;
    }

    // Casing underneath gives the line an edge so it stays legible over both
    // pale streets and dark satellite imagery.
    routeCasing = L.polyline(latlngs, {
      color: ${JSON.stringify(mapTheme.routeCasing)},
      weight: 11, opacity: 0.95, lineCap: 'round', lineJoin: 'round'
    }).addTo(map);

    routeLine = L.polyline(latlngs, {
      color: ${JSON.stringify(mapTheme.route)},
      weight: 6, opacity: 1, lineCap: 'round', lineJoin: 'round'
    }).addTo(map);
  };

  window.__fitRoute = function (points, padBottom) {
    if (!points || points.length < 2) return;
    var bounds = L.latLngBounds(points.map(function (p) { return [p.latitude, p.longitude]; }));
    map.fitBounds(bounds, {
      paddingTopLeft: [40, 120],
      paddingBottomRight: [40, padBottom || 200],
      animate: false
    });
  };

  window.__fitBounds = function (points, maxZoom) {
    if (!points || points.length === 0) return;
    var bounds = L.latLngBounds(points.map(function (p) { return [p.latitude, p.longitude]; }));
    map.fitBounds(bounds, { padding: [56, 56], maxZoom: maxZoom || 15, animate: false });
  };

  /* ------------------------------------------------------------ sizing ---
   * Leaflet measures its container once, at init. A WebView routinely reports
   * a stale or zero size at that moment, and the result is a map that renders
   * a single tile with grey space around it and never recovers. Re-measuring
   * on resize, shortly after load, and on demand from React fixes it.
   */
  window.__invalidate = function () { map.invalidateSize(false); };
  window.addEventListener('resize', function () { map.invalidateSize(false); });
  setTimeout(function () { map.invalidateSize(false); }, 120);
  setTimeout(function () { map.invalidateSize(false); }, 600);

  map.on('click', function (e) {
    post({ type: 'mapPress', latitude: e.latlng.lat, longitude: e.latlng.lng });
  });

  map.on('moveend', function () {
    var c = map.getCenter();
    post({ type: 'regionChange', latitude: c.lat, longitude: c.lng, zoom: map.getZoom() });
  });

  post({ type: 'ready' });
})();
</script>
</body>
</html>`;
}
