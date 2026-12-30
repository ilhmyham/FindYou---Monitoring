"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Building2,
  Clock,
  Info,
  MapPin,
  Navigation,
  Route,
  Users,
} from "lucide-react";
import type { TrackingStatus } from "@/app/api/tracking/route";
import { StatusBadge } from "@/components/domain/status-badge";
import { formatCoordinate, formatRupiah } from "@/lib/format";
import { haversineDistanceMeters } from "@/lib/mobile/geo";
import { formatWibCompact } from "@/lib/time";

export interface TrackedOffice {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  radiusM: number;
}

export interface TrackedRoutePoint {
  id: number;
  latitude: number;
  longitude: number;
  accuracyM: number | null;
  recordedAt: string;
}

export interface TrackedOfficer {
  officerId: number;
  officerName: string;
  officerUsername: string;
  coordinatorId: number | null;
  coordinatorName: string | null;
  officeId: number | null;
  officeName: string | null;
  officeLatitude: number | null;
  officeLongitude: number | null;
  officeRadiusM: number;
  isOwnedByTeam: boolean;
  trackingStatus: TrackingStatus;
  minutesSinceLastPoint: number | null;
  activeAnomaliesCount: number;
  pointCount: number;
  attendance: {
    id: number;
    workDate: string;
    checkInAt: string;
    checkOutAt: string | null;
    latitude: number;
    longitude: number;
    distanceM: number;
  } | null;
  lastPosition: {
    latitude: number;
    longitude: number;
    accuracyM: number | null;
    recordedAt: string;
    source: "location_points" | "attendance";
  } | null;
  routePoints: TrackedRoutePoint[];
}

export interface TrackedCustomerPoint {
  customerId: number;
  idpel: string;
  name: string;
  officerId: number;
  stage: "pratul" | "tul";
  total: number;
  latitude: number;
  longitude: number;
  coordSource: "tagged" | "source";
}

export const TRACKING_STATUS_META: Record<
  TrackingStatus,
  { label: string; tone: "success" | "warning" | "neutral" | "info"; hex: string }
