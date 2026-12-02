import React, { useCallback, useRef } from 'react';
import LanguageProvider from './components/layout/LanguageProvider';
import { BrowserRouter as Router, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import HomePage from './pages/HomePage';
import LinksPage from './pages/LinksPage';
import AchievementsPage from './pages/AchievementsPage';
import CertificatesPage from './pages/CertificatesPage';
import ScrollProgress from './components/ui/ScrollProgress';
import { Analytics } from "@vercel/analytics/react"

import RobotCompanion from './components/ui/RobotCompanion';

function PortfolioLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const openHome = useCallback(() => navigate('/'), [navigate]);
  const heroRef = useRef<HTMLElement>(null);
  const landingRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputShellRef = useRef<HTMLDivElement>(null);

  return (
    <>
      <Analytics />
      <ScrollProgress />
      <Routes>
        <Route path="/" element={<HomePage {...{ heroRef, landingRef, inputRef, inputShellRef }} />} />
        <Route path="/links" element={<LinksPage />} />
        <Route path="/achievements" element={<AchievementsPage />} />
        <Route path="/certificates" element={<CertificatesPage />} />
      </Routes>
      <RobotCompanion
        {...{ heroRef, landingRef, inputRef, inputShellRef }}
        routeKey={location.key}
        hash={location.hash}
        openHome={openHome}
      />
    </>
  );
}

const App: React.FC = () => (
  <LanguageProvider>
    <Router>
      <PortfolioLayout />
    </Router>
  </LanguageProvider>
);

export default App;
