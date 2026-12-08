import { Navigate, Route, Routes } from 'react-router-dom';
import MainLayout from '../components/layout/MainLayout';
import LoginPage from '../app/login/LoginPage';
import DashboardPage from '../app/dashboard/DashboardPage';
import ProveedoresPage from '../app/proveedores/ProveedoresPage';
import HomologacionesPage from '../app/homologaciones/HomologacionesPage';
import ReportesPage from '../app/reportes/ReportesPage';
import ConfiguracionPage from '../app/configuracion/ConfiguracionPage';
import UnauthorizedPage from '../app/unauthorized/UnauthorizedPage';
import ProtectedRoute from './auth/ProtectedRoute';
import LandingPage from '../app/landing/LandingPage';
import CarterasPage from '../app/carteras/CarterasPage';
import MiCarteraPage from '../app/mi-cartera/MiCarteraPage';
import UsuariosPage from '../app/usuarios/UsuariosPage';
import InspectoresPage from '../app/inspectores/InspectoresPage';
import { useAuth } from './auth/AuthContext';

/** Inicio del panel: el Jefe de inspectores entra directo a su bandeja. */
function PanelHome() {
  const { user } = useAuth();
  return user?.role === 'jefe_inspecciones' ? <Navigate to="/panel/inspectores" replace /> : <DashboardPage />;
}
import { features } from '../services/features';

function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route element={<ProtectedRoute />}>
        <Route path="/panel" element={<MainLayout />}>
          <Route index element={<PanelHome />} />
          <Route path="proveedores" element={<ProveedoresPage />} />
          <Route path="homologaciones" element={features.providerStatusTab ? <HomologacionesPage /> : <Navigate to="/panel" replace />} />
          <Route element={<ProtectedRoute allowedRoles={['ejecutiva', 'administradora', 'jefe_inspecciones', 'inspector']} />}>
            <Route path="reportes" element={<ReportesPage />} />
          </Route>
          <Route element={<ProtectedRoute allowedRoles={['administradora']} />}>
            <Route path="configuracion" element={<ConfiguracionPage />} />
            <Route path="carteras" element={<CarterasPage />} />
            <Route path="usuarios" element={<UsuariosPage />} />
          </Route>
          <Route element={<ProtectedRoute allowedRoles={['ejecutiva']} />}>
            <Route path="mi-cartera" element={<MiCarteraPage />} />
          </Route>
          <Route element={<ProtectedRoute allowedRoles={['jefe_inspecciones']} />}>
            <Route path="inspectores" element={<InspectoresPage />} />
          </Route>
          <Route path="sin-permiso" element={<UnauthorizedPage />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default App;
