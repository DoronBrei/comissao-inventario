import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

export type SortDirection = 'asc' | 'desc';

export interface SortConfig<K extends string> {
  key: K;
  direction: SortDirection;
}

export function useTableSort<T, K extends string>(
  items: T[],
  accessors: Record<K, (item: T) => string | number | boolean | null | undefined>,
  defaultKey?: K,
  defaultDirection: SortDirection = 'asc',
) {
  const [sortConfig, setSortConfig] = useState<SortConfig<K> | null>(
    defaultKey ? { key: defaultKey, direction: defaultDirection } : null,
  );

  const toggleSort = (key: K) => {
    setSortConfig((prev) => {
      if (prev && prev.key === key) {
        return { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' };
      }
      return { key, direction: 'asc' };
    });
  };

  const sortedItems = useMemo(() => {
    if (!sortConfig) return items;
    const accessor = accessors[sortConfig.key];
    if (!accessor) return items;

    const factor = sortConfig.direction === 'asc' ? 1 : -1;
    return [...items].sort((a, b) => {
      const va = accessor(a);
      const vb = accessor(b);

      if (va === vb) return 0;
      if (va === null || va === undefined || va === '') return 1;
      if (vb === null || vb === undefined || vb === '') return -1;

      if (typeof va === 'number' && typeof vb === 'number') {
        return (va - vb) * factor;
      }

      if (typeof va === 'boolean' && typeof vb === 'boolean') {
        return (Number(va) - Number(vb)) * factor;
      }

      return String(va).localeCompare(String(vb), 'pt-BR', { numeric: true, sensitivity: 'base' }) * factor;
    });
  }, [items, sortConfig, accessors]);

  return { sortedItems, sortConfig, toggleSort };
}

interface SortableThProps<K extends string> {
  label: string;
  sortKey: K;
  sortConfig: SortConfig<K> | null;
  onSort: (key: K) => void;
  align?: 'left' | 'right';
  className?: string;
}

export function SortableTh<K extends string>({
  label,
  sortKey,
  sortConfig,
  onSort,
  align = 'left',
  className = '',
}: SortableThProps<K>) {
  const isActive = sortConfig?.key === sortKey;
  const direction = isActive ? sortConfig?.direction : null;

  return (
    <th className={`whitespace-nowrap select-none ${align === 'right' ? 'text-right' : 'text-left'} ${className}`}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`inline-flex items-center gap-1.5 font-semibold hover:text-[#006E3A] transition-colors cursor-pointer ${
          align === 'right' ? 'flex-row-reverse' : ''
        } ${isActive ? 'text-[#006E3A]' : 'text-slate-700'}`}
      >
        <span>{label}</span>
        {direction === 'asc' ? (
          <ArrowUp className="w-3.5 h-3.5 shrink-0" />
        ) : direction === 'desc' ? (
          <ArrowDown className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <ArrowUpDown className="w-3 h-3 text-slate-400 shrink-0" />
        )}
      </button>
    </th>
  );
}
