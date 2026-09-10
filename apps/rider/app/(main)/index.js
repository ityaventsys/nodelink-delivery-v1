import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  Dimensions,
  Pressable,
  Image,
} from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import MapView, { Circle, Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, radius, typography, elevation, icons } from '../../lib/theme';
import * as Haptics from 'expo-haptics';
import { getDirectionsRoute } from '../../lib/directions';
import { Button } from '../../components/Button';
import { JobCard } from '../../components/JobCard';
import { StatusPill } from '../../components/StatusPill';
import { Avatar } from '../../components/Avatar';
import { GlassPanel } from '../../components/GlassPanel';
import { PresenceCardSkeleton } from '../../components/Skeleton';
import { TAB_BAR_CLEARANCE } from '../../components/FloatingTabBar';
import {
  getState,
  subscribe,
  checkInToNode,
  checkOut as clearLocalCheckOut,
  setActiveOrder,
} from '../../lib/riderState';
import { presenceStore } from '../../lib/presenceStore';
import { fetchActiveNodes } from '../../lib/nodes';
import { requestForegroundLocation, watchForegroundLocation, openLocationSettings } from '../../lib/location';
import { checkIn as checkInPresence, checkOut as checkOutPresence, pingLocation } from '../../lib/presence';
import { fetchActiveOrderForRider } from '../../lib/orders';
import { session } from '../../lib/session';
import { supabase } from '../../lib/supabaseClient';

const { height: SCREEN_H } = Dimensions.get('window');
const MAP_H = Math.min(SCREEN_H * 0.48, 360);
const MAP_H_EXPANDED = Math.min(SCREEN_H * 0.62, Math.max(SCREEN_H - 300, MAP_H + 50));
const DEFAULT_REGION = { latitude: 9.082, longitude: 8.6753, latitudeDelta: 8, longitudeDelta: 8 };
const GOOGLE_MAPS_API_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;

