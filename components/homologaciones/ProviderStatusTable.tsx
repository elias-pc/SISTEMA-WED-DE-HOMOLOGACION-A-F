import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../src/auth/AuthContext';
import { buildStatusColumns, downloadStyledStatusWorkbook, filterStatusRows, formatStatusValue, searchableStatusColumns, rawStatusValue, visibleStatusColumns, type StatusColumnKey } from '../../services/statusTable';
import type { ConfiguracionHomologacion, EstadoProveedorReporte } from '../../types';
import DeliverablesModal from './DeliverablesModal';
import StatusChangePopover from './StatusChangePopover';

interface Props {
  processId: string;
  processCode: string;
  filterLabels: string[];
  companyId: string;
  configuration: ConfiguracionHomologacion;
}

function ProviderStatusTable({ processId, processCode, filterLabels, companyId, configuration }: Props) {
  const { user } = useAuth();
  const canChangeStatus = Boolean(user && user.role !== 'cliente');
  const canUploadDeliverables = user?.role === 'ejecutiva';
  const [statusTarget, setStatusTarget] = useState<{ row: EstadoProveedorReporte; anchor: { x: number; y: number } } | null>(null);
  const [allRows, setRows] = useState<EstadoProveedorReporte[]>([]);
  const [search, setSearch] = useState('');
  const [searchField, setSearchField] = useState('');
  const [hiddenColumns, setHiddenColumns] = useState<StatusColumnKey[]>([]);
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);
  const selectedProvider = useMemo(() => allRows.find((row) => row.id === selectedProviderId) ?? null, [allRows, selectedProviderId]);
  const [filterOpen, setFilterOpen] = useState(false);
  const filterControlRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [message, setMessage] = useState('');

  const loadRows = useCallback(async () => {
    setLoading(true); setMessage('');
    try { setRows((await api.providerStatusReport(processId)).rows); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudo cargar el status de proveedores.'); }
    finally { setLoading(false); }
  }, [processId]);

  useEffect(() => { void loadRows(); }, [loadRows]);

  useEffect(() => {
    if (!filterOpen) return;
    const closeWhenClickingOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !filterControlRef.current?.contains(event.target)) setFilterOpen(false);
    };
    const closeWithEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setFilterOpen(false); };
    document.addEventListener('pointerdown', closeWhenClickingOutside);
    document.addEventListener('keydown', closeWithEscape);
    return () => {
      document.removeEventListener('pointerdown', closeWhenClickingOutside);
      document.removeEventListener('keydown', closeWithEscape);
    };
  }, [filterOpen]);

  const definitions = useMemo(() => buildStatusColumns(filterLabels, configuration.evaluationModules || []), [filterLabels, configuration.evaluationModules]);
  const optionalColumns = useMemo(() => definitions.filter((column) => !column.fixed), [definitions]);
  const selectedOptional = useMemo(() => optionalColumns.filter((column) => !hiddenColumns.includes(column.key)).map((column) => column.key), [optionalColumns, hiddenColumns]);
  const columns = useMemo(() => visibleStatusColumns(selectedOptional, definitions), [selectedOptional, definitions]);
  const searchColumns = useMemo(() => searchableStatusColumns(definitions), [definitions]);
  const rows = useMemo(() => filterStatusRows(allRows, search, definitions, searchField), [allRows, search, definitions, searchField]);

  const toggleColumn = (key: StatusColumnKey) => {
    setHiddenColumns((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key]);
  };

  const exportWorkbook = async () => {
    if (!rows.length) return;
    setExporting(true); setMessage('');
    try {
      const columnCount = await downloadStyledStatusWorkbook(rows, selectedOptional, processId, processCode, definitions);
      setMessage(`Excel descargado con ${columnCount} columnas seleccionadas y ${rows.length} proveedor(es).`);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudo generar el archivo Excel.'); }
    finally { setExporting(false); }
  };

  return (
    <section className="card status-table-card">
      <div className="section-heading status-table-heading">
        <div><h3>Seguimiento detallado de proveedores</h3><p className="secondary-text">{allRows.length ? `${allRows.length} proveedor(es) en el proceso. ` : ''}Selecciona las columnas que deseas consultar. El Excel conserva únicamente las columnas visibles.</p></div>
        <div className="status-table-actions" style={{ alignItems: 'center' }}>
          <select aria-label="Buscar en" value={searchField} onChange={(event) => setSearchField(event.target.value)} style={{ width: '170px', padding: '0.6rem 0.7rem', border: '1px solid #dbe0e8', borderRadius: '0.9rem', background: '#fff', fontSize: '0.9rem' }}><option value="">Todas las columnas</option>{searchColumns.map((column) => <option key={column.key} value={column.key}>{column.label}</option>)}</select>
          <input className="search-input" type="search" placeholder={searchField ? `Buscar por ${searchColumns.find((column) => column.key === searchField)?.label || ''}...` : 'Buscar proveedor o RUC...'} aria-label="Buscar proveedores" value={search} onChange={(event) => setSearch(event.target.value)} style={{ marginTop: 0, width: '220px', padding: '0.6rem 0.9rem', fontSize: '0.9rem' }} />
          <button type="button" className="btn-secondary" onClick={() => void loadRows()} disabled={loading}>Actualizar</button>
          <div className="status-filter-control" ref={filterControlRef}>
            <button type="button" className="btn-secondary" aria-expanded={filterOpen} aria-controls="status-column-filter" onClick={() => setFilterOpen((current) => !current)}>Filtrar columnas ({columns.length})</button>
            {filterOpen ? (
              <div id="status-column-filter" className="status-filter-popover">
                <p className="fixed-column-note"><strong>Columnas fijas:</strong> Nro, RUC y Razón Social.</p>
                <div className="column-selector-actions">
                  <button type="button" onClick={() => setHiddenColumns([])}>Mostrar todas</button>
                  <button type="button" onClick={() => setHiddenColumns(optionalColumns.map((column) => column.key))}>Solo columnas fijas</button>
                </div>
                {[{ title: 'Información del proveedor', items: optionalColumns.filter((column) => !column.key.startsWith('modulo:')) }, { title: 'Módulos de evaluación', items: optionalColumns.filter((column) => column.key.startsWith('modulo:')) }].filter((group) => group.items.length).map((group) => (
                  <div key={group.title} className="column-option-group">
                    <h4>{group.title}</h4>
                    <div className="column-option-grid" role="group" aria-label={group.title}>
                      {group.items.map((column) => <label key={column.key}><input type="checkbox" checked={selectedOptional.includes(column.key)} onChange={() => toggleColumn(column.key)} />{column.label}</label>)}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
          <button type="button" className="btn-primary" onClick={() => void exportWorkbook()} disabled={loading || exporting || !rows.length}>{exporting ? 'Generando Excel...' : 'Descargar Excel'}</button>
        </div>
      </div>
      {search.trim() ? <p className="secondary-text" role="status" style={{ textAlign: 'right' }}>{rows.length ? `Mostrando ${rows.length} de ${allRows.length} proveedor(es).` : 'No se encontraron proveedores con esa búsqueda.'}</p> : null}

      {message ? <p className={message.startsWith('No se pudo') ? 'form-error' : 'success-message'} role="status">{message}</p> : null}
      {loading ? <p className="empty-status">Cargando información del proceso...</p> : allRows.length ? (
        <div className="status-table-scroll">
          <table className="status-detail-table">
            <colgroup>{columns.map((column) => <col key={column.key} className={`status-column-${column.key}`} />)}</colgroup>
            <thead><tr>{columns.map((column) => <th key={column.key} className={column.fixed ? `sticky-column sticky-${column.key}` : ''}>{column.label}</th>)}</tr></thead>
            <tbody>{rows.map((row, rowIndex) => <tr key={row.id}>{columns.map((column) => <td key={column.key} className={column.fixed ? `sticky-column sticky-${column.key}` : ''}>{column.key === 'entregables' ? row.documentosEntregables.length || canUploadDeliverables ? <button type="button" className="deliverables-button" onClick={() => setSelectedProviderId(row.id)}>Entregables{row.documentosEntregables.length ? ` (${row.documentosEntregables.length})` : ''}</button> : <span className="empty-deliverables">Sin archivos</span> : (column.key === 'estado' || column.key === 'subestado') && canChangeStatus ? <button type="button" className="status-cell-button" title="Cambiar status del proveedor" onClick={(event) => { const rect = event.currentTarget.getBoundingClientRect(); setStatusTarget({ row, anchor: { x: rect.left, y: rect.bottom } }); }}>{formatStatusValue(rawStatusValue(row, column, rowIndex), column)}</button> : formatStatusValue(rawStatusValue(row, column, rowIndex), column)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : <p className="empty-status">Todavía no hay proveedores registrados en este proceso.</p>}
      {selectedProvider ? <DeliverablesModal key={selectedProvider.id} providerId={selectedProvider.id} providerName={selectedProvider.razonSocial} providerRuc={selectedProvider.ruc} documents={selectedProvider.documentosEntregables} canUpload={canUploadDeliverables} onUploaded={loadRows} onClose={() => setSelectedProviderId(null)} /> : null}
      {statusTarget ? <StatusChangePopover key={statusTarget.row.id} providerId={statusTarget.row.id} providerName={statusTarget.row.razonSocial} anchor={statusTarget.anchor} companyId={companyId} configuration={configuration} onClose={() => setStatusTarget(null)} onChanged={() => { void loadRows().then(() => setMessage('Status actualizado correctamente.')); }} /> : null}
    </section>
  );
}

export default ProviderStatusTable;
