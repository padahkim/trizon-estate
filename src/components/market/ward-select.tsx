"use client";

import { useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import type { WardCode } from "@/types/market";
import { WARDS } from "@/lib/domain/wards";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";

export interface WardSelectProps {
  selectedWardCode: WardCode | null;
  onSelect: (wardCode: WardCode) => void;
  disabled?: boolean;
}

export function WardSelect({ selectedWardCode, onSelect, disabled = false }: WardSelectProps) {
  const [open, setOpen] = useState(false);
  const selected = selectedWardCode ? WARDS.find((w) => w.code === selectedWardCode) : null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-controls="ward-select-popover"
          aria-label="구 선택"
          disabled={disabled}
          className={cn(
            "inline-flex min-h-11 w-full min-w-[min(240px,100%)] max-w-[320px] flex-1 items-center justify-between gap-2 rounded-xl border border-input bg-secondary px-4 py-2 text-left text-sm font-[540] text-foreground transition-colors duration-150 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50",
          )}
        >
          <span className="min-w-0 leading-snug">
            {selected ? (
              <>
                {selected.nameKo}{" "}
                <span lang="ja" className="font-normal text-muted-foreground">
                  / {selected.nameJa}
                </span>
              </>
            ) : (
              "구 선택: 전체 지도"
            )}
          </span>
          <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent id="ward-select-popover" align="start">
        <Command>
          <CommandInput placeholder="구 이름 검색 (한국어 · 日本語)" />
          <CommandList>
            <CommandEmpty>일치하는 구가 없습니다</CommandEmpty>
            <CommandGroup>
              {WARDS.map((ward) => {
                const isSelected = ward.code === selectedWardCode;
                return (
                  <CommandItem
                    key={ward.code}
                    value={`${ward.nameKo} ${ward.nameJa}`}
                    onSelect={() => {
                      if (ward.code !== selectedWardCode) {
                        onSelect(ward.code);
                      }
                      setOpen(false);
                    }}
                  >
                    <span className="flex min-w-0 items-baseline gap-2">
                      <span className="font-[540] text-foreground">{ward.nameKo}</span>
                      <span lang="ja" className="text-[13px] text-muted-foreground">
                        {ward.nameJa}
                      </span>
                    </span>
                    {isSelected && <Check className="size-4 shrink-0 text-foreground" aria-hidden="true" />}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
