import { useEffect, useState } from "react";
import { cafe24 } from "../../lib/cafe24Client";
import type { PracticeRoom } from "./components/PracticeRoomList";

export function usePracticeRooms(activeCategory: string | null, refreshTrigger: number) {
  const [rooms, setRooms] = useState<PracticeRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    setLoadFailed(false);
    if (!activeCategory) {
      setRooms([]);
      setLoading(false);
      return;
    }
    let cancelled = false;

    const fetchRooms = async () => {
      setRooms([]);
      setLoading(true);
      try {
        const { data, error } = await cafe24
          .from("venues")
          .select("*")
          .eq("category", activeCategory)
          .eq("is_active", true)
          .order("display_order", { ascending: true });

        if (error) throw error;
        if (cancelled) return;

        setRooms((data ?? []).map((room) => ({
          ...room,
          images: typeof room.images === "string"
            ? (() => {
                try { return JSON.parse(room.images); } catch { return []; }
              })()
            : (room.images ?? []),
        })) as PracticeRoom[]);
      } catch (error) {
        console.error("Failed to load practice rooms:", error);
        if (!cancelled) setLoadFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void fetchRooms();
    return () => { cancelled = true; };
  }, [activeCategory, refreshTrigger]);

  return { rooms, loading, loadFailed };
}
