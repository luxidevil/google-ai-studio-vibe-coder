import { Router, type IRouter } from "express";
import { eq, count } from "drizzle-orm";
import { db, settingsTable, projectsTable, filesTable, aiRequestsTable } from "@workspace/db";
import { invalidateSettingsCache } from "../ai/index";

const router: IRouter = Router();

function requireAdmin(req: any, res: any, next: any): void {
  const auth = req.headers["authorization"] as string | undefined;
  if (!auth || !auth.startsWith("Basic ")) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const b64 = auth.slice("Basic ".length);
  const decoded = Buffer.from(b64, "base64").toString("utf-8");
  if (decoded !== "LUXI:LUXI") {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  next();
}

async function getSetting(key: string): Promise<string | null> {
  const [row] = await db
    .select()
    .from(settingsTable)
    .where(eq(settingsTable.key, key));
  return row?.value ?? null;
}

async function setSetting(key: string, value: string): Promise<void> {
  await db
    .insert(settingsTable)
    .values({ key, value })
    .onConflictDoUpdate({
      target: settingsTable.key,
      set: { value, updatedAt: new Date() },
    });
}

router.get("/admin/settings", requireAdmin, async (_req, res): Promise<void> => {
  const apiKey = await getSetting("gemini_api_key");
  const model = await getSetting("gemini_model");
  const updatedAt = await getSetting("settings_updated_at");

  res.json({
    apiKeyConfigured: !!apiKey,
    model: model ?? "gemini-2.0-flash",
    updatedAt: updatedAt ?? null,
  });
});

router.put("/admin/settings", requireAdmin, async (req, res): Promise<void> => {
  const { geminiApiKey, model } = req.body as { geminiApiKey?: string; model?: string };

  if (geminiApiKey) {
    await setSetting("gemini_api_key", geminiApiKey);
  }
  if (model) {
    await setSetting("gemini_model", model);
  }
  await setSetting("settings_updated_at", new Date().toISOString());
  invalidateSettingsCache();

  const apiKey = await getSetting("gemini_api_key");
  const currentModel = await getSetting("gemini_model");

  res.json({
    apiKeyConfigured: !!apiKey,
    model: currentModel ?? "gemini-2.0-flash",
    updatedAt: new Date().toISOString(),
  });
});

router.get("/admin/stats", requireAdmin, async (_req, res): Promise<void> => {
  const [projectCount] = await db.select({ count: count() }).from(projectsTable);
  const [fileCount] = await db.select({ count: count() }).from(filesTable);
  const [requestCount] = await db.select({ count: count() }).from(aiRequestsTable);

  res.json({
    projectCount: Number(projectCount?.count ?? 0),
    fileCount: Number(fileCount?.count ?? 0),
    totalRequests: Number(requestCount?.count ?? 0),
  });
});

export default router;
