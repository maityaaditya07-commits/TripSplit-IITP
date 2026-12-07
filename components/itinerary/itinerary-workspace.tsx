"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  GripVertical,
  Map as MapIcon,
  MapPin,
  Pencil,
  Plus,
  Route,
  Trash2,
} from "lucide-react";
import {
  deleteStopAction,
  reorderStopsAction,
} from "@/app/(dashboard)/trips/[tripId]/itinerary/actions";
import { LegConnector } from "@/components/itinerary/leg-editor";
import { StopFormDialog } from "@/components/itinerary/stop-form-dialog";
import { ItineraryMapPanel } from "@/components/maps/itinerary-map-panel";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { useToast } from "@/components/shared/toast-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { moveStopInOrder } from "@/engines/itinerary.engine";
import { cn } from "@/lib/utils";
import type { ItineraryStopItem, TripItineraryData } from "@/services/itinerary.service";

function formatShortTimestamp(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

type MobileTab = "timeline" | "map";

export function ItineraryWorkspace({ data }: { data: TripItineraryData }) {
  const router = useRouter();
  const { pushToast } = useToast();

  const [selectedStopId, setSelectedStopId] = React.useState<string | null>(
    data.stops[0]?.id ?? null
  );
  const [mobileView, setMobileView] = React.useState<MobileTab>("timeline");

  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editingStop, setEditingStop] = React.useState<ItineraryStopItem | null>(null);
  const [insertAfterStopId, setInsertAfterStopId] = React.useState<string | null>(null);
  const [insertAtStart, setInsertAtStart] = React.useState(false);

  const [deleteTarget, setDeleteTarget] = React.useState<ItineraryStopItem | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [reordering, setReordering] = React.useState(false);
  const [draggedId, setDraggedId] = React.useState<string | null>(null);
  const [dragOverId, setDragOverId] = React.useState<string | null>(null);

  const legsByPair = React.useMemo(() => {
    const map = new Map<string, (typeof data.legs)[number]>();
    for (const leg of data.legs) {
      map.set(`${leg.fromStopId}->${leg.toStopId}`, leg);
    }
    return map;
  }, [data]);

  function openAddModal(options?: { afterStopId?: string | null; atStart?: boolean }) {
    setEditingStop(null);
    setInsertAfterStopId(options?.afterStopId ?? null);
    setInsertAtStart(Boolean(options?.atStart));
    setDialogOpen(true);
  }

  function openEditModal(stop: ItineraryStopItem) {
    setEditingStop(stop);
    setInsertAfterStopId(null);
    setInsertAtStart(false);
    setDialogOpen(true);
  }

  async function commitReorder(nextOrderedIds: string[]) {
    if (!data.canEdit || reordering) return;
    setReordering(true);
    try {
      const res = await reorderStopsAction({
        tripId: data.tripId,
        orderedStopIds: nextOrderedIds,
        expectedVersion: data.itineraryVersion,
      });
      pushToast(res.ok ? "success" : "error", res.message);
      router.refresh();
    } finally {
      setReordering(false);
      setDraggedId(null);
      setDragOverId(null);
    }
  }

  async function handleMoveByDelta(index: number, delta: -1 | 1) {
    const targetIndex = index + delta;
    if (targetIndex < 0 || targetIndex >= data.stops.length) return;
    const ids = data.stops.map((s) => s.id);
    const reordered = moveStopInOrder(ids, index, targetIndex);
    await commitReorder(reordered);
  }

  async function handleDropOnStop(targetStopId: string) {
    if (!draggedId || draggedId === targetStopId) {
      setDraggedId(null);
      setDragOverId(null);
      return;
    }
    const ids = data.stops.map((s) => s.id);
    const fromIdx = ids.indexOf(draggedId);
    const toIdx = ids.indexOf(targetStopId);
    if (fromIdx === -1 || toIdx === -1) return;
    await commitReorder(moveStopInOrder(ids, fromIdx, toIdx));
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await deleteStopAction({
        tripId: data.tripId,
        stopId: deleteTarget.id,
        expectedVersion: data.itineraryVersion,
      });
      pushToast(res.ok ? "success" : "error", res.message);
      if (res.ok) {
        if (selectedStopId === deleteTarget.id) {
          setSelectedStopId(null);
        }
        setDeleteTarget(null);
        router.refresh();
      }
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge variant="navy" className="gap-1">
            <Route className="h-3 w-3 text-blue-400" aria-hidden="true" />
            <span>
              {data.stops.length} {data.stops.length === 1 ? "Stop" : "Stops"}
            </span>
          </Badge>
          <span className="text-slate-500">
            {data.legs.length} {data.legs.length === 1 ? "travel leg" : "travel legs"} · Rev{" "}
            <span className="font-mono">{data.itineraryVersion}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Mobile View Switcher (< lg) */}
          <div
            role="tablist"
            aria-label="Itinerary view mode"
            className="inline-flex rounded-lg bg-slate-100 p-0.5 lg:hidden"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mobileView === "timeline"}
              onClick={() => setMobileView("timeline")}
              className={cn(
                "cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium",
                mobileView === "timeline" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600"
              )}
            >
              Timeline
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileView === "map"}
              onClick={() => setMobileView("map")}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium",
                mobileView === "map" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600"
              )}
            >
              <MapIcon className="h-3 w-3" aria-hidden="true" />
              <span>Map</span>
            </button>
          </div>

          {data.canEdit ? (
            <Button type="button" size="sm" className="gap-1.5" onClick={() => openAddModal()}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add Stop</span>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Main Responsive Workspace: Stacked/Switched on Mobile, Synchronized 2-Pane on Desktop */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Ordered Itinerary Timeline */}
        <div
          className={cn(
            "min-w-0 space-y-2 lg:col-span-7",
            mobileView === "map" ? "hidden lg:block" : "block"
          )}
        >
          {data.stops.length === 0 ? (
            <EmptyState
              icon={<MapPin className="h-6 w-6" aria-hidden="true" />}
              title="No itinerary stops added yet"
              description={`Start mapping out ${data.originName} → ${data.destinationName} by adding your first stop and configuring travel modes between destinations.`}
              action={
                data.canEdit ? (
                  <Button type="button" onClick={() => openAddModal()}>
                    Add First Stop
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div>
              {data.stops.map((stop, index) => {
                const isSelected = stop.id === selectedStopId;
                const nextStop = data.stops[index + 1];
                const connectingLeg = nextStop
                  ? legsByPair.get(`${stop.id}->${nextStop.id}`)
                  : undefined;

                const arrivalLabel = formatShortTimestamp(stop.arrivalAt);
                const departureLabel = formatShortTimestamp(stop.departureAt);

                return (
                  <div key={stop.id}>
                    <div
                      draggable={data.canEdit && !reordering}
                      onDragStart={() => setDraggedId(stop.id)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverId !== stop.id) setDragOverId(stop.id);
                      }}
                      onDragLeave={() => {
                        if (dragOverId === stop.id) setDragOverId(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        void handleDropOnStop(stop.id);
                      }}
                      onDragEnd={() => {
                        setDraggedId(null);
                        setDragOverId(null);
                      }}
                      className={cn(
                        "rounded-2xl border bg-white/85 p-4 shadow-2xs backdrop-blur-md transition-all",
                        isSelected
                          ? "border-blue-500 ring-2 ring-blue-500/20"
                          : "border-slate-200/80 hover:border-slate-300",
                        dragOverId === stop.id && draggedId !== stop.id
                          ? "border-blue-500 bg-blue-50/40"
                          : ""
                      )}
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="flex min-w-0 items-start gap-3">
                          {data.canEdit ? (
                            <span
                              title="Drag to reorder stop"
                              className="mt-1 hidden cursor-grab text-slate-400 hover:text-slate-600 sm:inline-flex"
                              aria-hidden="true"
                            >
                              <GripVertical className="h-4 w-4" />
                            </span>
                          ) : null}

                          <button
                            type="button"
                            onClick={() => setSelectedStopId(stop.id)}
                            aria-label={`Select stop ${index + 1}: ${stop.name}`}
                            className={cn(
                              "flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full font-mono text-xs font-bold text-white transition-colors",
                              isSelected ? "bg-blue-600" : "bg-[var(--sidebar)]"
                            )}
                          >
                            {index + 1}
                          </button>

                          <div className="min-w-0 space-y-1">
                            <button
                              type="button"
                              onClick={() => setSelectedStopId(stop.id)}
                              className="cursor-pointer text-left text-sm font-semibold text-zinc-950 hover:text-blue-600 sm:text-base"
                            >
                              {stop.name}
                            </button>

                            {stop.address ? (
                              <p className="text-xs text-slate-500">{stop.address}</p>
                            ) : null}

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                              {arrivalLabel || departureLabel ? (
                                <span className="inline-flex items-center gap-1">
                                  <Calendar className="h-3 w-3 text-slate-400" aria-hidden="true" />
                                  <span>
                                    {arrivalLabel ?? "—"} → {departureLabel ?? "—"}
                                  </span>
                                </span>
                              ) : null}

                              {stop.latitude !== null && stop.longitude !== null ? (
                                <span className="font-mono text-[10px] text-slate-400">
                                  {stop.latitude.toFixed(4)}, {stop.longitude.toFixed(4)}
                                </span>
                              ) : (
                                <span className="text-[11px] text-amber-700">No coordinates</span>
                              )}
                            </div>

                            {stop.notes ? (
                              <p className="pt-1 text-xs leading-relaxed text-slate-600">
                                {stop.notes}
                              </p>
                            ) : null}
                          </div>
                        </div>

                        {data.canEdit ? (
                          <div className="flex shrink-0 flex-wrap items-center gap-1 self-end sm:self-start">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8"
                              aria-label={`Move ${stop.name} up`}
                              disabled={index === 0 || reordering}
                              onClick={() => void handleMoveByDelta(index, -1)}
                            >
                              <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8"
                              aria-label={`Move ${stop.name} down`}
                              disabled={index === data.stops.length - 1 || reordering}
                              onClick={() => void handleMoveByDelta(index, 1)}
                            >
                              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8"
                              aria-label={`Edit ${stop.name}`}
                              disabled={reordering}
                              onClick={() => openEditModal(stop)}
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 text-red-600 hover:bg-red-50 hover:text-red-700"
                              aria-label={`Delete ${stop.name}`}
                              disabled={reordering}
                              onClick={() => setDeleteTarget(stop)}
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    </div>

                    {nextStop ? (
                      <LegConnector
                        tripId={data.tripId}
                        leg={connectingLeg}
                        fromName={stop.name}
                        toName={nextStop.name}
                        canEdit={data.canEdit}
                        onInsertBetween={() => openAddModal({ afterStopId: stop.id })}
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Interactive Leaflet Map Panel */}
        <div
          className={cn(
            "min-w-0 lg:col-span-5",
            mobileView === "timeline" ? "hidden lg:block" : "block"
          )}
        >
          <div className="lg:sticky lg:top-24">
            <ItineraryMapPanel
              stops={data.stops}
              selectedStopId={selectedStopId}
              onSelectStop={(id) => setSelectedStopId(id)}
            />
          </div>
        </div>
      </div>

      <StopFormDialog
        key={`${editingStop?.id ?? "new"}-${insertAfterStopId ?? "end"}-${insertAtStart ? "start" : "append"}-${dialogOpen ? "open" : "closed"}`}
        open={dialogOpen}
        tripId={data.tripId}
        itineraryVersion={data.itineraryVersion}
        tripStartDate={data.startDate}
        tripEndDate={data.endDate}
        editingStop={editingStop}
        insertAfterStopId={insertAfterStopId}
        insertAtStart={insertAtStart}
        onSuccess={() => router.refresh()}
        onClose={() => setDialogOpen(false)}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title={deleteTarget ? `Delete "${deleteTarget.name}"?` : "Delete stop?"}
        description="Removing this stop updates the route sequence and automatically bridges neighboring stops with a clean transport leg."
        confirmLabel="Delete Stop"
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
