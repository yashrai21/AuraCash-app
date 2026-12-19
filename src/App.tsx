import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { RedirectIfAuthed, RequireAdmin, RequireAuth } from './auth/guards';
import { AppShell } from './layout/AppShell';
import { PageSkeleton } from './ui';
import { Landing } from './pages/public/Landing';
import { Login } from './pages/public/Login';
import { useLastMode } from './layout/mode';

const Onboarding = lazy(() => import('./pages/public/Onboarding'));
const Disclosures = lazy(() => import('./pages/public/Disclosures'));
const Help = lazy(() => import('./pages/public/Help'));
const NotFound = lazy(() => import('./pages/public/NotFound'));
const BorrowOverview = lazy(() => import('./pages/app/borrow/BorrowOverview'));
const RequestsList = lazy(() => import('./pages/app/borrow/RequestsList'));
const NewRequest = lazy(() => import('./pages/app/borrow/NewRequest'));
const RequestDetail = lazy(() => import('./pages/app/borrow/RequestDetail'));
const LendOverview = lazy(() => import('./pages/app/lend/LendOverview'));
const Marketplace = lazy(() => import('./pages/app/lend/Marketplace'));
const ListingDetail = lazy(() => import('./pages/app/lend/ListingDetail'));
const MyOffers = lazy(() => import('./pages/app/lend/MyOffers'));
const AgreementsList = lazy(() => import('./pages/app/AgreementsList'));
const AgreementDetail = lazy(() => import('./pages/app/AgreementDetail'));
const Transactions = lazy(() => import('./pages/app/Transactions'));
const Notifications = lazy(() => import('./pages/app/Notifications'));
const Profile = lazy(() => import('./pages/app/Profile'));
const Kyc = lazy(() => import('./pages/app/Kyc'));
const Security = lazy(() => import('./pages/app/Security'));
const AdminSignup = lazy(() => import('./pages/public/AdminSignup'));
const AdminOverview = lazy(() => import('./pages/app/admin/AdminOverview'));
const AdminKyc = lazy(() => import('./pages/app/admin/AdminKyc'));
const AdminRequests = lazy(() => import('./pages/app/admin/AdminRequests'));
const AdminUsers = lazy(() => import('./pages/app/admin/AdminUsers'));
const AdminCash = lazy(() => import('./pages/app/admin/AdminCash'));
const CashOverview = lazy(() => import('./pages/app/cash/CashOverview'));
const FindCash = lazy(() => import('./pages/app/cash/FindCash'));
const CashExchanges = lazy(() => import('./pages/app/cash/CashExchanges'));
const CashExchangeDetail = lazy(() => import('./pages/app/cash/CashExchangeDetail'));
const CashPointSettings = lazy(() => import('./pages/app/cash/CashPointSettings'));

function AppHome() {
  const [mode] = useLastMode();
  return <Navigate to={`/app/${mode}`} replace />;
}

export function App() {
  return (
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
            <Route path="cash/find" element={<FindCash />} />
            <Route path="cash/exchanges" element={<CashExchanges />} />
            <Route path="cash/exchanges/:id" element={<CashExchangeDetail />} />
            <Route path="cash/point" element={<CashPointSettings />} />
            <Route path="agreements/:id" element={<AgreementDetail />} />
            <Route path="transactions" element={<Transactions />} />
            <Route path="notifications" element={<Notifications />} />
            <Route path="profile" element={<Profile />} />
            <Route path="kyc" element={<Kyc />} />
            <Route path="security" element={<Security />} />
            <Route path="admin" element={<RequireAdmin />}>
              <Route index element={<AdminOverview />} />
              <Route path="kyc" element={<AdminKyc />} />
              <Route path="requests" element={<AdminRequests />} />
              <Route path="users" element={<AdminUsers />} />
              <Route path="cash" element={<AdminCash />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
