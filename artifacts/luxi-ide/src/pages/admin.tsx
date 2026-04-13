import { useState, useEffect } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  ChevronLeft,
  Shield,
  Key,
  BarChart3,
  CheckCircle,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  Home,
} from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

const ADMIN_B64 = btoa("LUXI:LUXI");
const ADMIN_HEADER = `Basic ${ADMIN_B64}`;
const AUTH_KEY = "luxi_admin_authed";

interface AdminSettings {
  apiKeyConfigured: boolean;
  model: string;
  updatedAt: string | null;
}

interface AdminStats {
  projectCount: number;
  fileCount: number;
  totalRequests: number;
}

function StatCard({ label, value, icon: Icon }: { label: string; value: number | string; icon: any }) {
  return (
    <Card className="bg-card border-border">
      <CardContent className="p-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center flex-shrink-0">
            <Icon className="w-4 h-4 text-primary" />
          </div>
          <div>
            <p className="text-2xl font-bold text-foreground font-mono">{value}</p>
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export default function Admin() {
  const [isAuthed, setIsAuthed] = useState(false);
  const [loginUser, setLoginUser] = useState("");
  const [loginPass, setLoginPass] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);

  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [geminiKey, setGeminiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [model, setModel] = useState("gemini-2.0-flash");
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [loadingData, setLoadingData] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem(AUTH_KEY);
    if (stored === "true") {
      setIsAuthed(true);
    }
  }, []);

  useEffect(() => {
    if (isAuthed) {
      loadData();
    }
  }, [isAuthed]);

  const loadData = async () => {
    setLoadingData(true);
    try {
      const [sRes, stRes] = await Promise.all([
        fetch("/api/admin/settings", { headers: { Authorization: ADMIN_HEADER } }),
        fetch("/api/admin/stats", { headers: { Authorization: ADMIN_HEADER } }),
      ]);
      if (sRes.ok) {
        const s = await sRes.json() as AdminSettings;
        setSettings(s);
        setModel(s.model);
      }
      if (stRes.ok) {
        const st = await stRes.json() as AdminStats;
        setStats(st);
      }
    } finally {
      setLoadingData(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginLoading(true);
    setLoginError("");
    const b64 = btoa(`${loginUser}:${loginPass}`);
    const res = await fetch("/api/admin/settings", {
      headers: { Authorization: `Basic ${b64}` },
    });
    setLoginLoading(false);
    if (res.ok) {
      localStorage.setItem(AUTH_KEY, "true");
      setIsAuthed(true);
    } else {
      setLoginError("Invalid credentials. Try LUXI / LUXI.");
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveError("");
    setSaveSuccess(false);

    const body: { geminiApiKey?: string; model?: string } = { model };
    if (geminiKey.trim()) body.geminiApiKey = geminiKey.trim();

    const res = await fetch("/api/admin/settings", {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: ADMIN_HEADER,
      },
      body: JSON.stringify(body),
    });

    setSaving(false);
    if (res.ok) {
      const updated = await res.json() as AdminSettings;
      setSettings(updated);
      setGeminiKey("");
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } else {
      setSaveError("Failed to save settings.");
    }
  };

  const handleLogout = () => {
    localStorage.removeItem(AUTH_KEY);
    setIsAuthed(false);
  };

  if (!isAuthed) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-sm"
        >
          <div className="text-center mb-8">
            <div className="w-14 h-14 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center mx-auto mb-4">
              <Shield className="w-7 h-7 text-primary" />
            </div>
            <h1 className="text-2xl font-bold text-foreground">Admin Panel</h1>
            <p className="text-sm text-muted-foreground mt-1">Sign in to configure Luxi IDE</p>
          </div>

          <Card className="bg-card border-border">
            <CardContent className="p-6">
              <form onSubmit={handleLogin} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="username" className="text-sm">Username</Label>
                  <Input
                    id="username"
                    value={loginUser}
                    onChange={(e) => setLoginUser(e.target.value)}
                    placeholder="LUXI"
                    autoFocus
                    data-testid="input-admin-username"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="password" className="text-sm">Password</Label>
                  <div className="relative">
                    <Input
                      id="password"
                      type={showPass ? "text" : "password"}
                      value={loginPass}
                      onChange={(e) => setLoginPass(e.target.value)}
                      placeholder="LUXI"
                      data-testid="input-admin-password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass(!showPass)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                {loginError && (
                  <div className="flex items-center gap-2 text-destructive text-sm">
                    <AlertCircle className="w-4 h-4 flex-shrink-0" />
                    <span>{loginError}</span>
                  </div>
                )}
                <Button type="submit" className="w-full" disabled={loginLoading} data-testid="button-admin-login">
                  {loginLoading ? (
                    <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Signing in...</>
                  ) : "Sign In"}
                </Button>
              </form>
            </CardContent>
          </Card>

          <p className="text-center text-xs text-muted-foreground mt-4">
            Default credentials: LUXI / LUXI
          </p>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="h-12 flex items-center px-6 border-b border-border bg-card">
        <Link href="/">
          <button className="flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors mr-4" data-testid="button-back-home">
            <Home className="w-4 h-4" />
            <span className="text-sm">Home</span>
          </button>
        </Link>
        <div className="w-px h-4 bg-border mr-4" />
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-primary" />
          <span className="text-sm font-semibold text-foreground">Admin Panel</span>
        </div>
        <button
          onClick={handleLogout}
          className="ml-auto text-xs text-muted-foreground hover:text-foreground transition-colors"
          data-testid="button-logout"
        >
          Sign out
        </button>
      </header>

      <main className="max-w-3xl mx-auto px-6 py-8 space-y-8">
        {/* Stats */}
        <div>
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-4">Platform Stats</h2>
          {loadingData ? (
            <div className="grid grid-cols-3 gap-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-20 bg-card border border-border rounded-lg animate-pulse" />
              ))}
            </div>
          ) : stats ? (
            <div className="grid grid-cols-3 gap-4">
              <StatCard label="Projects" value={stats.projectCount} icon={BarChart3} />
              <StatCard label="Files" value={stats.fileCount} icon={BarChart3} />
              <StatCard label="AI Requests" value={stats.totalRequests} icon={BarChart3} />
            </div>
          ) : null}
        </div>

        <Separator className="border-border" />

        {/* AI Configuration */}
        <div>
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-4">AI Configuration</h2>

          {settings && (
            <div className={cn(
              "flex items-center gap-2 text-sm mb-4 p-3 rounded-lg border",
              settings.apiKeyConfigured
                ? "text-green-400 bg-green-400/5 border-green-400/20"
                : "text-amber-400 bg-amber-400/5 border-amber-400/20"
            )}>
              {settings.apiKeyConfigured ? (
                <><CheckCircle className="w-4 h-4" /> Gemini API key is configured and active</>
              ) : (
                <><AlertCircle className="w-4 h-4" /> No API key configured. Add your Google AI Studio key below.</>
              )}
            </div>
          )}

          <Card className="bg-card border-border">
            <CardHeader className="pb-4">
              <CardTitle className="text-base flex items-center gap-2">
                <Key className="w-4 h-4 text-primary" />
                Gemini Settings
              </CardTitle>
              <CardDescription>
                Add your Google AI Studio API key to enable the AI coding assistant.
                Get your key at{" "}
                <a
                  href="https://aistudio.google.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline"
                >
                  aistudio.google.com
                </a>
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveSettings} className="space-y-5">
                <div className="space-y-1.5">
                  <Label htmlFor="api-key" className="text-sm">
                    Google AI Studio API Key
                    {settings?.apiKeyConfigured && (
                      <span className="ml-2 text-xs text-muted-foreground font-normal">(leave blank to keep current)</span>
                    )}
                  </Label>
                  <div className="relative">
                    <Input
                      id="api-key"
                      type={showKey ? "text" : "password"}
                      value={geminiKey}
                      onChange={(e) => setGeminiKey(e.target.value)}
                      placeholder={settings?.apiKeyConfigured ? "••••••••••••••••" : "AIza..."}
                      className="font-mono pr-10"
                      data-testid="input-gemini-key"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey(!showKey)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="model" className="text-sm">Model</Label>
                  <Select value={model} onValueChange={setModel}>
                    <SelectTrigger id="model" data-testid="select-model">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="gemini-2.0-flash">gemini-2.0-flash (Fast)</SelectItem>
                      <SelectItem value="gemini-2.5-flash">gemini-2.5-flash (Smarter)</SelectItem>
                      <SelectItem value="gemini-2.5-pro">gemini-2.5-pro (Most capable)</SelectItem>
                      <SelectItem value="gemini-1.5-pro">gemini-1.5-pro (Legacy Pro)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {saveError && (
                  <div className="flex items-center gap-2 text-destructive text-sm">
                    <AlertCircle className="w-4 h-4" />
                    <span>{saveError}</span>
                  </div>
                )}

                {saveSuccess && (
                  <div className="flex items-center gap-2 text-green-400 text-sm">
                    <CheckCircle className="w-4 h-4" />
                    <span>Settings saved successfully</span>
                  </div>
                )}

                <Button type="submit" disabled={saving} className="w-full" data-testid="button-save-settings">
                  {saving ? (
                    <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Saving...</>
                  ) : "Save Settings"}
                </Button>
              </form>
            </CardContent>
          </Card>

          {settings?.updatedAt && (
            <p className="text-xs text-muted-foreground mt-3">
              Last updated: {new Date(settings.updatedAt).toLocaleString()}
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
