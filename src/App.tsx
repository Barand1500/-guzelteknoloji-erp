import { AuthProvider } from '@/baglamlar/AuthContext';
import { ModulKatalogProvider } from '@/baglamlar/ModulKatalogContext';
import { SagTikPanelProvider } from '@/baglamlar/SagTikPanelContext';
import { LicenseGate } from '@/admin/lisans/LicenseGate';
import { RouterProvider } from 'react-router-dom';
import { siteRouter } from '@/router';

export function App() {
  return (
    <LicenseGate>
      <AuthProvider>
        <ModulKatalogProvider>
          <SagTikPanelProvider>
            <RouterProvider router={siteRouter} />
          </SagTikPanelProvider>
        </ModulKatalogProvider>
      </AuthProvider>
    </LicenseGate>
  );
}
