import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/supabaseClient';

interface Announcement {
  id: string;
  title: string;
  body: string;
  emoji: string;
  endsAt: number;
}

interface AnnouncementBannerProps {
  onOpen?: () => void;
}

/** Home-screen strip announcing new / limited-time game modes. Renders nothing when there is no active announcement. */
export const AnnouncementBanner: React.FC<AnnouncementBannerProps> = ({ onOpen }) => {
  const [items, setItems] = useState<Announcement[]>([]);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await apiFetch('/api/announcements/active');
        const data = await res.json().catch(() => null);
        if (alive && data?.success && Array.isArray(data.announcements)) setItems(data.announcements);
      } catch {
        // Offline: just show nothing
      }
    };
    void load();
    const t = window.setInterval(load, 5 * 60 * 1000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, []);

  useEffect(() => {
    if (items.length < 2) return;
    const t = window.setInterval(() => setIndex(i => (i + 1) % items.length), 5000);
    return () => window.clearInterval(t);
  }, [items.length]);

  if (items.length === 0) return null;
  const a = items[index % items.length];
  const daysLeft = Math.max(0, Math.ceil((a.endsAt - Date.now()) / 86400000));

  return (
    <button
      type="button"
      data-testid="announcement-banner"
      onClick={onOpen}
      className="w-full text-right flex items-center gap-3 px-4 py-2.5 rounded-2xl border border-amber-300/40 bg-gradient-to-l from-amber-500/20 via-[#0a2233] to-[#0a2233] cursor-pointer"
    >
      <span className="text-2xl shrink-0">{a.emoji}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-black text-amber-200 truncate">{a.title}</span>
        <span className="block text-[11px] text-slate-300 leading-snug line-clamp-2">{a.body}</span>
      </span>
      <span className="shrink-0 px-2 py-1 rounded-full bg-amber-400/20 text-amber-200 text-[10px] font-black">
        {daysLeft <= 1 ? 'آخر يوم' : `باقي ${daysLeft} أيام`}
      </span>
    </button>
  );
};
