import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { ArrowUpDown, BarChart3, Check, Copy } from 'lucide-react';

export type SupportedChartType =
  | 'line'
  | 'multi-line'
  | 'area'
  | 'bar'
  | 'horizontal-bar'
  | 'stacked-bar'
  | 'pie'
  | 'donut'
  | 'radar'
  | 'scatter'
  | 'composed';

interface SeriesSpec {
  key: string;
  label: string;
  color: string;
  asLine?: boolean;
}

interface NormalizedChartSpec {
  type: SupportedChartType;
  title: string;
  subtitle?: string;
  xKey: string;
  yKey?: string;
  data: Array<Record<string, string | number>>;
  series: SeriesSpec[];
  unit?: string;
}

const DEFAULT_PALETTE = [
  '#8B5CF6',
  '#22C55E',
  '#3B82F6',
  '#F59E0B',
  '#EC4899',
  '#06B6D4',
  '#A78BFA',
  '#F97316',
];

const KNOWN_CHART_TYPES = new Set([
  'line',
  'multi-line',
  'multiline',
  'line-chart',
  'area',
  'area-chart',
  'bar',
  'bar-chart',
  'column',
  'column-chart',
  'horizontal-bar',
  'hbar',
  'horizontalbar',
  'stacked-bar',
  'stackedbar',
  'stacked',
  'pie',
  'pie-chart',
  'donut',
  'doughnut',
  'donut-chart',
  'radar',
  'spider',
  'scatter',
  'xy',
  'bubble',
  'composed',
  'combo',
  'mixed',
  'çizgi',
  'cizgi',
  'alan',
  'sütun',
  'sutun',
  'yatay',
  'yığılmış',
  'yigilmis',
  'daire',
  'pasta',
  'halka',
  'dağılım',
  'dagilim',
  'karma',
]);

function normalizeChartType(raw?: unknown): SupportedChartType {
  const s = String(raw || 'bar').toLowerCase().trim().replace(/[\s_]+/g, '-');
  if (s === 'multi-line' || s === 'multiline') return 'multi-line';
  if (s === 'line' || s === 'line-chart' || s === 'çizgi' || s === 'cizgi') return 'line';
  if (s === 'area' || s === 'area-chart' || s === 'alan') return 'area';
  if (s === 'horizontal-bar' || s === 'hbar' || s === 'horizontalbar' || s === 'yatay') return 'horizontal-bar';
  if (s === 'stacked-bar' || s === 'stackedbar' || s === 'stacked' || s === 'yığılmış' || s === 'yigilmis') return 'stacked-bar';
  if (s === 'pie' || s === 'pie-chart' || s === 'daire' || s === 'pasta') return 'pie';
  if (s === 'donut' || s === 'doughnut' || s === 'donut-chart' || s === 'halka') return 'donut';
  if (s === 'radar' || s === 'spider') return 'radar';
  if (s === 'scatter' || s === 'xy' || s === 'bubble' || s === 'dağılım' || s === 'dagilim') return 'scatter';
  if (s === 'composed' || s === 'combo' || s === 'mixed' || s === 'karma') return 'composed';
  return 'bar';
}

/**
 * Strictly checks whether a JSON string represents chart/visualization data
 * so raw ```json blocks and accidental .json writes render as real charts
 * without hijacking config files like package.json or tsconfig.json.
 */
export function isChartJsonPayload(rawJson: string): boolean {
  try {
    const trimmed = rawJson.trim();
    if (!trimmed.startsWith('{')) return false;
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;

    // Chart.js style: { labels: [...], datasets: [...] } or { labels: [...], values/data: [...] }
    if (Array.isArray(parsed.labels) && parsed.labels.length > 0) {
      if (Array.isArray(parsed.datasets) && parsed.datasets.length > 0) return true;
      if (Array.isArray(parsed.values) && parsed.values.length > 0 && parsed.values.every((v) => Number.isFinite(Number(v)))) {
        return true;
      }
      if (
        Array.isArray(parsed.data) &&
        parsed.data.length > 0 &&
        parsed.data.every((v) => typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))))
      ) {
        return true;
      }
    }

    if (!Array.isArray(parsed.data) || parsed.data.length === 0) return false;
    const firstRow = parsed.data[0];
    if (!firstRow || typeof firstRow !== 'object' || Array.isArray(firstRow)) return false;

    const rawType = typeof parsed.type === 'string' ? parsed.type.toLowerCase().trim().replace(/[\s_]+/g, '-') : '';
    const hasChartType = rawType !== '' && KNOWN_CHART_TYPES.has(rawType);
    const hasSeries = Array.isArray(parsed.series) && parsed.series.length > 0;
    const hasXKey = typeof parsed.xKey === 'string' || typeof parsed.nameKey === 'string';

    return hasChartType || hasSeries || hasXKey;
  } catch {
    return false;
  }
}

