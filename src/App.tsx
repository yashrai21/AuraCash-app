import { Suspense } from 'react';
import { lazyPage } from './lib/lazyPage';
import { AppErrorBoundary } from './ui/AppErrorBoundary';
import { Navigate, Route, Routes } from 'react-router-dom';
import { RedirectIfAuthed, RequireAdmin, RequireAuth } from './auth/guards';
import { AppShell } from './layout/AppShell';
import { PageSkeleton } from './ui';
import { Landing } from './pages/public/Landing';
import { Login } from './pages/public/Login';
import { useLastMode } from './layout/mode';

const Onboarding = lazyPage(() => import('./pages/public/Onboarding'));
const Disclosures = lazyPage(() => import('./pages/public/Disclosures'));
const Help = lazyPage(() => import('./pages/public/Help'));
const NotFound = lazyPage(() => import('./pages/public/NotFound'));
const BorrowOverview = lazyPage(() => import('./pages/app/borrow/BorrowOverview'));
const RequestsList = lazyPage(() => import('./pages/app/borrow/RequestsList'));
const NewRequest = lazyPage(() => import('./pages/app/borrow/NewRequest'));
const RequestDetail = lazyPage(() => import('./pages/app/borrow/RequestDetail'));
const LendOverview = lazyPage(() => import('./pages/app/lend/LendOverview'));
const Marketplace = lazyPage(() => import('./pages/app/lend/Marketplace'));
const ListingDetail = lazyPage(() => import('./pages/app/lend/ListingDetail'));
const MyOffers = lazyPage(() => import('./pages/app/lend/MyOffers'));
const AgreementsList = lazyPage(() => import('./pages/app/AgreementsList'));
const AgreementDetail = lazyPage(() => import('./pages/app/AgreementDetail'));
const Transactions = lazyPage(() => import('./pages/app/Transactions'));
const Notifications = lazyPage(() => import('./pages/app/Notifications'));
const Profile = lazyPage(() => import('./pages/app/Profile'));
const Kyc = lazyPage(() => import('./pages/app/Kyc'));
const Security = lazyPage(() => import('./pages/app/Security'));
const RequestCash = lazyPage(() => import('./pages/app/cash/RequestCash'));
const AdminSignup = lazyPage(() => import('./pages/public/AdminSignup'));
const AdminOverview = lazyPage(() => import('./pages/app/admin/AdminOverview'));
const AdminKyc = lazyPage(() => import('./pages/app/admin/AdminKyc'));
const AdminRequests = lazyPage(() => import('./pages/app/admin/AdminRequests'));
const AdminUsers = lazyPage(() => import('./pages/app/admin/AdminUsers'));
const AdminCash = lazyPage(() => import('./pages/app/admin/AdminCash'));
const AdminVideoKycQueue = lazyPage(() => import('./pages/app/admin/AdminVideoKyc').then((m) => ({ default: m.AdminVideoKycQueue })));
const AdminVideoKycCall = lazyPage(() => import('./pages/app/admin/AdminVideoKyc').then((m) => ({ default: m.AdminVideoKycCall })));
const VideoKyc = lazyPage(() => import('./pages/app/kyc/VideoKyc'));
const CashOverview = lazyPage(() => import('./pages/app/cash/CashOverview'));
const FindCash = lazyPage(() => import('./pages/app/cash/FindCash'));
const CashExchanges = lazyPage(() => import('./pages/app/cash/CashExchanges'));
const CashExchangeDetail = lazyPage(() => import('./pages/app/cash/CashExchangeDetail'));
const CashPointSettings = lazyPage(() => import('./pages/app/cash/CashPointSettings'));

function AppHome() {
  const [mode] = useLastMode();
  return <Navigate to={`/app/${mode}`} replace />;
}

export function App() {
  return (
    <AppErrorBoundary>
    <Suspense fallback={<div className="mx-auto max-w-6xl p-8"><PageSkeleton /></div>}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/disclosures" element={<Disclosures />} />
        <Route path="/help" element={<Help />} />
        <Route path="/admin/signup" element={<AdminSignup />} />
        <Route element={<RedirectIfAuthed />}>
          <Route path="/login" element={<Login />} />
        </Route>
        <Route element={<RequireAuth />}>
          <Route path="/onboarding" element={<Onboarding />} />
          <Route path="/app" element={<AppShell />}>
            <Route index element={<AppHome />} />
            <Route path="borrow" element={<BorrowOverview />} />
            <Route path="borrow/requests" element={<RequestsList />} />
            <Route path="borrow/requests/new" element={<NewRequest />} />
            <Route path="borrow/requests/:id" element={<RequestDetail />} />
            <Route path="borrow/loans" element={<AgreementsList role="borrower" />} />
            <Route path="lend" element={<LendOverview />} />
            <Route path="lend/marketplace" element={<Marketplace />} />
            <Route path="lend/marketplace/:id" element={<ListingDetail />} />
            <Route path="lend/offers" element={<MyOffers />} />
            <Route path="lend/agreements" element={<AgreementsList role="lender" />} />
            <Route path="cash" element={<CashOverview />} />
            <Route path="cash/request" element={<RequestCash />} />
            <Route path="cash/find" element={<FindCash />} />
            <Route path="cash/exchanges" element={<CashExchanges />} />
            <Route path="cash/exchanges/:id" element={<CashExchangeDetail />} />
            <Route path="cash/point" element={<CashPointSettings />} />
            <Route path="agreements/:id" element={<AgreementDetail />} />
            <Route path="transactions" element={<Transactions />} />
            <Route path="notifications" element={<Notifications />} />
            <Route path="profile" element={<Profile />} />
            <Route path="kyc" element={<Kyc />} />
            <Route path="kyc/video" element={<VideoKyc />} />
            <Route path="security" element={<Security />} />
            <Route path="admin" element={<RequireAdmin />}>
              <Route index element={<AdminOverview />} />
              <Route path="kyc" element={<AdminKyc />} />
              <Route path="requests" element={<AdminRequests />} />
              <Route path="users" element={<AdminUsers />} />
              <Route path="cash" element={<AdminCash />} />
              <Route path="video-kyc" element={<AdminVideoKycQueue />} />
              <Route path="video-kyc/:id" element={<AdminVideoKycCall />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
    </AppErrorBoundary>
  );
}
