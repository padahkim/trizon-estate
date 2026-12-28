"use client";

import { useId, useState, type ReactNode } from "react";
import { KIND_LABELS, KINDS, LAYOUT_GROUPS, LAYOUT_LABELS, type RentalFilters } from "@/lib/rental/contract";
import { cn } from "@/lib/utils";

const field = "min-h-11 w-full min-w-0 rounded-xl border border-input bg-secondary px-3 text-sm text-foreground tabular-nums placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** Keeps what is being typed; only complete non-negative numbers reach the filter. */
function NumberInput({ label, value, scale = 1, placeholder, resetKey = 0, onChange }: {
  label: string; value: number | null; scale?: number; placeholder: string; resetKey?: number; onChange: (value: number | null) => void;
}) {
  const shown = value === null ? "" : String(value / scale);
  const [draft, setDraft] = useState({ text: shown, value, resetKey });
  const text = draft.value === value && draft.resetKey === resetKey ? draft.text : shown;
  const invalid = text.trim() !== "" && !/^\d{1,4}(\.\d{0,2})?$/.test(text.trim());
  return (
    <input
      type="text" inputMode="decimal" autoComplete="off" aria-label={label} aria-invalid={invalid || undefined}
      placeholder={placeholder} value={text}
      className={cn(field, invalid && "border-destructive")}
      onChange={(event) => {
        const raw = event.target.value, trimmed = raw.trim();
        const next = trimmed === "" ? null : /^\d{1,4}(\.\d{0,2})?$/.test(trimmed) ? Math.round(Number(trimmed) * scale * 100) / 100 : value;
        setDraft({ text: raw, value: next, resetKey });
        if (next !== value) onChange(next);
      }}
      onBlur={() => {
        if (invalid) setDraft({ text: shown, value, resetKey });
      }}
    />
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="min-w-0">
      <p id={id} className="mb-1.5 text-[13px] text-muted-foreground">{label}</p>
      <div className="flex min-w-0 flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

function Range({ children }: { children: [ReactNode, ReactNode] }) {
  return (
    <div className="grid w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
      {children[0]}<span aria-hidden="true" className="text-muted-foreground">~</span>{children[1]}
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button" aria-pressed={active} onClick={onClick}
      className={cn(
        "min-h-11 rounded-full border px-4 text-sm font-[540] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        active ? "border-primary bg-primary text-primary-foreground" : "border-input bg-background text-foreground hover:bg-accent",
      )}
    >
      {children}
    </button>
  );
}

const toggle = <T,>(items: readonly T[], item: T, order: readonly T[]) => order.filter((value) => value === item ? !items.includes(item) : items.includes(value));

export function RentalFilterForm({ filters, onChange, resetKey = 0 }: { filters: RentalFilters; onChange: (filters: RentalFilters) => void; resetKey?: number }) {
  const set = (change: Partial<RentalFilters>) => onChange({ ...filters, ...change });
  const more = [filters.kinds.length > 0, filters.maxAge !== null, filters.minFloor !== null, filters.noDeposit, filters.noKeyMoney].filter(Boolean).length;
  return (
    <form className="flex min-w-0 flex-col gap-4" aria-label="매물 조건" onSubmit={(event) => event.preventDefault()}>
      <input
        type="search" aria-label="역, 건물, 주소 검색" placeholder="역 · 건물 · 주소 (예: 東新宿)" maxLength={60} autoComplete="off"
        value={filters.text} onChange={(event) => set({ text: event.target.value })} className={field}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.6fr)]">
        <Group label="월 합계 · 관리비 포함 (만 엔)">
          <Range>
            <NumberInput label="월 합계 최소, 만 엔" placeholder="최소" scale={10_000} value={filters.minTotal} resetKey={resetKey} onChange={(minTotal) => set({ minTotal })} />
            <NumberInput label="월 합계 최대, 만 엔" placeholder="최대" scale={10_000} value={filters.maxTotal} resetKey={resetKey} onChange={(maxTotal) => set({ maxTotal })} />
          </Range>
        </Group>
        <Group label="면적 (㎡)">
          <Range>
            <NumberInput label="면적 최소, 제곱미터" placeholder="최소" value={filters.minArea} resetKey={resetKey} onChange={(minArea) => set({ minArea })} />
            <NumberInput label="면적 최대, 제곱미터" placeholder="최대" value={filters.maxArea} resetKey={resetKey} onChange={(maxArea) => set({ maxArea })} />
          </Range>
        </Group>
        <Group label="역까지 도보 (분)">
          <NumberInput label="역까지 도보 최대, 분" placeholder="이내" value={filters.maxWalk} resetKey={resetKey} onChange={(maxWalk) => set({ maxWalk })} />
        </Group>
      </div>
      <Group label="방 구조">
        {LAYOUT_GROUPS.map((layout) => (
          <Chip key={layout} active={filters.layouts.includes(layout)} onClick={() => set({ layouts: toggle(filters.layouts, layout, LAYOUT_GROUPS) })}>
            {LAYOUT_LABELS[layout]}
          </Chip>
        ))}
      </Group>
      <details className="min-w-0">
        <summary className="flex min-h-11 w-fit cursor-pointer items-center rounded-full px-1 text-sm text-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
          조건 더 보기{more > 0 && ` · ${more}개 적용`}
        </summary>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Group label="건물 종류">
            {KINDS.map((kind) => (
              <Chip key={kind} active={filters.kinds.includes(kind)} onClick={() => set({ kinds: toggle(filters.kinds, kind, KINDS) })}>{KIND_LABELS[kind]}</Chip>
            ))}
          </Group>
          <Group label="초기비용">
            <Chip active={filters.noDeposit} onClick={() => set({ noDeposit: !filters.noDeposit })}>시키킹 없음</Chip>
            <Chip active={filters.noKeyMoney} onClick={() => set({ noKeyMoney: !filters.noKeyMoney })}>레이킹 없음</Chip>
          </Group>
          <Group label="건축 연수 (년 이내)">
            <NumberInput label="건축 연수 최대, 년" placeholder="예: 20" value={filters.maxAge} resetKey={resetKey} onChange={(maxAge) => set({ maxAge })} />
          </Group>
          <Group label="층 (이상)">
            <NumberInput label="층 최소" placeholder="예: 2" value={filters.minFloor} resetKey={resetKey} onChange={(minFloor) => set({ minFloor })} />
          </Group>
        </div>
      </details>
    </form>
  );
}