> = {
  online: { label: "Online", tone: "success", hex: "#16A34A" },
  sinyal_hilang: { label: "Sinyal Hilang", tone: "warning", hex: "#D97706" },
  belum_absen: { label: "Belum Absen", tone: "neutral", hex: "#94A3B8" },
  sudah_pulang: { label: "Sudah Pulang", tone: "info", hex: "#2563EB" },
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "PT";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// Deklarasi minimal Google Maps API untuk loader dinamis tanpa paket tambahan
interface GMapLatLngLiteral {
  lat: number;
  lng: number;
}

interface GMapBounds {
  extend(pos: GMapLatLngLiteral): void;
}

interface GMapInstance {
  fitBounds(bounds: GMapBounds, padding?: number): void;
  setCenter(center: GMapLatLngLiteral): void;
  setZoom(zoom: number): void;
}

interface GMapOverlay {
  setMap(map: GMapInstance | null): void;
}

interface GMapMarker extends GMapOverlay {
  addListener(event: string, cb: () => void): void;
}

interface GMapInfoWindow {
  setContent(html: string): void;
  open(options: { anchor?: GMapMarker; map: GMapInstance }): void;
  close(): void;
}

interface GoogleMapsNamespace {
  maps: {
    Map: new (el: HTMLElement, opts: Record<string, unknown>) => GMapInstance;
    Marker: new (opts: Record<string, unknown>) => GMapMarker;
    Polyline: new (opts: Record<string, unknown>) => GMapOverlay;
    Circle: new (opts: Record<string, unknown>) => GMapOverlay;
    InfoWindow: new () => GMapInfoWindow;
    LatLngBounds: new () => GMapBounds;
    SymbolPath: { CIRCLE: number };
  };
}

declare global {
  interface Window {
    google?: GoogleMapsNamespace;
  }
}

let googleMapsPromise: Promise<GoogleMapsNamespace> | null = null;

function loadGoogleMapsScript(apiKey: string): Promise<GoogleMapsNamespace> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Browser window tidak tersedia."));
  }
  if (window.google?.maps) {
    return Promise.resolve(window.google);
  }
  if (googleMapsPromise) {
    return googleMapsPromise;
  }

  googleMapsPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-google-maps-loader="true"]'
    );
    if (existing) {
      existing.addEventListener("load", () => {
        if (window.google?.maps) resolve(window.google);
        else reject(new Error("Google Maps API gagal diinisialisasi."));
      });
      existing.addEventListener("error", () =>
        reject(new Error("Gagal memuat skrip Google Maps API."))
      );
      return;
    }

    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
      apiKey
    )}&v=weekly&language=id&region=ID`;
    script.async = true;
    script.defer = true;
    script.dataset.googleMapsLoader = "true";
    script.onload = () => {
      if (window.google?.maps) {
        resolve(window.google);
      } else {
        googleMapsPromise = null;
        reject(new Error("Google Maps API tidak tersedia setelah dimuat."));
      }
    };
    script.onerror = () => {
      googleMapsPromise = null;
      reject(new Error("Gagal memuat Google Maps JavaScript API."));
    };
    document.head.appendChild(script);
  });

  return googleMapsPromise;
}

interface TrackingMapProps {
  date: string;
  offices: TrackedOffice[];
  officers: TrackedOfficer[];
  customerPoints: TrackedCustomerPoint[];
  selectedOfficerId: number | null;
  onSelectOfficer: (officerId: number) => void;
}

function GoogleMapsView({
  apiKey,
  offices,
  officers,
  customerPoints,
  selectedOfficer,
  onSelectOfficer,
}: {
  apiKey: string;
  offices: TrackedOffice[];
  officers: TrackedOfficer[];
  customerPoints: TrackedCustomerPoint[];
  selectedOfficer: TrackedOfficer | null;
  onSelectOfficer: (officerId: number) => void;
}) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const mapRef = React.useRef<GMapInstance | null>(null);
  const overlaysRef = React.useRef<GMapOverlay[]>([]);
  const infoWindowRef = React.useRef<GMapInfoWindow | null>(null);
  const [mapReady, setMapReady] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    loadGoogleMapsScript(apiKey)
      .then((googleNs) => {
        if (cancelled || !containerRef.current) return;
        if (!mapRef.current) {
          const defaultCenter = offices[0]
            ? { lat: offices[0].latitude, lng: offices[0].longitude }
            : { lat: -6.2088, lng: 106.8456 };
          mapRef.current = new googleNs.maps.Map(containerRef.current, {
            center: defaultCenter,
            zoom: 14,
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: true,
          });
          infoWindowRef.current = new googleNs.maps.InfoWindow();
        }
        setMapReady(true);
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(
            err instanceof Error
              ? err.message
              : "Gagal memuat Google Maps JavaScript API."
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [apiKey, offices]);

  React.useEffect(() => {
    if (!mapReady || !mapRef.current || !window.google?.maps) return;
    const g = window.google.maps;
    const map = mapRef.current;

    for (const overlay of overlaysRef.current) {
      overlay.setMap(null);
    }
    overlaysRef.current = [];

    const bounds = new g.LatLngBounds();
    let hasBounds = false;

    // 1. Marker kantor + lingkaran radius
    for (const office of offices) {
      const pos = { lat: office.latitude, lng: office.longitude };
      bounds.extend(pos);
      hasBounds = true;

      const marker = new g.Marker({
        map,
        position: pos,
        title: office.name,
        icon: {
          path: g.SymbolPath.CIRCLE,
          scale: 8,
          fillColor: "#0F172A",
          fillOpacity: 1,
          strokeColor: "#FFFFFF",
          strokeWeight: 2,
        },
      });
      marker.addListener("click", () => {
        infoWindowRef.current?.setContent(
          `<div style="font-family:Inter,sans-serif;font-size:12px;color:#0F172A;">
            <strong>${escapeHtml(office.name)}</strong><br/>
            Radius absen: ${office.radiusM} m<br/>
            <span style="font-family:monospace;color:#475569;">${office.latitude.toFixed(6)}, ${office.longitude.toFixed(6)}</span>
          </div>`
        );
        infoWindowRef.current?.open({ anchor: marker, map });
      });

      const circle = new g.Circle({
        map,
        center: pos,
        radius: office.radiusM,
        fillColor: "#1D4ED8",
        fillOpacity: 0.08,
        strokeColor: "#1D4ED8",
        strokeOpacity: 0.45,
        strokeWeight: 1.5,
      });

      overlaysRef.current.push(marker, circle);
    }

    // 2. Titik pelanggan (opsional)
    for (const cust of customerPoints) {
      const pos = { lat: cust.latitude, lng: cust.longitude };
      bounds.extend(pos);
      hasBounds = true;

      const marker = new g.Marker({
        map,
        position: pos,
        title: `${cust.idpel} - ${cust.name}`,
        icon: {
          path: g.SymbolPath.CIRCLE,
          scale: 5,
          fillColor: cust.stage === "tul" ? "#2563EB" : "#D97706",
          fillOpacity: 0.85,
          strokeColor: "#FFFFFF",
          strokeWeight: 1.5,
        },
      });
      marker.addListener("click", () => {
        infoWindowRef.current?.setContent(
          `<div style="font-family:Inter,sans-serif;font-size:12px;color:#0F172A;">
            <div style="font-family:monospace;font-weight:600;">${escapeHtml(cust.idpel)}</div>
            <div>${escapeHtml(cust.name)}</div>
            <div style="color:#475569;">${cust.stage.toUpperCase()} • ${escapeHtml(formatRupiah(cust.total))}</div>
          </div>`
        );
        infoWindowRef.current?.open({ anchor: marker, map });
      });
      overlaysRef.current.push(marker);
    }

    // 3. Polyline rute harian petugas yang dipilih
    if (selectedOfficer && selectedOfficer.routePoints.length >= 2) {
      const path = selectedOfficer.routePoints.map((pt) => {
        const p = { lat: pt.latitude, lng: pt.longitude };
        bounds.extend(p);
        hasBounds = true;
        return p;
      });
      const polyline = new g.Polyline({
        map,
        path,
        geodesic: true,
        strokeColor: "#1D4ED8",
        strokeOpacity: 0.9,
        strokeWeight: 3.5,
      });
      overlaysRef.current.push(polyline);
    }

    // 4. Penanda bubble petugas
    for (const officer of officers) {
      if (!officer.lastPosition) continue;
      const pos = {
        lat: officer.lastPosition.latitude,
        lng: officer.lastPosition.longitude,
      };
      bounds.extend(pos);
      hasBounds = true;

      const meta = TRACKING_STATUS_META[officer.trackingStatus];
      const isSelected = selectedOfficer?.officerId === officer.officerId;

      const marker = new g.Marker({
        map,
        position: pos,
        title: `${officer.officerName} (${meta.label})`,
        label: {
          text: getInitials(officer.officerName),
          color: "#FFFFFF",
          fontSize: "11px",
          fontWeight: "600",
        },
        icon: {
          path: g.SymbolPath.CIRCLE,
          scale: isSelected ? 16 : 13,
          fillColor: meta.hex,
          fillOpacity: 1,
          strokeColor: isSelected ? "#0F172A" : "#FFFFFF",
          strokeWeight: isSelected ? 3 : 2,
        },
        zIndex: isSelected ? 200 : 100,
      });

      marker.addListener("click", () => {
        onSelectOfficer(officer.officerId);
        infoWindowRef.current?.setContent(
          `<div style="font-family:Inter,sans-serif;font-size:12px;color:#0F172A;min-width:180px;">
            <div style="font-weight:600;">${escapeHtml(officer.officerName)}</div>
            <div style="color:#475569;">Status: <strong>${escapeHtml(meta.label)}</strong></div>
            <div style="color:#475569;">Update: ${escapeHtml(formatWibCompact(officer.lastPosition?.recordedAt))}</div>
            <div style="color:#475569;">Titik rute: ${officer.pointCount} titik</div>
          </div>`
        );
        infoWindowRef.current?.open({ anchor: marker, map });
      });

      overlaysRef.current.push(marker);
    }

    if (hasBounds) {
      map.fitBounds(bounds, 48);
    }
  }, [
    mapReady,
    offices,
    officers,
    customerPoints,
    selectedOfficer,
    onSelectOfficer,
  ]);

  if (loadError) {
    return (
      <div className="flex h-full items-center justify-center rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-6 text-center text-[13px] text-[#991B1B]">
        <div>
          <AlertTriangle className="mx-auto mb-2 size-5 text-[#DC2626]" />
          <p className="font-semibold">Google Maps gagal dimuat</p>
          <p className="mt-1 text-[12px]">{loadError}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full min-h-[420px] w-full overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
      <div ref={containerRef} className="h-full min-h-[420px] w-full" />
      {!mapReady ? (
        <div className="absolute inset-0 flex items-center justify-center bg-white/80 text-[13px] text-[#475569]">
          Memuat Google Maps...
        </div>
      ) : null}
    </div>
  );
}

export function TrackingMap({
  date,
  offices,
  officers,
  customerPoints,
  selectedOfficerId,
  onSelectOfficer,
}: TrackingMapProps) {
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() || "";
  const selectedOfficer =
    officers.find((o) => o.officerId === selectedOfficerId) ??
    officers.find((o) => o.lastPosition !== null) ??
    officers[0] ??
    null;

  // Hitung bounding box & proyeksi SVG relatif untuk mode fallback (tanpa Google Maps key)
  const projection = React.useMemo(() => {
    const coords: Array<{ lat: number; lng: number }> = [];
    for (const o of offices) coords.push({ lat: o.latitude, lng: o.longitude });
    for (const off of officers) {
      if (off.lastPosition) {
        coords.push({
          lat: off.lastPosition.latitude,
          lng: off.lastPosition.longitude,
        });
      }
      if (selectedOfficer && off.officerId === selectedOfficer.officerId) {
        for (const pt of off.routePoints) {
          coords.push({ lat: pt.latitude, lng: pt.longitude });
        }
      }
    }
    for (const c of customerPoints) {
      coords.push({ lat: c.latitude, lng: c.longitude });
    }

    if (coords.length === 0) {
      return null;
    }

    let minLat = coords[0].lat;
    let maxLat = coords[0].lat;
    let minLng = coords[0].lng;
    let maxLng = coords[0].lng;

    for (const c of coords) {
      if (c.lat < minLat) minLat = c.lat;
      if (c.lat > maxLat) maxLat = c.lat;
      if (c.lng < minLng) minLng = c.lng;
      if (c.lng > maxLng) maxLng = c.lng;
    }

    const latSpan = Math.max(maxLat - minLat, 0.002);
    const lngSpan = Math.max(maxLng - minLng, 0.002);
    const padLat = latSpan * 0.14;
    const padLng = lngSpan * 0.14;

    const boundMinLat = minLat - padLat;
    const boundMaxLat = maxLat + padLat;
    const boundMinLng = minLng - padLng;
    const boundMaxLng = maxLng + padLng;

    const width = 800;
    const height = 340;
    const padPx = 36;

    const project = (lat: number, lng: number) => {
      const xRatio = (lng - boundMinLng) / (boundMaxLng - boundMinLng);
      const yRatio = (boundMaxLat - lat) / (boundMaxLat - boundMinLat);
      return {
        x: Math.round((padPx + xRatio * (width - padPx * 2)) * 10) / 10,
        y: Math.round((padPx + yRatio * (height - padPx * 2)) * 10) / 10,
      };
    };

    return {
      width,
      height,
      minLat,
      maxLat,
      minLng,
      maxLng,
      project,
    };
  }, [offices, officers, customerPoints, selectedOfficer]);

  const routeRows = React.useMemo(() => {
    if (!selectedOfficer) return [];
    return selectedOfficer.routePoints.map((pt, idx, arr) => {
      const prev = idx > 0 ? arr[idx - 1] : null;
      const segmentM = prev
        ? haversineDistanceMeters(
            prev.latitude,
            prev.longitude,
            pt.latitude,
            pt.longitude
          )
        : null;
      return {
        ...pt,
        seq: idx + 1,
        segmentM,
      };
    });
  }, [selectedOfficer]);

  if (apiKey) {
    return (
      <div className="flex h-full flex-col gap-3">
        <div className="min-h-[380px] flex-1">
          <GoogleMapsView
            apiKey={apiKey}
            offices={offices}
            officers={officers}
            customerPoints={customerPoints}
            selectedOfficer={selectedOfficer}
            onSelectOfficer={onSelectOfficer}
          />
        </div>
        {selectedOfficer ? (
          <SelectedOfficerRouteStrip
            date={date}
            officer={selectedOfficer}
            routeRows={routeRows}
          />
        ) : null}
      </div>
    );
  }

  // Mode fallback operasional bersih ketika NEXT_PUBLIC_GOOGLE_MAPS_API_KEY belum diisi
  const selectedPolylinePoints =
    projection && selectedOfficer && selectedOfficer.routePoints.length >= 2
      ? selectedOfficer.routePoints
          .map((pt) => {
            const p = projection.project(pt.latitude, pt.longitude);
            return `${p.x},${p.y}`;
          })
          .join(" ")
      : "";

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto">
      {/* Banner tipis info mode sketsa sementara */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2 text-[12px] text-[#1E40AF]">
        <div className="flex items-center gap-2">
          <Info className="size-3.5 shrink-0 text-[#1D4ED8]" />
          <span>
            Mode sketsa sementara — isi{" "}
            <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px] text-[#0F172A]">
              NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
            </code>{" "}
            untuk menampilkan peta jalan Google Maps
          </span>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-medium">
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-full bg-[#16A34A]" /> Online
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-full bg-[#D97706]" /> Sinyal Hilang
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-full bg-[#2563EB]" /> Sudah Pulang
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-xs bg-[#0F172A]" /> Kantor
          </span>
        </div>
      </div>

      {/* Sketsa SVG posisi relatif & rute polyline */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Navigation className="size-4 text-[#1D4ED8]" />
            <h2 className="text-[14px] font-semibold text-[#0F172A]">
              Sketsa Posisi Relatif &amp; Rute Harian ({date} WIB)
            </h2>
          </div>
          {projection ? (
            <span className="font-mono text-[11px] text-[#64748B]">
              Lat {projection.minLat.toFixed(4)}..{projection.maxLat.toFixed(4)} | Lng{" "}
              {projection.minLng.toFixed(4)}..{projection.maxLng.toFixed(4)}
            </span>
          ) : null}
        </div>

        {projection ? (
          <div className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]">
            <svg
              viewBox={`0 0 ${projection.width} ${projection.height}`}
              role="img"
              aria-label="Visualisasi koordinat relatif petugas dan rute harian"
              className="h-[260px] w-full sm:h-[300px]"
            >
              {/* Grid referensi halus */}
              {[1, 2, 3, 4].map((row) => (
                <line
                  key={`h-${row}`}
                  x1={0}
                  x2={projection.width}
                  y1={(projection.height / 5) * row}
                  y2={(projection.height / 5) * row}
                  stroke="#E2E8F0"
                  strokeDasharray="4 4"
                  strokeWidth={1}
                />
              ))}
              {[1, 2, 3, 4, 5, 6, 7].map((col) => (
                <line
                  key={`v-${col}`}
                  x1={(projection.width / 8) * col}
                  x2={(projection.width / 8) * col}
                  y1={0}
                  y2={projection.height}
                  stroke="#E2E8F0"
                  strokeDasharray="4 4"
                  strokeWidth={1}
                />
              ))}

              {/* Titik pelanggan opsional */}
              {customerPoints.map((c) => {
                const pos = projection.project(c.latitude, c.longitude);
                return (
                  <g key={`cust-${c.customerId}`}>
                    <circle
                      cx={pos.x}
                      cy={pos.y}
                      r={4}
                      fill={c.stage === "tul" ? "#2563EB" : "#D97706"}
                      fillOpacity={0.75}
                      stroke="#FFFFFF"
                      strokeWidth={1}
                    >
                      <title>{`${c.idpel} — ${c.name} (${c.stage.toUpperCase()})`}</title>
                    </circle>
                  </g>
                );
              })}

              {/* Polyline rute petugas terpilih */}
              {selectedPolylinePoints ? (
                <polyline
                  points={selectedPolylinePoints}
                  fill="none"
                  stroke="#1D4ED8"
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : null}

              {/* Titik-titik rute petugas terpilih */}
              {selectedOfficer?.routePoints.map((pt, idx) => {
                const pos = projection.project(pt.latitude, pt.longitude);
                return (
                  <g key={`rp-${pt.id}`}>
                    <circle
                      cx={pos.x}
                      cy={pos.y}
                      r={4.5}
                      fill="#EFF6FF"
                      stroke="#1D4ED8"
                      strokeWidth={1.75}
                    >
                      <title>{`Titik #${idx + 1} — ${formatWibCompact(pt.recordedAt)} (${formatCoordinate(pt.latitude, pt.longitude)})`}</title>
                    </circle>
                  </g>
                );
              })}

              {/* Penanda kantor */}
              {offices.map((office) => {
                const pos = projection.project(office.latitude, office.longitude);
                return (
                  <g key={`office-${office.id}`}>
                    <circle
                      cx={pos.x}
                      cy={pos.y}
                      r={18}
                      fill="#1D4ED8"
                      fillOpacity={0.08}
                      stroke="#1D4ED8"
                      strokeOpacity={0.35}
                      strokeDasharray="3 3"
                    />
                    <rect
                      x={pos.x - 6}
                      y={pos.y - 6}
                      width={12}
                      height={12}
                      rx={2}
                      fill="#0F172A"
                      stroke="#FFFFFF"
                      strokeWidth={1.5}
                    >
                      <title>{`${office.name} (Radius ${office.radiusM} m)`}</title>
                    </rect>
                    <text
                      x={pos.x + 10}
                      y={pos.y + 4}
                      fontSize={10}
                      fontWeight={600}
                      fill="#0F172A"
                      stroke="#F8FAFC"
                      strokeWidth={3}
                      paintOrder="stroke"
                    >
                      Kantor
                    </text>
                  </g>
                );
              })}

              {/* Bubble petugas aktif dengan posisi */}
              {officers.map((officer) => {
                if (!officer.lastPosition) return null;
                const pos = projection.project(
                  officer.lastPosition.latitude,
                  officer.lastPosition.longitude
                );
                const meta = TRACKING_STATUS_META[officer.trackingStatus];
                const isSelected =
                  selectedOfficer?.officerId === officer.officerId;

                return (
                  <g
                    key={`off-${officer.officerId}`}
                    onClick={() => onSelectOfficer(officer.officerId)}
                    className="cursor-pointer"
                  >
                    {isSelected ? (
                      <circle
                        cx={pos.x}
                        cy={pos.y}
                        r={19}
                        fill="none"
                        stroke="#0F172A"
                        strokeWidth={2}
                        strokeDasharray="3 2"
                      />
                    ) : null}
                    <circle
                      cx={pos.x}
                      cy={pos.y}
                      r={isSelected ? 14 : 12}
                      fill={meta.hex}
                      stroke="#FFFFFF"
                      strokeWidth={2}
                    >
                      <title>{`${officer.officerName} — ${meta.label} (${formatWibCompact(officer.lastPosition.recordedAt)})`}</title>
                    </circle>
                    <text
                      x={pos.x}
                      y={pos.y + 4}
                      textAnchor="middle"
                      fontSize={10}
                      fontWeight={700}
                      fill="#FFFFFF"
                    >
                      {getInitials(officer.officerName)}
                    </text>
                  </g>
                );
              })}

              {/* Label Mulai & Akhir (#N) dirender di atas bubble dengan offset bebas bentrok */}
              {selectedOfficer && selectedOfficer.routePoints.length > 0
                ? (() => {
                    const pts = selectedOfficer.routePoints;
                    const firstPt = pts[0];
                    const lastPt = pts[pts.length - 1];
                    const firstPos = projection.project(
                      firstPt.latitude,
                      firstPt.longitude
                    );
                    const lastPos = projection.project(
                      lastPt.latitude,
                      lastPt.longitude
                    );
                    const isSinglePoint = pts.length === 1;

                    // Offset 26px melewati cincin seleksi bubble (r=19) agar tidak pernah tertutup
                    const lastPlaceRight = lastPos.x <= projection.width - 110;
                    const lastLabelX = lastPlaceRight
                      ? lastPos.x + 26
                      : lastPos.x - 26;
                    const lastLabelAnchor = lastPlaceRight ? "start" : "end";

                    // Label Mulai digeser ke kiri (jauh dari label Kantor di kanan) atau ke atas bila dekat tepi kiri
                    const firstOffset = isSinglePoint ? 26 : 12;
                    const firstPlaceLeft = firstPos.x >= 80;
                    const firstLabelX = firstPlaceLeft
                      ? firstPos.x - firstOffset
                      : firstPos.x + firstOffset;
                    const firstLabelY = isSinglePoint
                      ? firstPos.y - 24
                      : firstPos.y + 4;
                    const firstLabelAnchor = isSinglePoint
                      ? "middle"
                      : firstPlaceLeft
                        ? "end"
                        : "start";

                    return (
                      <g className="pointer-events-none select-none">
                        <text
                          x={isSinglePoint ? firstPos.x : firstLabelX}
                          y={firstLabelY}
                          textAnchor={firstLabelAnchor}
                          fontSize={10}
                          fontWeight={600}
                          fill="#1E40AF"
                          stroke="#F8FAFC"
                          strokeWidth={3.5}
                          paintOrder="stroke"
                        >
                          Mulai
                        </text>
                        {!isSinglePoint ? (
                          <text
                            x={lastLabelX}
                            y={lastPos.y + 4}
                            textAnchor={lastLabelAnchor}
                            fontSize={10}
                            fontWeight={600}
                            fill="#1E40AF"
                            stroke="#F8FAFC"
                            strokeWidth={3.5}
                            paintOrder="stroke"
                          >
                            {`Akhir (#${pts.length})`}
                          </text>
                        ) : null}
                      </g>
                    );
                  })()
                : null}
            </svg>
          </div>
        ) : (
          <div className="flex h-[220px] flex-col items-center justify-center rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-center text-[13px] text-[#64748B]">
            <MapPin className="mb-2 size-6 text-[#94A3B8]" />
            <p className="font-medium text-[#334155]">
              Belum ada titik koordinat untuk tanggal ini
            </p>
            <p className="mt-0.5 text-[12px]">
              Pilih tanggal lain atau tunggu petugas melakukan absen masuk &amp; tracking.
            </p>
          </div>
        )}
      </div>

      {/* Ringkasan & daftar titik rute harian petugas yang dipilih */}
      {selectedOfficer ? (
        <SelectedOfficerRouteStrip
          date={date}
          officer={selectedOfficer}
          routeRows={routeRows}
        />
      ) : (
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-6 text-center text-[13px] text-[#64748B]">
          Pilih petugas di panel kiri untuk melihat detail posisi terakhir dan rute harian.
        </div>
      )}
    </div>
  );
}

