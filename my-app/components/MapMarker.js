import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Mapbox from '@rnmapbox/maps';

export default function MapMarker({ 
  coordinate, 
  title,
  description,
  icon,
  color = '#8BE04E'
}) {
  return (
    <Mapbox.MarkerView coordinate={coordinate}>
      <View style={[styles.markerContainer, { backgroundColor: color }]}>
        {icon ? (
          <Text style={styles.icon}>{icon}</Text>
        ) : (
          <View style={styles.dot} />
        )}
      </View>
      {title && (
        <View style={styles.callout}>
          <Text style={styles.title}>{title}</Text>
          {description && (
            <Text style={styles.description}>{description}</Text>
          )}
        </View>
      )}
    </Mapbox.MarkerView>
  );
}

const styles = StyleSheet.create({
  markerContainer: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: '#fff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 5,
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#fff',
  },
  icon: {
    fontSize: 20,
  },
  callout: {
    backgroundColor: '#fff',
    padding: 8,
    borderRadius: 8,
    marginTop: 8,
    minWidth: 100,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
  },
  title: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#0B0F0C',
  },
  description: {
    fontSize: 12,
    color: '#666',
    marginTop: 4,
  },
});
