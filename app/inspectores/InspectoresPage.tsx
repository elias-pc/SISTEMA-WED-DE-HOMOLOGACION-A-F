import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../services/api';
import { substatusLabel } from '../../services/statusLabels';
import { useTenant } from '../../src/tenant/TenantContext';
import type { AuthUser, Proveedor } from '../../types';

/** Sub-Status desde los que el Jefe de inspectores asigna (o vuelve a asignar) un inspector. */
const pendingTransitions: Record<string, 'ASIGNAR_INSPECTOR' | 'RETOMAR_VISITA'> = {
  FORMULARIO_DEVUELTO: 'ASIGNAR_INSPECTOR',
  VISITA_DESESTIMADA: 'RETOMAR_VISITA',
};
const inspectionSubstatuses = new Set(['INSPECTOR_ASIGNADO', 'VISITA_EN_COORDINACION', 'VISITA_REPROGRAMADA', 'NO_UBICADO_VISITA', 'VISITA_REALIZADA', 'PENDIENTE_ENTREGABLES']);

type Tab = 'pendientes' | 'asignados';

export default function InspectoresPage() {
  const { selectedEmpresa, selectedProceso } = useTenant();
  const [providers, setProviders] = useState<Proveedor[]>([]);
  const [inspectors, setInspectors] = useState<AuthUser[]>([]);
  const [tab, setTab] = useState<Tab>('pendientes');
  const [selected, setSelected] = useState<string[]>([]);
  const [inspectorId, setInspectorId] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    if (!selectedProceso || !selectedEmpresa) { setProviders([]); setInspectors([]); return; }
    setLoading(true);
    try {
      const [providerList, userList] = await Promise.all([api.providers(selectedProceso.id), api.users(selectedEmpresa.id)]);
      setProviders(providerList.providers);
      setInspectors(userList.users.filter((user) => user.role === 'inspector'));
    } catch (error) {
      setMessage({ type: 'error', text: error instanceof Error ? error.message : 'No se pudo cargar la bandeja.' });
    } finally { setLoading(false); }
  }, [selectedProceso, selectedEmpresa]);

  useEffect(() => { setSelected([]); void load(); }, [load]);

  const inspectorName = useCallback((id?: string) => inspectors.find((user) => user.id === id)?.name || '—', [inspectors]);
  const pending = useMemo(() => providers.filter((provider) => pendingTransitions[provider.flujo?.subestado || '']), [providers]);
  const assigned = useMemo(() => providers.filter((provider) => inspectionSubstatuses.has(provider.flujo?.subestado || '')), [providers]);
  const term = search.trim().toLocaleLowerCase('es-PE');
  const visible = (tab === 'pendientes' ? pending : assigned).filter((provider) => !term || provider.razonSocial.toLocaleLowerCase('es-PE').includes(term) || provider.ruc.includes(term));
  const loadByInspector = useMemo(() => new Map(inspectors.map((user) => [user.id, assigned.filter((provider) => provider.inspectorAsignadoId === user.id).length])), [inspectors, assigned]);
  const allVisibleSelected = tab === 'pendientes' && visible.length > 0 && visible.every((provider) => selected.includes(provider.id));

  const assign = async () => {
    if (!inspectorId || !selected.length) return;
    setBusy(true); setMessage(null);
    let done = 0; const failures: string[] = [];
    for (const provider of pending.filter((item) => selected.includes(item.id))) {
      const transicion = pendingTransitions[provider.flujo?.subestado || ''];
      const motivo = transicion === 'RETOMAR_VISITA' ? 'Nueva asignación de inspector desde la bandeja' : undefined;
      try {
        await api.applyProviderTransition(provider.id, { transicion, datos: { inspectorId, ...(motivo ? { motivo } : {}) }, motivo, version: provider.flujo?.version });
        done += 1;
      } catch (error) { failures.push(`${provider.razonSocial}: ${error instanceof Error ? error.message : 'error'}`); }
    }
    setBusy(false); setSelected([]);
    setMessage(failures.length
      ? { type: 'error', text: `${done} asignado(s). No se pudo asignar: ${failures.join(' · ')}` }
      : { type: 'ok', text: `${done} proveedor(es) asignado(s) a ${inspectorName(inspectorId)}.` });
    await load();
  };

  return <main className="container portfolio-page">
    <section className="card">
      <p className="eyebrow">Inspecciones</p>
      <h2 className="page-title">Asignación de inspectores</h2>
      <p className="context-label">{selectedEmpresa?.razonSocial} · {selectedProceso?.codigo}</p>
      <p className="secondary-text">Aquí aparecen los proveedores que ya devolvieron el formulario. Elige un inspector y asígnalos para que coordine la visita.</p>
      {message ? <p className={message.type === 'ok' ? 'success-message' : 'form-error'} role="status">{message.text}</p> : null}

      <div className="report-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', margin: '1rem 0' }}>
        <article className="report-card"><div><h3>Por asignar</h3><p style={{ fontSize: '1.8rem', fontWeight: 800, margin: '.2rem 0 0', color: '#d51b1f' }}>{pending.length}</p></div></article>
        {inspectors.map((user) => <article key={user.id} className="report-card"><div><h3>{user.name}</h3><p style={{ margin: '.2rem 0 0' }}><strong style={{ fontSize: '1.4rem' }}>{loadByInspector.get(user.id) || 0}</strong> en inspección</p></div></article>)}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.6rem', alignItems: 'center', marginBottom: '.75rem' }}>
        <div role="tablist" style={{ display: 'flex', gap: '.4rem' }}>
          <button type="button" role="tab" aria-selected={tab === 'pendientes'} className={tab === 'pendientes' ? 'btn-primary' : 'btn-secondary'} onClick={() => { setTab('pendientes'); setSelected([]); }}>Por asignar ({pending.length})</button>
          <button type="button" role="tab" aria-selected={tab === 'asignados'} className={tab === 'asignados' ? 'btn-primary' : 'btn-secondary'} onClick={() => { setTab('asignados'); setSelected([]); }}>Asignados ({assigned.length})</button>
        </div>
        <input className="search-input" type="search" placeholder="Buscar proveedor o RUC..." aria-label="Buscar proveedor" value={search} onChange={(event) => setSearch(event.target.value)} style={{ marginTop: 0, width: '230px', marginLeft: 'auto' }} />
      </div>

      {tab === 'pendientes' ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.6rem', alignItems: 'flex-end', marginBottom: '.75rem' }}>
        <label style={{ minWidth: '240px' }}>Inspector<select value={inspectorId} onChange={(event) => setInspectorId(event.target.value)}><option value="">Seleccionar inspector</option>{inspectors.map((user) => <option key={user.id} value={user.id}>{user.name} ({loadByInspector.get(user.id) || 0} en inspección)</option>)}</select></label>
        <button type="button" className="btn-primary" disabled={busy || !inspectorId || !selected.length} onClick={() => void assign()}>{busy ? 'Asignando…' : selected.length && inspectorId ? `Asignar ${selected.length} a ${inspectorName(inspectorId)}` : 'Asignar'}</button>
        {!inspectors.length && !loading ? <span className="secondary-text">No hay inspectores vinculados a esta empresa. Pídele al administrador que los vincule en Usuarios internos.</span> : null}
      </div> : null}

      <div className="table-wrapper"><table className="portfolio-table">
        <thead><tr>
          {tab === 'pendientes' ? <th style={{ width: '2.5rem' }}><input type="checkbox" aria-label="Seleccionar todos los visibles" checked={allVisibleSelected} onChange={() => setSelected(allVisibleSelected ? [] : visible.map((provider) => provider.id))} /></th> : null}
          <th>Proveedor</th><th>RUC</th><th>Sub-Status</th>{tab === 'asignados' ? <th>Inspector</th> : null}
        </tr></thead>
        <tbody>{visible.map((provider) => {
          const isSelected = selected.includes(provider.id);
          return <tr key={provider.id} style={{ background: isSelected ? '#fff5f5' : undefined, cursor: tab === 'pendientes' ? 'pointer' : undefined }} onClick={() => { if (tab === 'pendientes') setSelected(isSelected ? selected.filter((id) => id !== provider.id) : [...selected, provider.id]); }}>
            {tab === 'pendientes' ? <td><input type="checkbox" aria-label={`Seleccionar ${provider.razonSocial}`} checked={isSelected} onClick={(event) => event.stopPropagation()} onChange={() => setSelected(isSelected ? selected.filter((id) => id !== provider.id) : [...selected, provider.id])} /></td> : null}
            <td style={{ fontWeight: 600 }}>{provider.razonSocial}</td>
            <td>{provider.ruc}</td>
            <td>{substatusLabel(provider.flujo?.subestado)}</td>
            {tab === 'asignados' ? <td>{inspectorName(provider.inspectorAsignadoId)}</td> : null}
          </tr>;
        })}</tbody>
      </table>
      {!visible.length ? <p className="empty-status">{loading ? 'Cargando proveedores…' : tab === 'pendientes' ? 'No hay proveedores pendientes de asignar inspector.' : 'Todavía no hay proveedores asignados a inspectores.'}</p> : null}
      </div>
    </section>
  </main>;
}