const DARK_MAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#242f3e' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#242f3e' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#746855' }] },
  { featureType: 'administrative.locality', elementType: 'labels.text.fill', stylers: [{ color: '#d59563' }] },
  { featureType: 'poi', elementType: 'labels.text.fill', stylers: [{ color: '#d59563' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#263c3f' }] },
  { featureType: 'poi.park', elementType: 'labels.text.fill', stylers: [{ color: '#6b9a76' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#38414e' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#212a37' }] },
  { featureType: 'road', elementType: 'labels.text.fill', stylers: [{ color: '#9ca5b3' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#746855' }] },
  { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#1f2835' }] },
  { featureType: 'road.highway', elementType: 'labels.text.fill', stylers: [{ color: '#f3d19c' }] },
  { featureType: 'transit', elementType: 'geometry', stylers: [{ color: '#2f3948' }] },
  { featureType: 'transit.station', elementType: 'labels.text.fill', stylers: [{ color: '#d59563' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#17263c' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#515c6d' }] },
  { featureType: 'water', elementType: 'labels.text.stroke', stylers: [{ color: '#17263c' }] },
];

function distanceBetween(from, to) {
  const earthRadius = 6371000;
  const latitudeDelta = ((to.latitude - from.latitude) * Math.PI) / 180;
  const longitudeDelta = ((to.longitude - from.longitude) * Math.PI) / 180;
  const latitudeOne = (from.latitude * Math.PI) / 180;
  const latitudeTwo = (to.latitude * Math.PI) / 180;
  const value =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(latitudeOne) * Math.cos(latitudeTwo) * Math.sin(longitudeDelta / 2) ** 2;
  return earthRadius * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

function formatDistance(distance) {
  return distance < 1000 ? `${Math.round(distance)} m` : `${(distance / 1000).toFixed(1)} km`;
}

export default function Home() {
  const [state, setState] = useState(getState());
  const [riderSession, setRiderSession] = useState(null);
  const [nodes, setNodes] = useState([]);
  const [location, setLocation] = useState(null);
  const [locationGranted, setLocationGranted] = useState(false);
  const [locationLoading, setLocationLoading] = useState(true);
  const [nodesLoading, setNodesLoading] = useState(true);
  const [nodesError, setNodesError] = useState('');
  const [locationAttempt, setLocationAttempt] = useState(0);
  const [presenceLoading, setPresenceLoading] = useState(false);
  const [presenceError, setPresenceError] = useState('');
  const [expanded, setExpanded] = useState(true);
  const [mapTheme, setMapTheme] = useState('dark');
  const [nodeRoute, setNodeRoute] = useState(null);
  const mapRef = useRef(null);
  const currentRegionRef = useRef(null);
  const mapHeight = useSharedValue(MAP_H_EXPANDED);

  useEffect(() => {
    session.get().then((sess) => {
      setRiderSession(sess);
      if (sess?.riderId) {
        fetchActiveOrderForRider(sess.riderId)
          .then((active) => {
            if (active) setActiveOrder(active);
          })
          .catch(() => {});
      }
    });

    supabase.auth.getSession().then(({ data }) => {
      if (data?.session?.user) {
        const ph = data.session.user.phone || data.session.user.user_metadata?.phone || 'attached';
        console.log('[Auth] Active Supabase session for rider uid:', data.session.user.id, 'phone:', ph);
      } else {
        console.log('[Auth] Warning: No active Supabase JWT session held by supabase-js');
      }
    }).catch(() => {});

    presenceStore.get().then((storedNode) => {
      if (storedNode && !getState().currentNode) {
        checkInToNode(storedNode);
      }
    });
    return subscribe(setState);
  }, []);

  useEffect(() => {
    let mounted = true;
    setNodesLoading(true);
    fetchActiveNodes()
      .then((activeNodes) => {
        if (mounted) {
          setNodes(activeNodes);
          setNodesError('');
        }
      })
      .catch(() => {
        if (mounted) {
          setNodes([]);
          setNodesError('Could not load service nodes.');
        }
      })
      .finally(() => mounted && setNodesLoading(false));
    return () => {
      mounted = false;
    };
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      let mounted = true;
      let watcher;
      setLocationLoading(true);
      requestForegroundLocation()
        .then(({ granted, position }) => {
          if (!mounted) return;
          setLocationGranted(granted);
          setLocation(position?.coords || null);
          setLocationLoading(false);
          if (granted) {
            watchForegroundLocation((nextPosition) => {
              if (mounted && nextPosition?.coords) {
                setLocation(nextPosition.coords);
                pingLocation(nextPosition.coords.latitude, nextPosition.coords.longitude).catch(() => {});
              }
            }).then(
              (subscription) => {
                if (mounted) watcher = subscription;
                else subscription.remove();
              }
            );
          }
        })
        .catch(() => mounted && setLocationLoading(false));
      return () => {
        mounted = false;
        watcher?.remove();
      };
    }, [locationAttempt])
  );

  useEffect(() => {
    mapHeight.value = withTiming(expanded ? MAP_H_EXPANDED : MAP_H, { duration: 320 });
  }, [expanded, mapHeight]);

  const animatedMapStyle = useAnimatedStyle(() => ({
    height: mapHeight.value,
  }));

  const nearest = useMemo(() => {
    if (!location || nodes.length === 0) return null;
    return nodes
      .map((node) => {
        const distance = distanceBetween(location, { latitude: node.lat, longitude: node.lng });
        return { node, distance, inside: distance <= node.radius_m };
      })
      .sort((a, b) => a.distance - b.distance)[0];
  }, [location, nodes]);

  useEffect(() => {
    if (!mapRef.current || nodes.length === 0) return;
    if (location) return;
    mapRef.current.fitToCoordinates(
      nodes.map((node) => ({ latitude: node.lat, longitude: node.lng })),
      { edgePadding: { top: 80, right: 48, bottom: 80, left: 48 }, animated: true }
    );
  }, [location, nodes, expanded]);

  const centerOnUser = (animate = true, zoomLevel = 0.0055) => {
    if (!mapRef.current || !location) return;
    mapRef.current.animateToRegion(
      {
        latitude: location.latitude,
        longitude: location.longitude,
        latitudeDelta: zoomLevel,
        longitudeDelta: zoomLevel,
      },
      animate ? 700 : 0
    );
  };

  useEffect(() => {
    if (!location) return;
    const timer = setTimeout(() => {
      centerOnUser(true, 0.0055);
    }, 450);
    return () => clearTimeout(timer);
  }, [location?.latitude, location?.longitude]);

  const checkedIn = Boolean(state.currentNode);

  // Fetch driving/walking routing coordinates to nearest service node when outside zone
  useEffect(() => {
    if (checkedIn || !location || !nearest?.node) {
      setNodeRoute(null);
      return;
    }

    let mounted = true;
    const origin = { latitude: location.latitude, longitude: location.longitude };
    const dest = { latitude: nearest.node.lat, longitude: nearest.node.lng };

    getDirectionsRoute(origin, dest, GOOGLE_MAPS_API_KEY)
      .then((res) => {
        if (!mounted) return;
        if (Array.isArray(res)) {
          setNodeRoute({ coordinates: res, distanceKm: null, durationMins: null });
        } else if (res && res.coordinates) {
          setNodeRoute(res);
        }
      })
      .catch((err) => {
        console.warn('[HomeMap] Route to node error:', err?.message);
      });

    return () => {
      mounted = false;
    };
  }, [
    checkedIn,
    nearest?.node?.id,
    Math.round((location?.latitude || 0) * 1000),
    Math.round((location?.longitude || 0) * 1000),
  ]);

  const activeOrder = state.activeOrder;
  const status = activeOrder
    ? { label: 'On job', variant: 'orange', pulse: true }
    : checkedIn
      ? { label: 'Available', variant: 'green', pulse: true }
      : { label: 'Offline', variant: 'muted', pulse: false };
  const mapRegion = location
    ? {
        latitude: location.latitude,
        longitude: location.longitude,
        latitudeDelta: 0.025,
        longitudeDelta: 0.025,
      }
    : nodes[0]
      ? { latitude: nodes[0].lat, longitude: nodes[0].lng, latitudeDelta: 0.025, longitudeDelta: 0.025 }
      : DEFAULT_REGION;

  const zoneLabel = checkedIn
    ? 'Checked in'
    : locationLoading
      ? 'Locating…'
      : !locationGranted
        ? 'Location needed'
        : nearest?.inside
          ? 'Inside zone'
          : nearest
            ? 'Outside zone'
            : 'No nodes';
  const zoneColor = checkedIn ? colors.green : nearest?.inside ? colors.green : colors.orange;
  const zoneBg = checkedIn ? colors.softGreen : nearest?.inside ? colors.softGreen : colors.softOrange;

  const hour = new Date().getHours();
  const daypart = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const firstName = (riderSession?.name || 'Rider').split(' ')[0];
  const headerNode = activeOrder
    ? 'On an active job'
    : checkedIn
      ? `At ${state.currentNode.name}`
      : 'Not checked in';

  if (!riderSession) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.sessionLoading}>
          <ActivityIndicator size="small" color={colors.green} />
          <Text style={styles.sessionLoadingText}>Loading your rider profile...</Text>
        </View>
      </SafeAreaView>
    );
  }

  const handleCheckIn = async () => {
    if (!nearest?.inside || presenceLoading) return;
    setPresenceLoading(true);
    setPresenceError('');
    try {
      await checkInPresence(riderSession, nearest.node.id);
      checkInToNode(nearest.node);
      presenceStore.set(nearest.node).catch(() => {});
    } catch (error) {
      setPresenceError(error?.message || 'Could not check in at this service node.');
    } finally {
      setPresenceLoading(false);
    }
  };

  const handleCheckOut = async () => {
    if (presenceLoading || activeOrder) return;
    setPresenceLoading(true);
    setPresenceError('');
    try {
      await checkOutPresence(riderSession);
      clearLocalCheckOut();
      await presenceStore.clear().catch(() => {});
    } catch (error) {
      const msg = (error?.message || '').toLowerCase();
      if (msg.includes('no active') || msg.includes('not active')) {
        clearLocalCheckOut();
        await presenceStore.clear().catch(() => {});
      } else {
        setPresenceError(error?.message || 'Could not check out from this service node.');
      }
    } finally {
      setPresenceLoading(false);
    }
  };

  const fitRouteToNearestNode = () => {
    if (!mapRef.current || !location || !nearest?.node) return;
    Haptics.selectionAsync().catch(() => {});
    const coords =
      nodeRoute?.coordinates && nodeRoute.coordinates.length > 0
        ? nodeRoute.coordinates
        : [
            { latitude: location.latitude, longitude: location.longitude },
            { latitude: nearest.node.lat, longitude: nearest.node.lng },
          ];
    mapRef.current.fitToCoordinates(coords, {
      edgePadding: { top: 90, right: 60, bottom: 90, left: 60 },
      animated: true,
    });
  };

  return (
    <View style={styles.root}>
      {/* Full-bleed informative map */}
      <Animated.View style={[styles.mapStage, animatedMapStyle]}>
        <MapView
          key={`map-${mapTheme}`}
          ref={mapRef}
          style={StyleSheet.absoluteFill}
          initialRegion={currentRegionRef.current || mapRegion}
          provider={GOOGLE_MAPS_API_KEY ? PROVIDER_GOOGLE : undefined}
          customMapStyle={mapTheme === 'dark' ? DARK_MAP_STYLE : []}
          userInterfaceStyle={mapTheme}
          onRegionChangeComplete={(region) => {
            currentRegionRef.current = region;
          }}
          onMapReady={() => {
            if (currentRegionRef.current) {
              mapRef.current?.animateToRegion(currentRegionRef.current, 0);
            } else if (location) {
              centerOnUser(true, 0.0055);
            }
          }}
          showsUserLocation={false}
          showsCompass
          showsBuildings
          scrollEnabled
          zoomEnabled
          rotateEnabled={false}
          pitchEnabled={false}
        >
          {/* Direction route polyline to nearest service node when outside zone */}
          {!checkedIn && nodeRoute?.coordinates?.length > 0 ? (
            <>
              {/* Outer soft glowing halo */}
              <Polyline
                coordinates={nodeRoute.coordinates}
                strokeColor="rgba(16, 185, 129, 0.35)"
                strokeWidth={7}
                lineCap="round"
                lineJoin="round"
                zIndex={12}
              />
              {/* Vibrant solid route path */}
              <Polyline
                coordinates={nodeRoute.coordinates}
                strokeColor="#10B981"
                strokeWidth={3.5}
                lineCap="round"
                lineJoin="round"
                zIndex={13}
              />
            </>
          ) : null}

          {location ? (
            <Marker
              coordinate={{ latitude: location.latitude, longitude: location.longitude }}
              title="You"
              image={require('../../assets/pins/rider.png')}
              anchor={{ x: 0.5, y: 0.5 }}
              zIndex={20}
            />
          ) : null}
          {nodes.map((node) => {
            const isNearest = nearest?.node?.id === node.id;
            const isCheckedIn = state.currentNode?.id === node.id;
            return (
              <React.Fragment key={node.id}>
                <Marker
                  coordinate={{ latitude: node.lat, longitude: node.lng }}
                  title={node.name}
                  description={isNearest && !checkedIn ? 'Nearest service node' : undefined}
                  image={require('../../assets/pins/node.png')}
                  anchor={{ x: 0.5, y: 0.5 }}
                  zIndex={isCheckedIn || isNearest ? 15 : 5}
                />
                <Circle
                  center={{ latitude: node.lat, longitude: node.lng }}
                  radius={node.radius_m}
                  strokeColor={isCheckedIn ? '#10B981' : isNearest ? '#059669' : 'rgba(5, 150, 105, 0.7)'}
                  fillColor={
                    isCheckedIn
                      ? 'rgba(16, 185, 129, 0.24)'
                      : isNearest
                        ? 'rgba(16, 185, 129, 0.14)'
                        : 'rgba(16, 185, 129, 0.07)'
                  }
                  strokeWidth={isCheckedIn ? 3 : 2}
                />
              </React.Fragment>
            );
          })}
        </MapView>

        <SafeAreaView edges={['top']} style={styles.mapHeaderSafe} pointerEvents="box-none">
          <Pressable onPress={() => router.push('/(main)/account')} style={styles.headerPress}>
            <GlassPanel style={styles.headerGlass} contentStyle={styles.headerInner} strong intensity={35}>
              <Avatar
                name={riderSession.name}
                size="sm"
                tone={activeOrder ? 'orange' : 'green'}
              />
              <View style={styles.headerCopy}>
                <View style={styles.headerNameRow}>
                  <Text style={styles.name} numberOfLines={1}>
                    {riderSession.name || 'Rider Partner'}
                  </Text>
                  <Ionicons name="shield-checkmark" size={13} color="#10B981" />
                </View>
                <View style={styles.headerNodeRow}>
                  <Ionicons
                    name={checkedIn ? 'business' : activeOrder ? 'flash' : 'location-outline'}
                    size={11}
                    color={checkedIn ? colors.green : activeOrder ? colors.orange : '#94A3B8'}
                  />
                  <Text
                    style={[
                      styles.headerNode,
                      !checkedIn && !activeOrder && styles.headerNodeOffline,
                    ]}
                    numberOfLines={1}
                  >
                    {headerNode}
                  </Text>
                </View>
              </View>
              <StatusPill label={status.label} variant={status.variant} pulse={status.pulse} />
              <Ionicons name="chevron-forward" size={14} color="#94A3B8" />
            </GlassPanel>
          </Pressable>
        </SafeAreaView>

        <GlassPanel style={styles.legend} contentStyle={styles.legendInner} intensity={22} strong>
          <View style={styles.legendItem}>
            <Image source={require('../../assets/pins/rider.png')} style={styles.legendPin} />
            <Text style={styles.legendText}>You</Text>
          </View>
          <View style={styles.legendItem}>
            <Image source={require('../../assets/pins/node.png')} style={styles.legendPin} />
            <Text style={styles.legendText}>Service node</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendRing]} />
            <Text style={styles.legendText}>Check-in zone</Text>
          </View>
          <View style={styles.legendDivider} />
          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setExpanded((v) => !v);
            }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={expanded ? 'Collapse map' : 'Expand map'}
            style={styles.legendExpand}
          >
            <Ionicons
              name={expanded ? icons.contract : icons.expand}
              size={16}
              color={colors.charcoal}
            />
          </Pressable>
        </GlassPanel>

        <View style={styles.mapActionsStack} pointerEvents="box-none">
          <Pressable
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              setMapTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
            }}
            accessibilityRole="button"
            accessibilityLabel={`Switch to ${mapTheme === 'dark' ? 'light' : 'dark'} map`}
            style={styles.mapFab}
          >
            <Ionicons
              name={mapTheme === 'dark' ? 'sunny' : 'moon'}
              size={19}
              color={mapTheme === 'dark' ? '#F59E0B' : '#475569'}
            />
          </Pressable>

          {!checkedIn && nearest?.node && !locationLoading && location ? (
            <Pressable
              onPress={fitRouteToNearestNode}
              accessibilityRole="button"
              accessibilityLabel="Direct to nearest service node"
              style={[styles.mapFab, styles.mapFabHighlight]}
            >
              <Ionicons name="navigate" size={19} color="#10B981" />
            </Pressable>
          ) : null}

          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              centerOnUser(true, 0.0055);
            }}
            accessibilityRole="button"
            accessibilityLabel="Center on my location"
            style={styles.mapFab}
          >
            <Ionicons name={icons.locate} size={21} color={colors.charcoal} />
          </Pressable>
        </View>
      </Animated.View>

      {/* Presence + jobs sheet — compact bar when the map is expanded */}
      {expanded ? (
        <View style={styles.compactWrap}>
          <View style={styles.compactCard}>
            <View style={styles.compactTop}>
              <View style={[styles.statusDot, { backgroundColor: zoneColor }]} />
              <Text style={[styles.compactStatus, { color: zoneColor }]}>{zoneLabel}</Text>
              {nearest && !checkedIn ? (
                <Text style={styles.statusDist}>{formatDistance(nearest.distance)}</Text>
              ) : null}
            </View>
            <Text style={styles.compactNode} numberOfLines={1}>
              {checkedIn
                ? state.currentNode.name
                : nearest?.node.name || 'No service nodes nearby'}
            </Text>
            {!checkedIn && nearest ? (
              <Text
                style={[
                  styles.distLine,
                  { color: nearest.inside ? colors.green : colors.orange },
                ]}
              >
                {nearest.inside
                  ? `✓ Inside zone boundary (${Math.round(nearest.distance)}m to center)`
                  : `→ ${formatDistance(Math.max(0, nearest.distance - nearest.node.radius_m))} to reach check-in boundary`}
              </Text>
            ) : null}
            {presenceError ? <Text style={styles.error}>{presenceError}</Text> : null}
            {activeOrder ? (
              <Button
                onPress={() =>
                  router.push({ pathname: '/active-job', params: { orderId: activeOrder.id } })
                }
                size="sm"
                block
                style={styles.actionCompact}
              >
                Open active job
              </Button>
            ) : checkedIn ? (
              <View style={styles.actionRowCompact}>
                <Button
                  onPress={() => router.push('/(main)/jobs')}
                  size="sm"
                  style={styles.actionPrimary}
                >
                  Open jobs
                </Button>
                <Button
                  onPress={handleCheckOut}
                  disabled={presenceLoading}
                  loading={presenceLoading}
                  variant="ghost"
                  size="sm"
                  style={styles.actionSecondary}
                >
                  Check out
                </Button>
              </View>
            ) : (
              <Button
                onPress={handleCheckIn}
                disabled={!nearest?.inside || presenceLoading || locationLoading}
                loading={presenceLoading}
                size="sm"
                block
                style={styles.actionCompact}
              >
                {locationLoading ? 'Locating…' : nearest?.inside ? 'Check in to Node' : 'Move into zone'}
              </Button>
            )}
          </View>
        </View>
      ) : (
      <View style={styles.sheet}>
        <View style={styles.sheetHandle} />
        {nodesLoading && !checkedIn ? (
          <PresenceCardSkeleton />
        ) : (
          <View style={styles.presenceCard}>
            <View style={[styles.statusStrip, { backgroundColor: zoneBg }]}>
              <View style={[styles.statusDot, { backgroundColor: zoneColor }]} />
              <Text style={[styles.statusStripText, { color: zoneColor }]}>
                {checkedIn ? 'CHECKED IN • READY FOR DISPATCH' : zoneLabel.toUpperCase()}
              </Text>
              {nearest && !checkedIn ? (
                <View style={styles.distBadge}>
                  <Text style={styles.statusDist}>{formatDistance(nearest.distance)}</Text>
                </View>
              ) : checkedIn ? (
                <View style={styles.inZoneBadge}>
                  <Ionicons name="shield-checkmark" size={12} color="#10B981" />
                  <Text style={styles.inZoneBadgeText}>ACTIVE</Text>
                </View>
              ) : null}
            </View>

            <View style={styles.presenceBody}>
              <View style={styles.presenceTop}>
                <View
                  style={[
                    styles.nodeIcon,
                    { backgroundColor: checkedIn ? 'rgba(16, 185, 129, 0.12)' : 'rgba(59, 130, 246, 0.1)' },
                  ]}
                >
                  <Ionicons
                    name={checkedIn ? 'business' : 'business-outline'}
                    size={22}
                    color={checkedIn ? colors.green : colors.blue}
                  />
                </View>
                <View style={styles.presenceCopy}>
                  <Text style={styles.kicker}>
                    {checkedIn ? 'CURRENT SERVICE NODE' : 'NEAREST SERVICE NODE'}
                  </Text>
                  <Text style={styles.nodeName} numberOfLines={2}>
                    {checkedIn
                      ? state.currentNode.name
                      : nearest?.node.name ||
                        (nodesLoading ? 'Finding service nodes...' : 'No service nodes available')}
                  </Text>
                  {!checkedIn && nearest ? (
                    <Text
                      style={[
                        styles.distLine,
                        { color: nearest.inside ? colors.green : colors.orange },
                      ]}
                    >
                      {nearest.inside
                        ? `✓ You are inside the geofence (${Math.round(nearest.distance)}m to center)`
                        : `→ Walk ${formatDistance(Math.max(0, nearest.distance - nearest.node.radius_m))} to enter check-in boundary`}
                    </Text>
                  ) : null}
                  {!checkedIn && location && location.accuracy > 40 ? (
                    <Text style={styles.gpsLine}>
                      GPS ±{Math.round(location.accuracy)}m — improving accuracy…
                    </Text>
                  ) : null}
                  <Text style={styles.sub}>
                    {checkedIn
                      ? 'You are actively clocked in to this service node. Ready for jobs.'
                      : locationLoading
                        ? 'Locating your GPS coordinates…'
                        : !locationGranted
                          ? 'Location permission needed to clock into node.'
                          : nearest?.inside
                            ? 'Inside check-in boundary. Tap below to start dispatch.'
                            : nearest
                              ? 'Move closer to node perimeter to clock in.'
                              : 'No service nodes found in this region.'}
                  </Text>
                </View>
              </View>

              {nodesError ? <Text style={styles.hint}>{nodesError}</Text> : null}
              {presenceError ? <Text style={styles.error}>{presenceError}</Text> : null}

              {activeOrder && checkedIn ? (
                <Button
                  onPress={() => router.push({ pathname: '/active-job', params: { orderId: activeOrder.id } })}
                  size="md"
                  block
                  style={styles.actionActiveOrder}
                  icon={<Ionicons name="flash" size={18} color={colors.white} />}
                >
                  Continue Active Delivery
                </Button>
              ) : checkedIn ? (
                <View style={styles.actionRow}>
                  <Button
                    onPress={() => router.push('/(main)/jobs')}
                    size="md"
                    style={styles.actionPrimary}
                    icon={<Ionicons name="cube-outline" size={17} color={colors.white} />}
                  >
                    Open Jobs
                  </Button>
                  <Button
                    onPress={handleCheckOut}
                    disabled={presenceLoading}
                    loading={presenceLoading}
                    variant="ghost"
                    size="md"
                    style={styles.actionSecondary}
                  >
                    Check out
                  </Button>
                </View>
              ) : !locationGranted ? (
                <View style={styles.actionRow}>
                  <Button onPress={openLocationSettings} size="md" style={styles.actionPrimary}>
                    Settings
                  </Button>
                  <Button
                    onPress={() => setLocationAttempt((a) => a + 1)}
                    variant="ghost"
                    size="md"
                    style={styles.actionSecondary}
                  >
                    Retry
                  </Button>
                </View>
              ) : (
                <Button
                  onPress={handleCheckIn}
                  disabled={!nearest?.inside || presenceLoading || locationLoading}
                  loading={presenceLoading}
                  size="md"
                  block
                  style={nearest?.inside && !locationLoading ? styles.actionCheckIn : styles.actionDisabled}
                  icon={
                    <Ionicons
                      name={nearest?.inside && !locationLoading ? 'checkmark-circle' : 'location-outline'}
                      size={18}
                      color={nearest?.inside && !locationLoading ? colors.white : '#94A3B8'}
                    />
                  }
                >
                  {locationLoading
                    ? 'Locating your position…'
                    : nearest?.inside
                      ? 'Check in to Service Node'
                      : 'Move into Zone to Check in'}
                </Button>
              )}
            </View>
          </View>
        )}

        {activeOrder ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Active job</Text>
            <JobCard
              order={activeOrder}
              showClaim={false}
              onOpen={(order) =>
                router.push({ pathname: '/active-job', params: { orderId: order.id } })
              }
            />
          </View>
        ) : null}
      </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  mapStage: {
    width: '100%',
    backgroundColor: colors.skeleton,
  },
  mapHeaderSafe: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: spacing.md,
  },
  headerGlass: {
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.9)',
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  headerPress: {
    marginTop: spacing.xs,
    borderRadius: 26,
  },
  headerInner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 26,
    gap: 10,
  },
  headerCopy: { flex: 1 },
  headerNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  name: { color: colors.charcoal, fontSize: 15, fontWeight: '700', letterSpacing: -0.2 },
  headerNodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  headerNode: { color: colors.green, fontSize: 11, fontWeight: '600' },
  headerNodeOffline: { color: '#94A3B8' },
  legend: {
    position: 'absolute',
    left: spacing.md,
    bottom: spacing.md,
    borderRadius: radius.md,
  },
  legendInner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.md,
    gap: spacing.sm,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendPin: { width: 22, height: 22 },
  legendDivider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: colors.border },
  legendExpand: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendRing: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: colors.green,
    backgroundColor: `${colors.green}22`,
  },
  legendText: { ...typography.micro, color: colors.charcoal },
  sheet: {
    flex: 1,
    marginTop: -20,
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.lg,
    paddingBottom: TAB_BAR_CLEARANCE + spacing.md,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
  },
  presenceCard: {
    backgroundColor: colors.white,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 3,
  },
  statusStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
    gap: 8,
  },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusStripText: { fontSize: 11, fontWeight: '800', flex: 1, letterSpacing: 0.5 },
  distBadge: {
    backgroundColor: 'rgba(59, 130, 246, 0.1)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  statusDist: { fontSize: 11, color: colors.blue, fontWeight: '700' },
  inZoneBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  inZoneBadgeText: { fontSize: 10, fontWeight: '800', color: '#10B981', letterSpacing: 0.4 },
  presenceBody: { padding: spacing.lg },
  presenceTop: { flexDirection: 'row', alignItems: 'flex-start' },
  nodeIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  presenceCopy: { flex: 1 },
  kicker: { color: colors.green, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  nodeName: { color: colors.charcoal, fontSize: 18, fontWeight: '700', marginTop: 2, letterSpacing: -0.2 },
  sub: { color: colors.muted, ...typography.caption, marginTop: 4, lineHeight: 18 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm },
  error: { color: colors.danger, fontSize: 13, marginTop: spacing.sm },
  hint: { color: colors.muted, fontSize: 12, marginTop: spacing.sm },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: spacing.md,
  },
  actionPrimary: { flex: 1.3, borderRadius: 14 },
  actionSecondary: { flex: 1, borderRadius: 14, borderColor: '#CBD5E1' },
  action: { marginTop: spacing.md, borderRadius: 14 },
  actionCheckIn: { marginTop: spacing.md, borderRadius: 14, backgroundColor: colors.green },
  actionDisabled: { marginTop: spacing.md, borderRadius: 14, backgroundColor: '#E2E8F0' },
  actionActiveOrder: { marginTop: spacing.md, borderRadius: 14, backgroundColor: colors.orange },
  section: { marginTop: spacing.lg },
  sectionTitle: { color: colors.charcoal, ...typography.subtitle, marginBottom: spacing.md },
  sessionLoading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  sessionLoadingText: { color: colors.muted, fontSize: 13, marginTop: spacing.sm },
  safe: { flex: 1, backgroundColor: colors.bg },
  compactWrap: {
    flex: 1,
    backgroundColor: colors.bg,
    paddingHorizontal: spacing.md,
    paddingTop: 8,
    paddingBottom: TAB_BAR_CLEARANCE + 6,
    justifyContent: 'center',
  },
  compactCard: {
    backgroundColor: colors.white,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
  },
  compactTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  compactStatus: { ...typography.micro, fontWeight: '700', flex: 1 },
  compactNode: { color: colors.charcoal, fontSize: 15, fontWeight: '700', marginTop: 2 },
  distLine: { fontSize: 12, fontWeight: '600', marginTop: 2, lineHeight: 16 },
  actionCompact: { marginTop: 8, borderRadius: 12 },
  actionRowCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  mapActionsStack: {
    position: 'absolute',
    right: spacing.md,
    bottom: spacing.md,
    gap: 8,
    zIndex: 50,
    elevation: 10,
  },
  mapFab: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
    elevation: 5,
  },
  mapFabHighlight: {
    borderColor: 'rgba(16, 185, 129, 0.4)',
    backgroundColor: '#FFFFFF',
  },
});
