import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  Save,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { cricketApi } from '../../api/cricketClient';
import { useApp } from '../../context/AppContext';
import { useCricket } from '../../context/CricketContext';
import type {
  CredentialsStatus,
  CredentialsUpdatePayload,
  DbTestResult,
  GeminiTestResult,
} from '../../types/cricket';
import { Badge, Button, NoticeBanner, Surface } from '../ui/Primitives';

const DEFAULT_FLASH_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3-flash-preview',
  'gemini-flash-lite-latest',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
];

function normalizeFallbackModels(val: CredentialsStatus['gemini_fallback_models']): string {
  if (Array.isArray(val)) return val.join(',');
  if (typeof val === 'string') return val;
  return '';
}

export const CredentialsConfigCard: React.FC = () => {
  const { refreshHealth, pushToast } = useApp();
  const { refreshSettings } = useCricket();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState<CredentialsStatus | null>(null);

  // Gemini fields (raw key never stored in localStorage)
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [clearGeminiKey, setClearGeminiKey] = useState(false);
  const [geminiModel, setGeminiModel] = useState('gemini-3.5-flash-lite');
  const [geminiFallbackModels, setGeminiFallbackModels] = useState(
    'gemini-3.1-flash-lite,gemini-3-flash-preview,gemini-flash-lite-latest',
  );
  const [availableModels, setAvailableModels] = useState<string[]>(DEFAULT_FLASH_MODELS);

  // PostgreSQL fields
  const [dbHost, setDbHost] = useState('localhost');
  const [dbPort, setDbPort] = useState('5432');
  const [dbName, setDbName] = useState('KINGSIQ-26');
  const [dbUser, setDbUser] = useState('postgres');
  const [dbPasswordInput, setDbPasswordInput] = useState('');
  const [showDbPassword, setShowDbPassword] = useState(false);

  // Service fields
  const [pythonHost, setPythonHost] = useState('127.0.0.1');
  const [pythonPort, setPythonPort] = useState('8000');
  const [maxFileSizeMb, setMaxFileSizeMb] = useState('100');

  // Action states
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [testingGemini, setTestingGemini] = useState(false);
  const [geminiTest, setGeminiTest] = useState<GeminiTestResult | null>(null);
  const [testingDb, setTestingDb] = useState(false);
  const [dbTest, setDbTest] = useState<DbTestResult | null>(null);

  const hydrateFromStatus = useCallback((data: CredentialsStatus) => {
    setStatus(data);

    if (data.gemini_model) {
      setGeminiModel(data.gemini_model);
      setAvailableModels((prev) =>
        prev.includes(data.gemini_model!) ? prev : [data.gemini_model!, ...prev],
      );
    }

    if (data.gemini_fallback_models !== undefined) {
      setGeminiFallbackModels(normalizeFallbackModels(data.gemini_fallback_models));
    }

    if (data.db_host) setDbHost(data.db_host);
    if (data.db_port !== undefined && data.db_port !== null) setDbPort(String(data.db_port));
    if (data.db_name) setDbName(data.db_name);
    if (data.db_user) setDbUser(data.db_user);

    if (data.python_host) setPythonHost(data.python_host);
    if (data.python_port !== undefined && data.python_port !== null) {
      setPythonPort(String(data.python_port));
    }
    if (data.max_file_size_mb !== undefined && data.max_file_size_mb !== null) {
      setMaxFileSizeMb(String(data.max_file_size_mb));
    }
  }, []);

  const loadCredentials = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await cricketApi.getCredentials();
      hydrateFromStatus(data);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Unable to load credentials configuration. Ensure you are accessing KINGSIQ on localhost.',
      );
    } finally {
      setLoading(false);
    }
  }, [hydrateFromStatus]);

  useEffect(() => {
    void loadCredentials();
  }, [loadCredentials]);

  const geminiKeySet = Boolean(status?.gemini_api_key_configured);
  const geminiKeyMasked = status?.gemini_api_key_masked || '';
  const dbPasswordSet = Boolean(status?.db_password_configured);

  const handleTestGemini = async () => {
    setTestingGemini(true);
    setGeminiTest(null);
    try {
      const payload: { gemini_api_key?: string; gemini_model?: string } = {
        gemini_model: geminiModel.trim() || undefined,
      };
      if (geminiKeyInput.trim()) {
        payload.gemini_api_key = geminiKeyInput.trim();
      }
      const res = await cricketApi.testGeminiCredentials(payload);
      setGeminiTest(res);
      const liveModels = res.available_flash_models || [];
      if (Array.isArray(liveModels) && liveModels.length > 0) {
        const flashFirst = [...liveModels].sort((a, b) => {
          const af = a.toLowerCase().includes('flash') ? 0 : 1;
          const bf = b.toLowerCase().includes('flash') ? 0 : 1;
          return af - bf || a.localeCompare(b);
        });
        setAvailableModels(Array.from(new Set([...flashFirst, geminiModel])));
        if (!flashFirst.includes(geminiModel) && flashFirst[0]) {
          setGeminiModel(flashFirst[0]);
        }
      }
      if (res.ok) {
        pushToast({
          tone: 'success',
          title: 'Gemini API key verified',
          description: res.latency_ms !== undefined ? `Connected in ${res.latency_ms} ms` : undefined,
        });
      } else {
        pushToast({
          tone: 'warning',
          title: 'Gemini verification failed',
          description: res.error,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to test Gemini API key';
      setGeminiTest({ ok: false, error: msg });
      pushToast({ tone: 'error', title: 'Gemini test failed', description: msg });
    } finally {
      setTestingGemini(false);
    }
  };

  const handleTestDb = async () => {
    setTestingDb(true);
    setDbTest(null);
    try {
      const payload: {
        db_host?: string;
        db_port?: number | string;
        db_name?: string;
        db_user?: string;
        db_password?: string;
      } = {
        db_host: dbHost.trim(),
        db_port: Number(dbPort) || 5432,
        db_name: dbName.trim(),
        db_user: dbUser.trim(),
      };
      if (dbPasswordInput) {
        payload.db_password = dbPasswordInput;
      }
      const res = await cricketApi.testDbCredentials(payload);
      setDbTest(res);
      if (res.ok) {
        pushToast({
          tone: 'success',
          title: 'PostgreSQL connection succeeded',
          description: res.database ? `Database: ${res.database}` : undefined,
        });
      } else {
        pushToast({
          tone: 'error',
          title: 'PostgreSQL test failed',
          description: res.error,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to test database connection';
      setDbTest({ ok: false, error: msg });
      pushToast({ tone: 'error', title: 'Database test failed', description: msg });
    } finally {
      setTestingDb(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveMessage(null);
    try {
      const payload: CredentialsUpdatePayload = {
        gemini_model: geminiModel.trim(),
        gemini_fallback_models: geminiFallbackModels.trim(),
        db_host: dbHost.trim(),
        db_port: Number(dbPort) || 5432,
        db_name: dbName.trim(),
        db_user: dbUser.trim(),
        python_host: pythonHost.trim(),
        python_port: Number(pythonPort) || 8000,
        max_file_size_mb: Number(maxFileSizeMb) || 100,
      };
      if (clearGeminiKey) {
        payload.clear_gemini_api_key = true;
      } else if (geminiKeyInput.trim()) {
        payload.gemini_api_key = geminiKeyInput.trim();
      }
      if (dbPasswordInput) {
        payload.db_password = dbPasswordInput;
      }

      const res = await cricketApi.updateCredentials(payload);
      setGeminiKeyInput('');
      setDbPasswordInput('');
      setClearGeminiKey(false);
      setShowGeminiKey(false);
      setShowDbPassword(false);

      if (res.credentials) {
        hydrateFromStatus(res.credentials);
      } else {
        await loadCredentials();
      }
      await Promise.all([refreshHealth(), refreshSettings()]);
      const msg =
        res.message || 'Credentials saved to .env and reloaded live without restarting the server.';
      setSaveMessage(msg);
      pushToast({ tone: 'success', title: 'Credentials saved live', description: msg });
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Failed to save credentials',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Surface className="p-5 space-y-5">
      <div id="credentials" className="scroll-mt-20 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-brand-gold" />
            <h3 className="font-display text-xl font-bold text-ink">
              Credentials &amp; Environment Configuration
            </h3>
            <Badge tone="win">Localhost Only</Badge>
          </div>
          <p className="mt-0.5 text-xs text-ink-secondary">
            Update Gemini AI, PostgreSQL, and engine settings directly into <span className="font-mono">.env</span>{' '}
            and reload live. Raw secrets are never echoed back or stored in browser <span className="font-mono">localStorage</span>.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void loadCredentials()} disabled={loading}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Reload
        </Button>
      </div>

      {loadError && <NoticeBanner tone="warning">{loadError}</NoticeBanner>}
      {saveMessage && <NoticeBanner tone="success">{saveMessage}</NoticeBanner>}

      <form onSubmit={handleSave} className="space-y-5">
        {/* Gemini AI Configuration */}
        <div className="rounded-[9px] border border-border-subtle bg-elevated p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Sparkles className="h-4 w-4 text-brand-gold" />
              Gemini AI API
            </div>
            <Badge tone={geminiKeySet && !clearGeminiKey ? 'win' : 'warn'}>
              {clearGeminiKey
                ? 'Will Clear Key on Save'
                : geminiKeySet
                  ? `Configured${geminiKeyMasked ? ` · ${geminiKeyMasked}` : ''}`
                  : 'Not Configured'}
            </Badge>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <label className="block text-xs">
              <span className="mb-1 flex items-center justify-between font-medium text-ink-secondary">
                <span>GEMINI_API_KEY (leave blank to keep current)</span>
                {geminiKeySet && (
                  <button
                    type="button"
                    onClick={() => {
                      setClearGeminiKey((v) => !v);
                      setGeminiKeyInput('');
                    }}
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                      clearGeminiKey ? 'text-status-warn' : 'text-status-danger hover:underline'
                    }`}
                  >
                    <Trash2 className="h-3 w-3" />
                    {clearGeminiKey ? 'Undo Clear' : 'Clear Key'}
                  </button>
                )}
              </span>
              <div className="relative">
                <input
                  type={showGeminiKey ? 'text' : 'password'}
                  value={geminiKeyInput}
                  disabled={clearGeminiKey}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={
                    clearGeminiKey
                      ? 'Key will be cleared on Save'
                      : geminiKeySet
                        ? 'Enter new key to replace...'
                        : 'Paste AIza... key from Google AI Studio'
                  }
                  onChange={(e) => {
                    setGeminiKeyInput(e.target.value);
                    if (e.target.value) setClearGeminiKey(false);
                  }}
                  className="h-9 w-full rounded-[6px] pl-3 pr-9 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowGeminiKey((v) => !v)}
                  aria-label={showGeminiKey ? 'Hide Gemini API key' : 'Show Gemini API key'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink"
                >
                  {showGeminiKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </label>

            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">
                GEMINI_MODEL
              </span>
              <div className="flex gap-2">
                <select
                  value={availableModels.includes(geminiModel) ? geminiModel : '__custom__'}
                  onChange={(e) => {
                    if (e.target.value !== '__custom__') setGeminiModel(e.target.value);
                  }}
                  className="h-9 min-w-0 flex-1 rounded-[6px] px-2.5 font-mono text-xs"
                >
                  {availableModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                  {!availableModels.includes(geminiModel) && (
                    <option value="__custom__">{geminiModel}</option>
                  )}
                </select>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleTestGemini()}
                  disabled={testingGemini}
                  className="h-9 shrink-0"
                >
                  {testingGemini ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5 text-brand-gold" />
                  )}
                  Verify Key &amp; Fetch Models
                </Button>
              </div>
            </label>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">
                Custom Model Override (optional)
              </span>
              <input
                type="text"
                value={geminiModel}
                onChange={(e) => setGeminiModel(e.target.value)}
                placeholder="gemini-3.5-flash-lite"
                className="h-9 w-full rounded-[6px] px-3 font-mono text-xs"
              />
            </label>

            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">
                GEMINI_FALLBACK_MODELS (comma-separated)
              </span>
              <input
                type="text"
                value={geminiFallbackModels}
                onChange={(e) => setGeminiFallbackModels(e.target.value)}
                placeholder="gemini-3.1-flash-lite,gemini-3-flash-preview"
                className="h-9 w-full rounded-[6px] px-3 font-mono text-xs"
              />
            </label>
          </div>

          {geminiTest && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-[7px] border px-3 py-2 text-xs ${
                geminiTest.ok
                  ? 'border-status-win bg-status-win-soft text-ink'
                  : 'border-status-danger bg-status-danger-soft text-ink'
              }`}
            >
              <span className="flex items-center gap-1.5 font-medium">
                {geminiTest.ok ? (
                  <CheckCircle2 className="h-4 w-4 text-status-win" />
                ) : (
                  <XCircle className="h-4 w-4 text-status-danger" />
                )}
                {geminiTest.ok
                  ? `Verified ${geminiTest.model_tested || geminiModel}${
                      geminiTest.available_flash_models?.length
                        ? ` · ${geminiTest.available_flash_models.length} Flash model(s) fetched`
                        : ''
                    }`
                  : geminiTest.error || 'Verification failed'}
              </span>
              {geminiTest.latency_ms !== undefined && (
                <Badge tone={geminiTest.ok ? 'win' : 'danger'}>
                  {geminiTest.latency_ms} ms
                </Badge>
              )}
            </div>
          )}
        </div>

        {/* PostgreSQL Configuration */}
        <div className="rounded-[9px] border border-border-subtle bg-elevated p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Database className="h-4 w-4 text-brand-crimson" />
              PostgreSQL Connection
            </div>
            <div className="flex items-center gap-2">
              <Badge tone={dbPasswordSet ? 'win' : 'warn'}>
                {dbPasswordSet ? 'Password Set' : 'Password Not Set'}
              </Badge>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void handleTestDb()}
                disabled={testingDb}
              >
                {testingDb ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Database className="h-3.5 w-3.5 text-brand-crimson" />
                )}
                Test DB Connection
              </Button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">DB_HOST</span>
              <input
                type="text"
                value={dbHost}
                onChange={(e) => setDbHost(e.target.value)}
                className="h-9 w-full rounded-[6px] px-3 font-mono text-xs"
              />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">DB_PORT</span>
              <input
                type="number"
                value={dbPort}
                onChange={(e) => setDbPort(e.target.value)}
                className="h-9 w-full rounded-[6px] px-3 font-mono text-xs"
              />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">DB_NAME</span>
              <input
                type="text"
                value={dbName}
                onChange={(e) => setDbName(e.target.value)}
                className="h-9 w-full rounded-[6px] px-3 font-mono text-xs"
              />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">DB_USER</span>
              <input
                type="text"
                value={dbUser}
                onChange={(e) => setDbUser(e.target.value)}
                className="h-9 w-full rounded-[6px] px-3 font-mono text-xs"
              />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">DB_PASSWORD</span>
              <div className="relative">
                <input
                  type={showDbPassword ? 'text' : 'password'}
                  value={dbPasswordInput}
                  autoComplete="new-password"
                  placeholder={dbPasswordSet ? 'Keep current' : 'Enter password'}
                  onChange={(e) => setDbPasswordInput(e.target.value)}
                  className="h-9 w-full rounded-[6px] pl-3 pr-9 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowDbPassword((v) => !v)}
                  aria-label={showDbPassword ? 'Hide DB password' : 'Show DB password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink"
                >
                  {showDbPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </label>
          </div>

          {dbTest && (
            <div
              className={`rounded-[7px] border px-3 py-2 text-xs space-y-1 ${
                dbTest.ok
                  ? 'border-status-win bg-status-win-soft text-ink'
                  : 'border-status-danger bg-status-danger-soft text-ink'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 font-medium">
                <span className="flex items-center gap-1.5">
                  {dbTest.ok ? (
                    <CheckCircle2 className="h-4 w-4 text-status-win" />
                  ) : (
                    <XCircle className="h-4 w-4 text-status-danger" />
                  )}
                  {dbTest.ok
                    ? `Connected to ${dbTest.database || dbName}`
                    : dbTest.error || 'Database connection failed'}
                </span>
                {dbTest.ok && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={dbTest.schema_exists !== false ? 'win' : 'warn'}>
                      Schema kingsiq: {dbTest.schema_exists === false ? 'Missing' : 'Ready'}
                    </Badge>
                  </div>
                )}
              </div>
              {dbTest.ok && dbTest.server_version && (
                <div className="font-mono text-[10.5px] text-ink-secondary">
                  {dbTest.server_version}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Service & Limits Configuration */}
        <div className="rounded-[9px] border border-border-subtle bg-elevated p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Server className="h-4 w-4 text-status-info" />
            Python Analytics Engine &amp; Upload Limits
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">PYTHON_HOST</span>
              <input
                type="text"
                value={pythonHost}
                onChange={(e) => setPythonHost(e.target.value)}
                className="h-9 w-full rounded-[6px] px-3 font-mono text-xs"
              />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">PYTHON_PORT</span>
              <input
                type="number"
                value={pythonPort}
                onChange={(e) => setPythonPort(e.target.value)}
                className="h-9 w-full rounded-[6px] px-3 font-mono text-xs"
              />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-secondary">MAX_FILE_SIZE_MB</span>
              <input
                type="number"
                min={1}
                max={500}
                value={maxFileSizeMb}
                onChange={(e) => setMaxFileSizeMb(e.target.value)}
                className="h-9 w-full rounded-[6px] px-3 font-mono text-xs"
              />
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-4">
          <p className="text-[11.5px] text-ink-muted">
            Persists to root <span className="font-mono">.env</span> and hot-reloads database pool, Gemini client, and limits live.
          </p>
          <Button type="submit" variant="primary" size="md" disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {saving ? 'Saving Live...' : 'Save Credentials Live'}
          </Button>
        </div>
      </form>
    </Surface>
  );
};