function SelectedOfficerRouteStrip({
  date,
  officer,
  routeRows,
}: {
  date: string;
  officer: TrackedOfficer;
  routeRows: Array<TrackedRoutePoint & { seq: number; segmentM: number | null }>;
}) {
  const statusMeta = TRACKING_STATUS_META[officer.trackingStatus];

  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Route className="size-4 text-[#1D4ED8]" />
          <h3 className="text-[14px] font-semibold text-[#0F172A]">
            Rute Harian: {officer.officerName}
          </h3>
          <span className="font-mono text-[12px] text-[#64748B]">
            @{officer.officerUsername}
          </span>
          <StatusBadge label={statusMeta.label} tone={statusMeta.tone} />
          {!officer.isOwnedByTeam ? (
            <StatusBadge label="Baca-saja" tone="neutral" />
          ) : null}
        </div>
        <div className="flex items-center gap-2 text-[12px]">
          <Link
            href={`/absen?dateFrom=${date}&dateTo=${date}&officerId=${officer.officerId}`}
            className="rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1 font-medium text-[#334155] hover:bg-[#F8FAFC]"
          >
            Lihat Absen
          </Link>
          <Link
            href={`/anomali?dateFrom=${date}&dateTo=${date}&officerId=${officer.officerId}`}
            className="rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1 font-medium text-[#334155] hover:bg-[#F8FAFC]"
          >
            Anomali ({officer.activeAnomaliesCount})
          </Link>
        </div>
      </div>

      {/* Metadata singkat petugas */}
      <div className="grid grid-cols-2 gap-3 border-b border-[#F1F5F9] bg-[#F8FAFC] px-4 py-2.5 text-[12px] sm:grid-cols-4">
        <div>
          <span className="text-[#64748B]">Absen Masuk WIB</span>
          <p className="mt-0.5 font-medium text-[#0F172A] tabular-nums">
            {officer.attendance
              ? formatWibCompact(officer.attendance.checkInAt)
              : "Belum absen"}
          </p>
        </div>
        <div>
          <span className="text-[#64748B]">Jarak Absen Kantor</span>
          <p className="mt-0.5 font-medium text-[#0F172A] tabular-nums">
            {officer.attendance
              ? `${officer.attendance.distanceM.toLocaleString("id-ID", {
                  maximumFractionDigits: 2,
                })} m / ${officer.officeRadiusM} m`
              : "—"}
          </p>
        </div>
        <div>
          <span className="text-[#64748B]">Koordinat Terakhir</span>
          <p className="mt-0.5 font-mono text-[11px] font-medium text-[#0F172A]">
            {officer.lastPosition
              ? formatCoordinate(
                  officer.lastPosition.latitude,
                  officer.lastPosition.longitude
                )
              : "—"}
          </p>
        </div>
        <div>
          <span className="text-[#64748B]">Total Titik Rute</span>
          <p className="mt-0.5 font-medium text-[#0F172A] tabular-nums">
            {officer.pointCount.toLocaleString("id-ID")} titik
          </p>
        </div>
      </div>

      {/* Daftar titik rute kronologis */}
      {routeRows.length > 0 ? (
        <div className="max-h-[240px] overflow-auto">
          <table className="w-full border-collapse text-left text-[12px]">
            <thead className="sticky top-0 border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold text-[#475569]">
              <tr>
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">Waktu Rekam WIB</th>
                <th className="px-3 py-2">Koordinat</th>
                <th className="px-3 py-2 text-right">Akurasi</th>
                <th className="px-3 py-2 text-right">Jarak Segmen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {routeRows.map((pt) => (
                <tr key={pt.id} className="hover:bg-[#F8FAFC]">
                  <td className="px-3 py-1.5 font-medium text-[#475569] tabular-nums">
                    {pt.seq}
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap text-[#0F172A] tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="size-3 text-[#64748B]" />
                      {formatWibCompact(pt.recordedAt)}
                    </span>
                  </td>
                  <td className="px-3 py-1.5 font-mono text-[11px] text-[#334155]">
                    {formatCoordinate(pt.latitude, pt.longitude)}
                  </td>
                  <td className="px-3 py-1.5 text-right text-[#475569] tabular-nums">
                    {pt.accuracyM !== null ? `±${pt.accuracyM} m` : "—"}
                  </td>
                  <td className="px-3 py-1.5 text-right text-[#0F172A] tabular-nums">
                    {pt.segmentM !== null
                      ? `${pt.segmentM.toLocaleString("id-ID", {
                          maximumFractionDigits: 2,
                        })} m`
                      : "Titik awal"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 px-4 py-3 text-[12px] text-[#64748B]">
          <span className="inline-flex items-center gap-1.5">
            {officer.attendance ? (
              <>
                <Building2 className="size-3.5 text-[#64748B]" />
                Petugas sudah absen masuk, belum ada titik rute tambahan di{" "}
                <code className="font-mono text-[11px]">location_points</code>.
              </>
            ) : (
              <>
                <Users className="size-3.5 text-[#64748B]" />
                Petugas belum melakukan absen masuk pada {date} WIB.
              </>
            )}
          </span>
        </div>
      )}
    </div>
  );
}
