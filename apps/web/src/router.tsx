import { lazy, Suspense, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { copy } from "./copy";
import { Home } from "./pages/Home";
import { ParticipantPage } from "./pages/participant/ParticipantPage";

// 관리자 화면은 참여자 휴대폰이 받지 않도록 따로 나눈다
const AdminGate = lazy(() =>
  import("./pages/admin/AdminGate").then((m) => ({ default: m.AdminGate })),
);
const Sessions = lazy(() =>
  import("./pages/admin/Sessions").then((m) => ({ default: m.Sessions })),
);
const Dashboard = lazy(() =>
  import("./pages/admin/Dashboard").then((m) => ({ default: m.Dashboard })),
);
const Screen = lazy(() => import("./pages/admin/Screen").then((m) => ({ default: m.Screen })));

const admin = (el: ReactNode) => (
  <Suspense
    fallback={
      <p className="note" style={{ padding: 24 }}>
        {copy.loading}
      </p>
    }
  >
    <AdminGate>{el}</AdminGate>
  </Suspense>
);

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/s/:code" element={<ParticipantPage />} />
        <Route path="/admin" element={admin(<Sessions />)} />
        <Route path="/admin/sessions/:code" element={admin(<Dashboard />)} />
        <Route path="/admin/sessions/:code/screen" element={admin(<Screen />)} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
