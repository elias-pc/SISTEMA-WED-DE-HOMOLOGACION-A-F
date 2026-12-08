import type { EstadoProveedorReporte } from '../types';
import { statusLabel, substatusLabel } from './statusLabels';
import { downloadStyledWorkbook } from './styledExport';

export type StatusColumnKey = 'numero' | Exclude<keyof EstadoProveedorReporte, 'id' | 'puntajesModulos'> | `modulo:${string}`;
export type StatusColumnKind = 'text' | 'number' | 'date';

export interface StatusColumn {
  key: StatusColumnKey;
  label: string;
  fixed: boolean;
  /** Siempre visible y fuera del filtro de columnas (la columna-botón «Módulos»). */
  alwaysVisible?: boolean;
  /** Columna de un módulo de evaluación: se abre desde el botón «Módulos», no desde el filtro. */
  module?: boolean;
  /** En la columna «Módulos»: módulos configurados para la empresa. */
  moduleNames?: readonly string[];
  kind: StatusColumnKind;
  width: number;
}

export function buildStatusColumns(filterLabels: readonly string[] = [], evaluationModules: readonly string[] = []): readonly StatusColumn[] {
  const [filter1 = 'Filtro'] = filterLabels;
  // «Módulos» es un botón que abre los módulos configurados para la empresa; cada módulo elegido
  // se agrega como columna a su derecha. Sin módulos configurados queda la columna general.
  const moduleColumns: StatusColumn[] = evaluationModules.length
    ? [{ key: 'modulos', label: 'Módulos', fixed: false, alwaysVisible: true, moduleNames: [...evaluationModules], kind: 'text', width: 18 },
      ...evaluationModules.map((name) => ({ key: `modulo:${name}` as StatusColumnKey, label: name, fixed: false, module: true, kind: 'number' as const, width: Math.max(10, Math.min(22, name.length + 4)) }))]
    : [{ key: 'modulos', label: 'Módulos', fixed: false, kind: 'text', width: 28 }];
  return [
  { key: 'numero', label: 'Nro', fixed: true, kind: 'number', width: 6 },
  { key: 'ruc', label: 'RUC', fixed: true, kind: 'text', width: 14 },
  { key: 'razonSocial', label: 'Razón Social', fixed: true, kind: 'text', width: 27 },
  { key: 'tipoDocumento', label: 'Tipo de Documento', fixed: false, kind: 'text', width: 18 },
  { key: 'filtro1', label: filter1, fixed: false, kind: 'text', width: 15 },
  { key: 'estado', label: 'Status', fixed: false, kind: 'text', width: 15 },
  { key: 'subestado', label: 'Sub-Status', fixed: false, kind: 'text', width: 20 },
  { key: 'dictamen', label: 'Dictamen', fixed: false, kind: 'text', width: 16 },
  { key: 'puntajeFinalPonderado', label: 'Puntaje Final Ponderado', fixed: false, kind: 'number', width: 18 },
  { key: 'fechaEmision', label: 'Fecha de Emisión', fixed: false, kind: 'date', width: 16 },
  { key: 'fechaVencimiento', label: 'Fecha de Vcto.', fixed: false, kind: 'date', width: 16 },
  { key: 'diasPorVencer', label: 'Días por Vencer', fixed: false, kind: 'number', width: 15 },
  { key: 'entregables', label: 'Entregables', fixed: false, kind: 'text', width: 25 },
  ...moduleColumns,
  ];
}

export const statusColumns = buildStatusColumns();

export const optionalStatusColumnKeys = statusColumns.filter((column) => !column.fixed).map((column) => column.key);

export function visibleStatusColumns(selectedOptional: readonly StatusColumnKey[], definitions: readonly StatusColumn[] = statusColumns) {
  const selected = new Set(selectedOptional);
  return definitions.filter((column) => column.fixed || column.alwaysVisible || selected.has(column.key));
}

export function rawStatusValue(row: EstadoProveedorReporte, column: StatusColumn, index: number) {
  if (column.key === 'numero') return index + 1;
  if (column.key.startsWith('modulo:')) return row.puntajesModulos?.[column.key.slice('modulo:'.length)] ?? null;
  if (column.key === 'modulos' && column.moduleNames) {
    const evaluated = column.moduleNames.filter((name) => row.puntajesModulos?.[name] !== undefined && row.puntajesModulos?.[name] !== null).length;
    return evaluated ? `${evaluated} de ${column.moduleNames.length} evaluados` : 'Sin evaluar';
  }
  return row[column.key as Exclude<StatusColumnKey, 'numero' | `modulo:${string}`>];
}

export function formatStatusValue(value: unknown, column: StatusColumn) {
  if (value === null || value === undefined || value === '') return '—';
  if (column.kind === 'date') {
    const [year, month, day] = String(value).slice(0, 10).split('-');
    return year && month && day ? `${day}/${month}/${year}` : String(value);
  }
  if (column.key === 'estado') return statusLabel(String(value));
  if (column.key === 'subestado') return substatusLabel(String(value));
  return String(value);
}

