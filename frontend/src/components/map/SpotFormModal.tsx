import { useState } from 'react';
import { MapPin, Plus, X } from 'lucide-react';
import type { FishingSpot, Station } from '../../types/api';
import { COMMON_FISH_SPECIES, FISHING_METHODS, findNearestStation } from '../../services/constants';

interface SpotFormModalProps {
  initialLat: number;
  initialLng: number;
  editingSpot?: FishingSpot | null;
  stations: Station[];
  onSave: (spot: FishingSpot) => void;
  onClose: () => void;
}

export function SpotFormModal({
  initialLat,
  initialLng,
  editingSpot,
  stations,
  onSave,
  onClose,
}: SpotFormModalProps) {
  const lat = editingSpot ? editingSpot.lat : initialLat;
  const lng = editingSpot ? editingSpot.lng : initialLng;
  const nearest = findNearestStation(lat, lng, stations);

  const [name, setName] = useState(editingSpot?.name ?? '');
  const [methods, setMethods] = useState<string[]>(
    editingSpot?.methods?.length ? editingSpot.methods : ['岸钓']
  );
  const [fishSpecies, setFishSpecies] = useState<string[]>(
    editingSpot?.fishSpecies ?? ['黑鲷', '海鲈鱼']
  );
  const [customFishInput, setCustomFishInput] = useState('');
  const [notes, setNotes] = useState(editingSpot?.notes ?? '');
  const [error, setError] = useState<string | null>(null);

  const toggleMethod = (m: string) => {
    setMethods((prev) =>
      prev.includes(m) ? prev.filter((item) => item !== m) : [...prev, m]
    );
  };

  const toggleFish = (fish: string) => {
    setFishSpecies((prev) =>
      prev.includes(fish) ? prev.filter((item) => item !== fish) : [...prev, fish]
    );
  };

  const addCustomFish = () => {
    const trimmed = customFishInput.trim();
    if (!trimmed) return;
    if (!fishSpecies.includes(trimmed)) {
      setFishSpecies((prev) => [...prev, trimmed]);
    }
    setCustomFishInput('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('请输入钓点名称');
      return;
    }
    if (methods.length === 0) {
      setError('请至少选择一种钓法');
      return;
    }

    const nowIso = new Date().toISOString();
    const spot: FishingSpot = {
      id: editingSpot?.id ?? `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: trimmedName,
      stationId: nearest.station.id,
      lat,
      lng,
      terrain: editingSpot?.terrain || '自定义钓点',
      methods,
      fishSpecies,
      notes: notes.trim(),
      isPreset: false,
      createdAt: editingSpot?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };
    onSave(spot);
  };

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-end justify-center bg-slate-950/70 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="scrollbar-thin max-h-[90vh] w-full overflow-y-auto rounded-t-2xl border border-sky-400/30 bg-[#132946] p-5 shadow-[0_18px_48px_rgba(2,8,20,0.72)] sm:max-w-lg sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-sky-400/20 pb-3.5">
          <div>
            <h3 className="text-base font-extrabold text-white">
              {editingSpot ? '编辑自定义钓点' : '添加我的私人钓点'}
            </h3>
            <p className="mt-0.5 flex items-center gap-1 text-xs text-sky-300 tabular-nums">
              <MapPin className="h-3.5 w-3.5 text-[#FBBF24]" />
              {lat.toFixed(5)}, {lng.toFixed(5)} · 近 {nearest.station.name}站（约 {nearest.distanceKm} km）
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-sky-300 transition hover:bg-sky-500/20 hover:text-white"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {error && (
            <div className="rounded-xl border border-red-400/45 bg-red-500/20 px-3 py-2 text-xs font-semibold text-red-200">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-sky-200">
              钓点名称 <span className="text-[#F87171]">*</span>
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              placeholder="例如：岱山高亭东侧秘境礁角"
              maxLength={40}
              className="mt-1.5 w-full rounded-xl border border-sky-400/25 bg-[#0D1E36] px-3.5 py-2.5 text-sm text-white placeholder-slate-400 outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-500/30"
              autoFocus
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-sky-200">
              适用钓法（多选） <span className="text-[#F87171]">*</span>
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              {FISHING_METHODS.map((m) => {
                const selected = methods.includes(m);
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      toggleMethod(m);
                      setError(null);
                    }}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                      selected
                        ? 'border-sky-300 bg-gradient-to-r from-sky-500 to-cyan-500 text-white'
                        : 'border-sky-400/25 bg-[#0D1E36] text-slate-200 hover:border-sky-400/50 hover:text-white'
                    }`}
                  >
                    {m}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-sky-200">目标鱼种</label>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {COMMON_FISH_SPECIES.map((fish) => {
                const selected = fishSpecies.includes(fish);
                return (
                  <button
                    key={fish}
                    type="button"
                    onClick={() => toggleFish(fish)}
                    className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                      selected
                        ? 'border-emerald-400/50 bg-emerald-500/25 text-[#6EE7B7]'
                        : 'border-sky-400/20 bg-[#0D1E36] text-slate-200 hover:border-sky-400/50'
                    }`}
                  >
                    {fish}
                  </button>
                );
              })}
              {fishSpecies
                .filter((f) => !(COMMON_FISH_SPECIES as readonly string[]).includes(f))
                .map((customFish) => (
                  <button
                    key={customFish}
                    type="button"
                    onClick={() => toggleFish(customFish)}
                    className="inline-flex items-center gap-1 rounded-full border border-emerald-400/50 bg-emerald-500/25 px-2.5 py-1 text-xs font-semibold text-[#6EE7B7]"
                  >
                    {customFish}
                    <X className="h-3 w-3" />
                  </button>
                ))}
            </div>

            <div className="mt-2 flex gap-2">
              <input
                type="text"
                value={customFishInput}
                onChange={(e) => setCustomFishInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCustomFish();
                  }
                }}
                placeholder="输入其他鱼种后点击添加，如：大黄鱼"
                className="flex-1 rounded-xl border border-sky-400/25 bg-[#0D1E36] px-3 py-2 text-xs text-white placeholder-slate-400 outline-none focus:border-sky-400"
              />
              <button
                type="button"
                onClick={addCustomFish}
                className="inline-flex items-center gap-1 rounded-xl border border-sky-400/30 bg-sky-500/20 px-3 py-2 text-xs font-bold text-sky-200 hover:bg-sky-500/35 hover:text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                添加
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-sky-200">钓点备注（仅保存在本机）</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              placeholder="记录停车位置、水深、挂底情况、推荐风向或出鱼潮位…"
              className="mt-1.5 w-full rounded-xl border border-sky-400/25 bg-[#0D1E36] px-3.5 py-2 text-xs leading-relaxed text-white placeholder-slate-400 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-500/30"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-sky-400/20 pt-3.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-sky-400/25 bg-[#0D1E36] px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-sky-500/20 hover:text-white"
            >
              取消
            </button>
            <button
              type="submit"
              className="rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 px-5 py-2 text-xs font-bold text-white shadow-xs transition hover:brightness-110"
            >
              {editingSpot ? '保存修改' : '保存到本机地图'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
