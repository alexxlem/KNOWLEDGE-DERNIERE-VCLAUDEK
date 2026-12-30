import { useState, type FormEvent } from 'react';
import { Plus, Sparkles } from 'lucide-react';
import type { LocalMemoryType } from '../lib/localMemories.ts';

interface TeachMemoryFormProps {
  linkedNodeTitle?: string | null;
  compact?: boolean;
  onAdd: (payload: { type: LocalMemoryType; text: string }) => void;
}

const MEMORY_TYPE_OPTIONS: Array<{ id: LocalMemoryType; label: string }> = [
  { id: 'fact', label: 'Fait' },
  { id: 'note', label: 'Note' },
  { id: 'project', label: 'Projet' },
];

export function TeachMemoryForm({ linkedNodeTitle, compact = false, onAdd }: TeachMemoryFormProps) {
  const [memType, setMemType] = useState<LocalMemoryType>('note');
  const [text, setText] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean) return;
    onAdd({ type: memType, text: clean });
    setText('');
  };

  return (
    <form
      onSubmit={handleSubmit}
      className={`rounded-[2px] border border-[#2a2a2a] bg-black ${compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2.5'}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#e5e5e5]">
          <Sparkles className="h-3 w-3 text-[#737373]" />
          <span>Ajouter une mémoire</span>
        </span>
        {linkedNodeTitle && (
          <span className="max-w-[120px] truncate text-[9.5px] text-[#737373]" title={`Lié à ${linkedNodeTitle}`}>
            ↳ {linkedNodeTitle}
          </span>
        )}
      </div>

      <div className="grid grid-cols-3 gap-1" role="group" aria-label="Type de mémoire">
        {MEMORY_TYPE_OPTIONS.map((opt) => {
          const active = memType === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={active}
              onClick={() => setMemType(opt.id)}
              className={`rounded-[2px] border px-1.5 py-1 text-[10px] transition-colors ${
                active
                  ? 'border-white bg-[#141414] text-white'
                  : 'border-[#2a2a2a] bg-black text-[#737373] hover:text-[#e5e5e5]'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-1.5">
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Saisir un fait, une note…"
          aria-label="Contenu de la mémoire"
          className="min-w-0 flex-1 rounded-[2px] border border-[#333] bg-black px-2 py-1 text-[10.5px] text-[#e5e5e5] placeholder:text-[#525252] outline-none focus:border-[#737373]"
        />
        <button
          type="submit"
          disabled={!text.trim()}
          className="inline-flex h-[26px] shrink-0 items-center gap-1 rounded-[2px] border border-white bg-black px-2 text-[10px] font-medium text-white hover:bg-[#141414] disabled:border-[#2a2a2a] disabled:text-[#525252]"
        >
          <Plus className="h-3 w-3" />
          <span>Ajouter</span>
        </button>
      </div>
    </form>
  );
}