function excelValue(value: unknown, column: StatusColumn) {
  if (value === null || value === undefined || value === '') return '';
  if (column.kind !== 'date') return value;
  const datePart = String(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? new Date(`${datePart}T00:00:00`) : String(value);
}

export function buildStatusExportMatrix(rows: readonly EstadoProveedorReporte[], selectedOptional: readonly StatusColumnKey[], definitions: readonly StatusColumn[] = statusColumns) {
  const columns = visibleStatusColumns(selectedOptional, definitions);
  return {
    columns,
    matrix: [
      columns.map((column) => column.label),
      ...rows.map((row, rowIndex) => columns.map((column) => excelValue(rawStatusValue(row, column, rowIndex), column))),
    ],
  };
}

export async function buildStatusWorkbookBytes(rows: readonly EstadoProveedorReporte[], selectedOptional: readonly StatusColumnKey[], definitions: readonly StatusColumn[] = statusColumns) {
  const XLSX = await import('xlsx');
  const { columns, matrix } = buildStatusExportMatrix(rows, selectedOptional, definitions);
  const worksheet = XLSX.utils.aoa_to_sheet(matrix, { cellDates: true, dateNF: 'dd/mm/yyyy' });
  worksheet['!cols'] = columns.map((column) => ({ wch: column.width }));
  worksheet['!autofilter'] = { ref: `A1:${XLSX.utils.encode_col(columns.length - 1)}${Math.max(rows.length + 1, 1)}` };
  columns.forEach((column, columnIndex) => {
    if (column.kind !== 'date') return;
    for (let rowIndex = 1; rowIndex <= rows.length; rowIndex += 1) {
      const cell = worksheet[XLSX.utils.encode_cell({ r: rowIndex, c: columnIndex })];
      if (cell?.v instanceof Date) cell.z = 'dd/mm/yyyy';
    }
  });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Status de proveedores');
  const bytes = XLSX.write(workbook, { type: 'array', bookType: 'xlsx', compression: true, cellDates: true });
  return { bytes, columnCount: columns.length };
}

export async function downloadStatusWorkbook(rows: readonly EstadoProveedorReporte[], selectedOptional: readonly StatusColumnKey[], processCode: string, definitions: readonly StatusColumn[] = statusColumns) {
  const { bytes, columnCount } = await buildStatusWorkbookBytes(rows, selectedOptional, definitions);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `status-proveedores-${processCode.toLocaleLowerCase('es-PE').replace(/[^a-z0-9]+/g, '-')}.xlsx`;
  link.click();
  URL.revokeObjectURL(url);
  return columnCount;
}

const nonSearchableStatusKeys = new Set<string>(['numero', 'entregables', 'modulos']);
const isModuleColumn = (key: string) => key.startsWith('modulo:');

/** Columnas por las que se puede buscar en el status de proveedores. */
export function searchableStatusColumns(definitions: readonly StatusColumn[] = statusColumns) {
  return definitions.filter((column) => !nonSearchableStatusKeys.has(column.key) && !isModuleColumn(column.key));
}

/** Filtra filas por texto; si se indica una columna, busca solo en esa columna. */
export function filterStatusRows(rows: readonly EstadoProveedorReporte[], search: string, definitions: readonly StatusColumn[] = statusColumns, field = '') {
  const normalize = (value: string) => value.toLocaleLowerCase('es-PE').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/_/g, ' ');
  const term = normalize(search.trim());
  if (!term) return [...rows];
  const searchable = searchableStatusColumns(definitions).filter((column) => !field || column.key === field);
  return rows.filter((row, index) => searchable.some((column) => {
    const raw = rawStatusValue(row, column, index);
    if (raw === null || raw === undefined || raw === '') return false;
    return normalize(String(raw)).includes(term) || normalize(formatStatusValue(raw, column)).includes(term);
  }));
}

/** Excel institucional (logo y colores de A&F) con las columnas visibles. */
export async function downloadStyledStatusWorkbook(rows: readonly EstadoProveedorReporte[], selectedOptional: readonly StatusColumnKey[], processId: string, processCode: string, definitions: readonly StatusColumn[] = statusColumns) {
  const columns = visibleStatusColumns(selectedOptional, definitions);
  await downloadStyledWorkbook({
    title: 'Status de proveedores', processId,
    fileName: `status-proveedores-${processCode.toLocaleLowerCase('es-PE').replace(/[^a-z0-9]+/g, '-')}`,
    columns: columns.map((column) => ({ key: column.key, label: column.label, kind: column.kind, width: column.width })),
    rows: rows.map((row, index) => Object.fromEntries(columns.map((column) => {
      const raw = rawStatusValue(row, column, index);
      const value = column.key === 'estado' || column.key === 'subestado' ? formatStatusValue(raw, column) : raw;
      return [column.key, value === '—' ? null : value ?? null];
    }))),
  });
  return columns.length;
}
