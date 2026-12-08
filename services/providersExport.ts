import type { Proveedor } from '../types';
import { statusLabel, substatusLabel } from './statusLabels';
import { downloadStyledWorkbook, type StyledColumn } from './styledExport';

/** Descarga el Excel institucional (logo y colores de A&F) con los proveedores que se muestran en pantalla. */
export async function downloadProvidersWorkbook(proveedores: readonly Proveedor[], filterLabels: readonly string[], processCode: string, processId?: string) {
  const filters = filterLabels.length ? filterLabels : ['Filtro'];
  const columns: StyledColumn[] = [
    { key: 'nro', label: 'Nro', kind: 'number', width: 6 }, { key: 'ruc', label: 'RUC', kind: 'text', width: 14 },
    { key: 'razonSocial', label: 'Razón Social', kind: 'text', width: 34 }, { key: 'contacto', label: 'Contacto', kind: 'text', width: 24 },
    { key: 'telefonos', label: 'Teléfonos', kind: 'text', width: 18 }, { key: 'email', label: 'E-Mail', kind: 'text', width: 28 },
    { key: 'direccion', label: 'Dirección', kind: 'text', width: 32 }, { key: 'departamento', label: 'Departamento', kind: 'text', width: 16 },
    { key: 'distrito', label: 'Distrito', kind: 'text', width: 18 }, { key: 'actividad', label: 'Actividad Principal', kind: 'text', width: 30 },
    ...filters.map((label, index) => ({ key: `filtro_${index + 1}`, label, kind: 'text' as const, width: 16 })),
    { key: 'status', label: 'Status', kind: 'text', width: 18 }, { key: 'subStatus', label: 'Sub-Status', kind: 'text', width: 22 },
  ];
  const rows = proveedores.map((proveedor, index) => ({
    nro: index + 1, ruc: proveedor.ruc, razonSocial: proveedor.razonSocial, contacto: proveedor.personaContacto || '', telefonos: proveedor.telefonos || '',
    email: proveedor.email || '', direccion: proveedor.direccion || '', departamento: proveedor.departamento || '', distrito: proveedor.distrito || '',
    actividad: proveedor.actividadPrincipal || '',
    ...Object.fromEntries(filters.map((_, filterIndex) => [`filtro_${filterIndex + 1}`, proveedor.atributos?.[`filtro_${filterIndex + 1}`] || ''])),
    status: statusLabel(proveedor.flujo?.estado) || proveedor.estado || '', subStatus: substatusLabel(proveedor.flujo?.subestado),
  }));
  await downloadStyledWorkbook({ title: 'Información de proveedores', processId, fileName: `proveedores-${(processCode || 'proceso').toLocaleLowerCase('es-PE').replace(/[^a-z0-9]+/g, '-')}`, columns, rows });
}