/**
 * Fast heuristic for unclosed streaming ```json fences so we show the chart
 * loading state instead of flashing raw JSON while tokens arrive.
 */
export function looksLikeStreamingChartJson(partialJson: string): boolean {
  const s = partialJson.trim();
  if (!s.startsWith('{')) return false;
  if (/"datasets"\s*:|"xKey"\s*:|"nameKey"\s*:|"series"\s*:/.test(s)) return true;
  const typeMatch = s.match(/"type"\s*:\s*"([^"]+)"/i);
  if (typeMatch) {
    const t = typeMatch[1].toLowerCase().trim().replace(/[\s_]+/g, '-');
    if (KNOWN_CHART_TYPES.has(t)) return true;
  }
  return false;
}

function parseChartSpec(rawJson: string): NormalizedChartSpec | null {
  try {
    const trimmed = rawJson.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
    const parsed = JSON.parse(trimmed) as Record<string, unknown> | Array<Record<string, unknown>>;

    if (Array.isArray(parsed)) {
      if (parsed.length === 0) return null;
      const keys = Object.keys(parsed[0] || {});
      const xKey = keys.find((k) => typeof parsed[0][k] === 'string') || keys[0] || 'label';
      const numericKeys = keys.filter((k) => k !== xKey && typeof parsed[0][k] === 'number');
      const series = (numericKeys.length > 0 ? numericKeys : [keys[1] || 'value']).map((k, idx) => ({
        key: k,
        label: k,
        color: DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length],
      }));
      return {
        type: series.length > 1 ? 'multi-line' : 'bar',
        title: 'Veri Analizi Grafiği',
        xKey,
        data: parsed as Array<Record<string, string | number>>,
        series,
      };
    }

    const type = normalizeChartType(parsed.type);
    const title = String(parsed.title || 'Veri Analizi Grafiği');
    const subtitle = parsed.subtitle ? String(parsed.subtitle) : undefined;
    const unit = parsed.unit ? String(parsed.unit) : undefined;

    // Support Chart.js style { labels: [...], datasets: [{ label, data: [...] }] }
    if (Array.isArray(parsed.labels) && Array.isArray(parsed.datasets)) {
      const labels = parsed.labels.map(String);
      const datasets = parsed.datasets as Array<{
        label?: string;
        data?: unknown[];
        color?: string;
        type?: string;
      }>;
      const data = labels.map((lbl, idx) => {
        const row: Record<string, string | number> = { name: lbl };
        datasets.forEach((ds, dIdx) => {
          const key = ds.label || `Seri ${dIdx + 1}`;
          const val = Number(ds.data?.[idx] ?? 0);
          row[key] = Number.isFinite(val) ? val : 0;
        });
        return row;
      });
      const series: SeriesSpec[] = datasets.map((ds, dIdx) => ({
        key: ds.label || `Seri ${dIdx + 1}`,
        label: ds.label || `Seri ${dIdx + 1}`,
        color: ds.color || DEFAULT_PALETTE[dIdx % DEFAULT_PALETTE.length],
        asLine: ds.type === 'line',
      }));
      return { type, title, subtitle, xKey: 'name', data, series, unit };
    }

    // Support simple { labels: [...], values: [...] } or { labels: [...], data: [1,2,3] }
    if (
      Array.isArray(parsed.labels) &&
      parsed.labels.length > 0 &&
      (Array.isArray(parsed.values) ||
        (Array.isArray(parsed.data) && parsed.data.every((v) => typeof v !== 'object')))
    ) {
      const labels = parsed.labels.map(String);
      const nums = (Array.isArray(parsed.values) ? parsed.values : (parsed.data as unknown[])) || [];
      const data = labels.map((lbl, idx) => ({
        name: lbl,
        value: Number.isFinite(Number(nums[idx])) ? Number(nums[idx]) : 0,
      }));
      const series: SeriesSpec[] = [
        {
          key: 'value',
          label: typeof parsed.seriesLabel === 'string' ? parsed.seriesLabel : 'Değer',
          color: DEFAULT_PALETTE[0],
        },
      ];
      return { type, title, subtitle, xKey: 'name', data, series, unit };
    }

    const rawData = Array.isArray(parsed.data) ? (parsed.data as Array<Record<string, unknown>>) : [];
    if (rawData.length === 0) return null;

    const firstRow = rawData[0] || {};
    const allKeys = Object.keys(firstRow);
    const xKey =
      typeof parsed.xKey === 'string' && parsed.xKey in firstRow
        ? parsed.xKey
        : typeof parsed.nameKey === 'string' && parsed.nameKey in firstRow
          ? parsed.nameKey
          : allKeys.find((k) => ['name', 'label', 'category', 'date', 'month', 'day', 'x'].includes(k.toLowerCase())) ||
            allKeys.find((k) => typeof firstRow[k] === 'string') ||
            allKeys[0] ||
            'name';

    const yKey =
      typeof parsed.yKey === 'string' && parsed.yKey in firstRow
        ? parsed.yKey
        : allKeys.find((k) => k === 'y' && k !== xKey);

    let series: SeriesSpec[] = [];
    if (Array.isArray(parsed.series) && parsed.series.length > 0) {
      series = (parsed.series as Array<Record<string, unknown>>).map((s, idx) => ({
        key: String(s.key || s.dataKey || s.name || `seri_${idx}`),
        label: String(s.label || s.name || s.key || `Seri ${idx + 1}`),
        color: typeof s.color === 'string' ? s.color : DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length],
        asLine: s.type === 'line' || s.asLine === true,
      }));
    } else if (Array.isArray(parsed.colors) && allKeys.length > 1) {
      const numericKeys = allKeys.filter(
        (k) => k !== xKey && (typeof firstRow[k] === 'number' || !Number.isNaN(Number(firstRow[k])))
      );
      series = numericKeys.map((k, idx) => ({
        key: k,
        label: k,
        color: String((parsed.colors as unknown[])[idx] || DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length]),
      }));
    } else {
      const numericKeys = allKeys.filter(
        (k) => k !== xKey && (typeof firstRow[k] === 'number' || !Number.isNaN(Number(firstRow[k])))
      );
      series = (numericKeys.length > 0 ? numericKeys : [allKeys[1] || 'value']).map((k, idx) => ({
        key: k,
        label: k === 'value' ? 'Değer' : k,
        color: DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length],
        asLine: type === 'composed' && idx === numericKeys.length - 1 && numericKeys.length > 1,
      }));
    }

    const normalizedData = rawData.map((row) => {
      const out: Record<string, string | number> = {};
      for (const [k, v] of Object.entries(row)) {
        if (k === xKey && type !== 'scatter') {
          out[k] = String(v ?? '');
        } else {
          const n = Number(v);
          out[k] = Number.isFinite(n) && v !== '' && v !== null ? n : String(v ?? '');
        }
      }
      return out;
    });

    return {
      type,
      title,
      subtitle,
      xKey,
      yKey,
      data: normalizedData,
      series,
      unit,
    };
  } catch {
    return null;
  }
}

