import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Mapbox from '@rnmapbox/maps';

// Set Mapbox access token
Mapbox.setAccessToken(process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN);

export default function MapView({ 
  center = [-1.2921, 36.8219], // Default to Nairobi, Kenya
  zoom = 12,
  children,
  style
}) {
  return (
    <View style={[styles.container, style]}>
      <Mapbox.MapView 
        style={styles.map}
        styleURL="mapbox://styles/mapbox/streets-v12"
      >
        <Mapbox.Camera
          zoomLevel={zoom}
          centerCoordinate={center}
          animationMode="flyTo"
          animationDuration={1000}
        />
        {children}
      </Mapbox.MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  map: {
    flex: 1,
  },
});
