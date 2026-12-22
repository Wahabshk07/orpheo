import { ArrowUpRight, LockKeyhole, Radio, Users } from "lucide-react";
import type { Room } from "@/lib/rooms-api";
type Props = { room: Room; busy: boolean; onJoin: (id: string) => void };
export function RoomCard({ room, busy, onJoin }: Props) {
  const full = room.memberCount >= room.capacity;
  return (
    <article className="jr-panel group flex flex-col p-4 transition hover:-translate-y-1 hover:border-white/25">
      <div className="jr-room-art flex aspect-[1.75] items-end justify-between rounded-[13px] p-4">
        <span className="jr-display text-5xl text-white/90">{room.name.slice(0, 1).toUpperCase()}</span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/25 px-2.5 py-1.5 text-[9px] font-bold tracking-[.13em] text-white/75">
          {room.visibility === "PRIVATE" ? <LockKeyhole size={11} /> : <Radio size={11} />}{room.visibility}
        </span>
      </div>
      <div className="flex-1 px-1 pt-4">
        <h2 className="break-words text-[15px] font-semibold tracking-tight">{room.name}</h2>
        <p className="mt-2 line-clamp-2 min-h-10 break-words text-[12px] leading-5 text-muted-foreground">{room.description || "A room for good music and good company."}</p>
      </div>
      <div className="mt-4 flex items-center justify-between border-t border-border px-1 pt-3 text-[10px] text-muted-foreground">
        <span className="truncate pr-2">Hosted by {room.host.displayName || "Orpheo member"}</span>
        <span className="inline-flex shrink-0 items-center gap-1.5"><Users size={12} />{room.memberCount}/{room.capacity}</span>
      </div>
      <button type="button" disabled={busy || full} onClick={() => onJoin(room.id)} className="jr-button-secondary mt-4 w-full !min-h-10 !rounded-[10px] !text-xs disabled:opacity-40">
        {full ? "Room is full" : busy ? "Joining…" : "Join room"}<ArrowUpRight size={14} />
      </button>
    </article>
  );
}
