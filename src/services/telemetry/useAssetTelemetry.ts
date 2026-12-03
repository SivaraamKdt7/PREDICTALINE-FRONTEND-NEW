import { useEffect, useRef, useState } from 'react';
import mqtt, { type MqttClient } from 'mqtt';
import type { AssetDetails } from '../../api/hierarchy/types';

export type TelemetrySource = 'asset' | 'sensor';
export type TelemetryConnection = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';
export type TelemetryReading = {
  sensorId: string;
  value: number | string | boolean | null;
  unit: string;
  quality: string;
  timestamp: string;
  location: string;
  source: TelemetrySource;
  topic: string;
  receivedAt: string;
};
type SourceReadings = { asset?: TelemetryReading; sensor?: TelemetryReading };
type TelemetryPayload = {
  schemaVersion?: unknown;
  assetId?: unknown;
  timestamp?: unknown;
  measurements?: Array<{
    sensorId?: unknown; measurementType?: unknown; value?: unknown; unit?: unknown;
    dataQuality?: unknown; timestamp?: unknown; meta?: { location?: unknown };
  }>;
};

const mqttUrl = import.meta.env.VITE_MQTT_WS_URL || `ws://${window.location.hostname}:19083/mqtt`;
export const telemetrySourceLabel = (source: TelemetrySource) => source === 'asset' ? 'Asset stream' : 'Sensor stream';
export const latestReading = (sources?: SourceReadings): TelemetryReading | undefined => {
  if (!sources) return undefined;
  if (!sources.asset) return sources.sensor;
  if (!sources.sensor) return sources.asset;
  return sources.asset.receivedAt >= sources.sensor.receivedAt ? sources.asset : sources.sensor;
};

export function useAssetTelemetry(asset: AssetDetails | undefined, selectedSensorId?: string) {
  const [connection, setConnection] = useState<TelemetryConnection>('disconnected');
  const [connectionError, setConnectionError] = useState('');
  const [lastReceivedAt, setLastReceivedAt] = useState<string | null>(null);
  const [readings, setReadings] = useState<Record<string, SourceReadings>>({});
  const [history, setHistory] = useState<Record<string, TelemetryReading[]>>({});
  const clientRef = useRef<MqttClient | null>(null);
  const activeTopicsRef = useRef(new Set<string>());
  const desiredTopicsRef = useRef(new Set<string>());
  const assetRef = useRef(asset);
  assetRef.current = asset;

  const desiredTopics = asset ? [asset.assetTopic, ...asset.sensors.filter(sensor => !selectedSensorId || sensor.id === selectedSensorId).map(sensor => sensor.mqttTopic)].filter(Boolean) : [];
  const topicSignature = [...new Set(desiredTopics)].sort().join('\n');
  desiredTopicsRef.current = new Set(desiredTopics);

  useEffect(() => {
    if (!asset?.id) return;
    const client = mqtt.connect(mqttUrl, { reconnectPeriod: 2000, connectTimeout: 10_000, resubscribe: false, clean: true });
    clientRef.current = client;
    setConnection('connecting');
    const onConnect = () => {
      activeTopicsRef.current.clear();
      setConnection('connected');
      setConnectionError('');
      for (const topic of desiredTopicsRef.current) { client.subscribe(topic, { qos: 0 }); activeTopicsRef.current.add(topic); }
    };
    const onMessage = (topic: string, buffer: Uint8Array) => {
      const current = assetRef.current;
      if (!current || !desiredTopicsRef.current.has(topic)) return;
      const source: TelemetrySource | null = topic === current.assetTopic ? 'asset' : current.sensors.some(sensor => sensor.mqttTopic === topic) ? 'sensor' : null;
      if (!source) return;
      let payload: TelemetryPayload;
      try { payload = JSON.parse(new TextDecoder().decode(buffer)) as TelemetryPayload; } catch { return; }
      if (!Array.isArray(payload.measurements)) return;
      const now = new Date().toISOString();
      const valid: TelemetryReading[] = [];
      for (const measurement of payload.measurements) {
        const sensor = current.sensors.find(item => item.id === measurement.sensorId);
        if (!sensor || (source === 'sensor' && sensor.mqttTopic !== topic)) continue;
        const value = measurement.value;
        if (value !== null && typeof value !== 'number' && typeof value !== 'string' && typeof value !== 'boolean') continue;
        valid.push({
          sensorId: sensor.id, value: value ?? null,
          unit: typeof measurement.unit === 'string' ? measurement.unit : sensor.unit,
          quality: typeof measurement.dataQuality === 'string' ? measurement.dataQuality : 'unknown',
          timestamp: typeof measurement.timestamp === 'string' ? measurement.timestamp : typeof payload.timestamp === 'string' ? payload.timestamp : now,
          location: typeof measurement.meta?.location === 'string' ? measurement.meta.location : sensor.location || 'General',
          source, topic, receivedAt: now,
        });
      }
      if (!valid.length) return;
      setLastReceivedAt(now);
      setReadings(previous => {
        const next = { ...previous };
        for (const reading of valid) next[reading.sensorId] = { ...next[reading.sensorId], [source]: reading };
        return next;
      });
      setHistory(previous => {
        const next = { ...previous };
        for (const reading of valid) next[reading.sensorId] = [...(next[reading.sensorId] || []), reading].slice(-120);
        return next;
      });
    };
    client.on('connect', onConnect);
    client.on('message', onMessage);
    client.on('reconnect', () => setConnection('reconnecting'));
    client.on('close', () => { activeTopicsRef.current.clear(); setConnection('reconnecting'); });
    client.on('error', error => { setConnectionError(error.message); setConnection('reconnecting'); });
    return () => { client.end(true); clientRef.current = null; activeTopicsRef.current.clear(); };
  }, [asset?.id]);

  useEffect(() => {
    const client = clientRef.current;
    if (!client?.connected) return;
    const wanted = new Set(topicSignature ? topicSignature.split('\n') : []);
    for (const topic of activeTopicsRef.current) if (!wanted.has(topic)) { client.unsubscribe(topic); activeTopicsRef.current.delete(topic); }
    for (const topic of wanted) if (!activeTopicsRef.current.has(topic)) { client.subscribe(topic, { qos: 0 }); activeTopicsRef.current.add(topic); }
  }, [topicSignature]);

  useEffect(() => { setReadings({}); setHistory({}); setLastReceivedAt(null); }, [asset?.id]);
  return { connection, connectionError, lastReceivedAt, readings, history, mqttUrl };
}
export type AssetTelemetryState = ReturnType<typeof useAssetTelemetry>;
