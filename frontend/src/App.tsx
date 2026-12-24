import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { AppProvider } from './context/AppContext';
import { CricketProvider } from './context/CricketContext';
import { AppShell } from './components/layout/AppShell';
import { OverviewPage } from './pages/cricket/OverviewPage';
import { SquadManagementPage } from './pages/cricket/SquadManagementPage';
import { PlayerIntelligencePage } from './pages/cricket/PlayerIntelligencePage';
import { SquadBuilderPage } from './pages/cricket/SquadBuilderPage';
import { OpponentAnalysisPage } from './pages/cricket/OpponentAnalysisPage';
import { MatchCentrePage } from './pages/cricket/MatchCentrePage';
import { MatchPredictionsPage } from './pages/cricket/MatchPredictionsPage';
import { AnalyticsStudioPage } from './pages/cricket/AnalyticsStudioPage';
import { CricketReportsPage } from './pages/cricket/CricketReportsPage';
import { SettingsPage } from './pages/cricket/SettingsPage';
import { HowToUsePage } from './pages/cricket/HowToUsePage';
import { DataImportPage } from './pages/DataImportPage';
import { AnalysisWorkspacePage } from './pages/AnalysisWorkspacePage';
import { VisualizationStudioPage } from './pages/VisualizationStudioPage';
import { AiInsightsPage } from './pages/AiInsightsPage';

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <AppProvider>
          <CricketProvider>
            <AppShell>
              <Routes>
                <Route path="/" element={<OverviewPage />} />
                <Route path="/squad" element={<SquadManagementPage />} />
                <Route path="/players" element={<PlayerIntelligencePage />} />
                <Route path="/players/:playerId" element={<PlayerIntelligencePage />} />
                <Route path="/squad-builder" element={<SquadBuilderPage />} />
                <Route path="/opponents" element={<OpponentAnalysisPage />} />
                <Route path="/match-centre" element={<MatchCentrePage />} />
                <Route path="/predictions" element={<MatchPredictionsPage />} />
                <Route path="/analytics" element={<AnalyticsStudioPage />} />
                <Route path="/reports" element={<CricketReportsPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/how-to-use" element={<HowToUsePage />} />

                {/* Preserved legacy Excel BI deep links */}
                <Route path="/import" element={<DataImportPage />} />
                <Route path="/workspace" element={<AnalysisWorkspacePage />} />
                <Route path="/workspace/:sessionId" element={<AnalysisWorkspacePage />} />
                <Route path="/visualizations" element={<VisualizationStudioPage />} />
                <Route path="/ai-insights" element={<AiInsightsPage />} />

                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </AppShell>
          </CricketProvider>
        </AppProvider>
      </BrowserRouter>
    </ThemeProvider>
  );
};

export default App;