function escapeCsvCell(val: string | number): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function copyText(text: string): void {
  try {
    void navigator.clipboard?.writeText(text);
  } catch {
    // ignore clipboard failures
  }
}

/**
 * Reusable dark, horizontally scrollable, sortable, CSV-copyable Markdown table.
 */
export const SortableMarkdownTable: React.FC<{
  headers: string[];
  rows: Array<Array<string | number>>;
  caption?: string;
}> = ({ headers, rows, caption }) => {
  const [sortCol, setSortCol] = useState<number | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [copiedCsv, setCopiedCsv] = useState(false);

  const sortedRows = useMemo(() => {
    if (sortCol === null) return rows;
    return [...rows].sort((a, b) => {
      const av = a[sortCol] ?? '';
      const bv = b[sortCol] ?? '';
      const an = Number(String(av).replace(/[^\d.-]/g, ''));
      const bn = Number(String(bv).replace(/[^\d.-]/g, ''));
      const bothNumeric =
        String(av).trim() !== '' &&
        String(bv).trim() !== '' &&
        Number.isFinite(an) &&
        Number.isFinite(bn);
      const cmp = bothNumeric
        ? an - bn
        : String(av).localeCompare(String(bv), 'tr', { numeric: true });
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [rows, sortCol, sortDir]);

  const handleSort = (idx: number) => {
    if (sortCol === idx) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(idx);
      setSortDir('asc');
    }
  };

  const handleCopyCsv = () => {
    const csvLines = [
      headers.map(escapeCsvCell).join(','),
      ...sortedRows.map((r) => r.map(escapeCsvCell).join(',')),
    ];
    copyText(csvLines.join('\n'));
    setCopiedCsv(true);
    setTimeout(() => setCopiedCsv(false), 1600);
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-[12px] border border-[#222226] bg-[#111113]">
      <div className="flex items-center justify-between gap-2 border-b border-[#222226] px-3 py-1.5 text-[11px] text-[#71717A]">
        <span className="truncate font-mono">{caption || `${rows.length} satır · Sıralanabilir tablo`}</span>
        <button
          type="button"
          onClick={handleCopyCsv}
          className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[#A1A1AA] hover:bg-white/[0.06] hover:text-[#E4E4E7] transition-colors shrink-0"
        >
          {copiedCsv ? <Check className="h-3 w-3 text-[#22C55E]" /> : <Copy className="h-3 w-3" />}
          <span>{copiedCsv ? 'CSV kopyalandı' : 'CSV kopyala'}</span>
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-[12.5px]">
          <thead>
            <tr className="border-b border-[#222226] bg-[#141417]">
              {headers.map((h, idx) => (
                <th key={idx} className="px-3 py-2 font-medium text-[#A1A1AA] whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort(idx)}
                    className="inline-flex items-center gap-1 hover:text-[#E4E4E7] transition-colors"
                  >
                    <span>{h}</span>
                    <ArrowUpDown
                      className={`h-3 w-3 ${
                        sortCol === idx ? 'text-[#8B5CF6]' : 'text-[#52525B]'
                      }`}
                    />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#222226]/70">
            {sortedRows.map((row, rIdx) => (
              <tr key={rIdx} className="hover:bg-white/[0.025] transition-colors">
                {row.map((cell, cIdx) => (
                  <td
                    key={cIdx}
                    className="px-3 py-2 text-[#E4E4E7] whitespace-nowrap font-mono text-[12px] tabular-nums"
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

const CustomDarkTooltip: React.FC<{
  active?: boolean;
  payload?: Array<{ name?: string; value?: number | string; color?: string }>;
  label?: string | number;
  unit?: string;
}> = ({ active, payload, label, unit }) => {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-[10px] border border-[#27272A] bg-[#111113]/95 px-3 py-2 shadow-2xl backdrop-blur-sm">
      {label !== undefined && label !== '' && (
        <div className="mb-1 text-[11px] font-medium text-[#A1A1AA]">{label}</div>
      )}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4 text-[12px] font-mono tabular-nums">
            <span className="flex items-center gap-1.5 text-[#E4E4E7]">
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: entry.color || '#8B5CF6' }}
              />
              <span>{entry.name}</span>
            </span>
            <span className="font-semibold text-white">
              {typeof entry.value === 'number' ? entry.value.toLocaleString('tr-TR') : entry.value}
              {unit ? ` ${unit}` : ''}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

/**
 * Compact chart card showing only the short title and the single chart drawn by the model.
 */
export const UniversalChartCard: React.FC<{
  rawJson: string;
  isStreaming?: boolean;
}> = ({ rawJson, isStreaming = false }) => {
  const spec = useMemo(() => parseChartSpec(rawJson), [rawJson]);

  if (!spec) {
    if (isStreaming) {
      return (
        <div className="my-2.5 flex items-center gap-2 rounded-[12px] border border-[#222226] bg-[#111113] p-3 text-[12px]">
          <BarChart3 className="h-3.5 w-3.5 text-[#8B5CF6] animate-pulse shrink-0" />
          <span className="shimmer-thinking">Grafik hazırlanıyor...</span>
        </div>
      );
    }
    return (
      <pre className="my-2 overflow-x-auto rounded-[12px] border border-[#222226] bg-[#111113] p-3 font-mono text-[12px] text-[#A1A1AA]">
        {rawJson}
      </pre>
    );
  }

  const activeType = spec.type;
  const primarySeries = spec.series[0];
  const pieTotal = spec.data.reduce((acc, row) => acc + (Number(row[primarySeries.key]) || 0), 0);

  const renderChart = () => {
    const commonAxis = {
      stroke: '#52525B',
      tick: { fill: '#71717A', fontSize: 10 },
      tickLine: false,
      axisLine: { stroke: '#222226' },
    };

    if (activeType === 'line' || activeType === 'multi-line') {
      return (
        <LineChart data={spec.data} margin={{ top: 6, right: 10, left: -14, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#1E1E22" />
          <XAxis dataKey={spec.xKey} {...commonAxis} />
          <YAxis {...commonAxis} />
          <Tooltip content={<CustomDarkTooltip unit={spec.unit} />} />
          {spec.series.length > 1 && <Legend wrapperStyle={{ fontSize: 10.5, color: '#A1A1AA' }} />}
          {spec.series.map((s) => (
            <Line
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stroke={s.color}
              strokeWidth={2}
              dot={{ r: 2.5, fill: s.color, strokeWidth: 0 }}
              activeDot={{ r: 4 }}
            />
          ))}
        </LineChart>
      );
    }

    if (activeType === 'area') {
      return (
        <AreaChart data={spec.data} margin={{ top: 6, right: 10, left: -14, bottom: 0 }}>
          <defs>
            {spec.series.map((s) => (
              <linearGradient key={`g_${s.key}`} id={`grad_${s.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={s.color} stopOpacity={0.35} />
                <stop offset="95%" stopColor={s.color} stopOpacity={0.02} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#1E1E22" />
          <XAxis dataKey={spec.xKey} {...commonAxis} />
          <YAxis {...commonAxis} />
          <Tooltip content={<CustomDarkTooltip unit={spec.unit} />} />
          {spec.series.length > 1 && <Legend wrapperStyle={{ fontSize: 10.5, color: '#A1A1AA' }} />}
          {spec.series.map((s) => (
            <Area
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stroke={s.color}
              strokeWidth={2}
              fill={`url(#grad_${s.key})`}
            />
          ))}
        </AreaChart>
      );
    }

    if (activeType === 'horizontal-bar') {
      return (
        <BarChart data={spec.data} layout="vertical" margin={{ top: 4, right: 12, left: 6, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#1E1E22" />
          <XAxis type="number" {...commonAxis} />
          <YAxis type="category" dataKey={spec.xKey} width={78} {...commonAxis} />
          <Tooltip content={<CustomDarkTooltip unit={spec.unit} />} />
          {spec.series.length > 1 && <Legend wrapperStyle={{ fontSize: 10.5, color: '#A1A1AA' }} />}
          {spec.series.map((s) => (
            <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={[0, 4, 4, 0]} />
          ))}
        </BarChart>
      );
    }

    if (activeType === 'stacked-bar') {
      return (
        <BarChart data={spec.data} margin={{ top: 6, right: 10, left: -14, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#1E1E22" />
          <XAxis dataKey={spec.xKey} {...commonAxis} />
          <YAxis {...commonAxis} />
          <Tooltip content={<CustomDarkTooltip unit={spec.unit} />} />
          {spec.series.length > 1 && <Legend wrapperStyle={{ fontSize: 10.5, color: '#A1A1AA' }} />}
          {spec.series.map((s, idx) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              stackId="stack"
              fill={s.color}
              radius={idx === spec.series.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
            />
          ))}
        </BarChart>
      );
    }

    if (activeType === 'pie' || activeType === 'donut') {
      const isDonut = activeType === 'donut';
      return (
        <PieChart>
          <Tooltip content={<CustomDarkTooltip unit={spec.unit} />} />
          <Legend wrapperStyle={{ fontSize: 10.5, color: '#A1A1AA' }} />
          <Pie
            data={spec.data}
            dataKey={primarySeries.key}
            nameKey={spec.xKey}
            cx="50%"
            cy="46%"
            innerRadius={isDonut ? 38 : 0}
            outerRadius={62}
            paddingAngle={isDonut ? 2 : 1}
            stroke="#111113"
            strokeWidth={2}
          >
            {spec.data.map((_, idx) => (
              <Cell key={idx} fill={DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length]} />
            ))}
          </Pie>
          {isDonut && (
            <text
              x="50%"
              y="43%"
              textAnchor="middle"
              dominantBaseline="middle"
              fill="#E4E4E7"
              fontSize="13"
              fontWeight="600"
              fontFamily="JetBrains Mono, monospace"
            >
              {pieTotal.toLocaleString('tr-TR')}
            </text>
          )}
          {isDonut && (
            <text
              x="50%"
              y="52%"
              textAnchor="middle"
              dominantBaseline="middle"
              fill="#71717A"
              fontSize="9"
            >
              Toplam
            </text>
          )}
        </PieChart>
      );
    }

    if (activeType === 'radar') {
      return (
        <RadarChart data={spec.data} outerRadius="68%">
          <PolarGrid stroke="#27272A" />
          <PolarAngleAxis dataKey={spec.xKey} tick={{ fill: '#A1A1AA', fontSize: 10 }} />
          <PolarRadiusAxis tick={{ fill: '#71717A', fontSize: 9 }} axisLine={false} />
          <Tooltip content={<CustomDarkTooltip unit={spec.unit} />} />
          {spec.series.length > 1 && <Legend wrapperStyle={{ fontSize: 10.5, color: '#A1A1AA' }} />}
          {spec.series.map((s) => (
            <Radar
              key={s.key}
              name={s.label}
              dataKey={s.key}
              stroke={s.color}
              fill={s.color}
              fillOpacity={0.25}
              strokeWidth={1.8}
            />
          ))}
        </RadarChart>
      );
    }

    if (activeType === 'scatter') {
      const yField = spec.yKey || spec.series[0]?.key || 'y';
      const xField = spec.xKey;
      return (
        <ScatterChart margin={{ top: 6, right: 10, left: -14, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#1E1E22" />
          <XAxis type="number" dataKey={xField} name={xField} {...commonAxis} />
          <YAxis type="number" dataKey={yField} name={yField} {...commonAxis} />
          <ZAxis range={[30, 100]} />
          <Tooltip cursor={{ strokeDasharray: '3 3', stroke: '#52525B' }} content={<CustomDarkTooltip unit={spec.unit} />} />
          <Scatter name={primarySeries.label} data={spec.data} fill={primarySeries.color} />
        </ScatterChart>
      );
    }

    if (activeType === 'composed') {
      return (
        <ComposedChart data={spec.data} margin={{ top: 6, right: 10, left: -14, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#1E1E22" />
          <XAxis dataKey={spec.xKey} {...commonAxis} />
          <YAxis {...commonAxis} />
          <Tooltip content={<CustomDarkTooltip unit={spec.unit} />} />
          {spec.series.length > 1 && <Legend wrapperStyle={{ fontSize: 10.5, color: '#A1A1AA' }} />}
          {spec.series.map((s, idx) => {
            const useLine = s.asLine || (spec.series.length > 1 && idx === spec.series.length - 1);
            return useLine ? (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.label}
                stroke={s.color}
                strokeWidth={2}
                dot={{ r: 2.5, fill: s.color }}
              />
            ) : (
              <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={[4, 4, 0, 0]} />
            );
          })}
        </ComposedChart>
      );
    }

    // Default: vertical bar chart
    return (
      <BarChart data={spec.data} margin={{ top: 6, right: 10, left: -14, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#1E1E22" />
        <XAxis dataKey={spec.xKey} {...commonAxis} />
        <YAxis {...commonAxis} />
        <Tooltip content={<CustomDarkTooltip unit={spec.unit} />} />
        {spec.series.length > 1 && <Legend wrapperStyle={{ fontSize: 10.5, color: '#A1A1AA' }} />}
        {spec.series.map((s) => (
          <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={[4, 4, 0, 0]} />
        ))}
      </BarChart>
    );
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-[12px] border border-[#222226] bg-[#111113] p-3 animate-fade-in-up">
      <div className="mb-2 truncate text-[12.5px] font-medium text-[#E4E4E7]">
        {spec.title}
      </div>
      <div className="h-[190px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          {renderChart()}
        </ResponsiveContainer>
      </div>
    </div>
  );
};
