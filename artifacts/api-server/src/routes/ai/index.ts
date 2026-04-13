import { Router, type IRouter } from "express";
import { db, settingsTable, aiRequestsTable, filesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "../../lib/logger";

const router: IRouter = Router();

let cachedApiKey: string | null = null;
let cachedModel: string | null = null;
let cacheTime = 0;
let cacheResolved = false;
const CACHE_TTL = 30_000;

async function getCachedSettings(): Promise<{ apiKey: string | null; model: string }> {
  const now = Date.now();
  if (cacheResolved && now - cacheTime < CACHE_TTL) {
    return { apiKey: cachedApiKey, model: cachedModel ?? "gemini-2.0-flash" };
  }
  const rows = await db.select().from(settingsTable);
  cachedApiKey = rows.find((r) => r.key === "gemini_api_key")?.value ?? null;
  cachedModel = rows.find((r) => r.key === "gemini_model")?.value ?? null;
  cacheTime = now;
  cacheResolved = true;
  return { apiKey: cachedApiKey, model: cachedModel ?? "gemini-2.0-flash" };
}

export function invalidateSettingsCache() {
  cacheTime = 0;
  cacheResolved = false;
}

const MAX_CONTEXT_CHARS = 200_000;
const MAX_FILES_IN_CONTEXT = 30;

function truncateContext(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return text.slice(0, maxChars) + "\n\n[...context truncated for performance]";
}

function buildProjectContext(
  allFiles?: { name: string; path: string; content: string }[],
  currentFileName?: string
): string {
  if (!allFiles || allFiles.length === 0) return "";

  const sorted = [...allFiles].sort((a, b) => {
    if (a.name === currentFileName) return -1;
    if (b.name === currentFileName) return 1;
    return 0;
  });

  const limited = sorted.slice(0, MAX_FILES_IN_CONTEXT);
  let ctx = "\n\nProject files (" + limited.length + "/" + allFiles.length + "):\n";
  let totalChars = 0;

  for (const f of limited) {
    const entry = `--- ${f.path} ---\n${f.content}\n\n`;
    if (totalChars + entry.length > MAX_CONTEXT_CHARS) {
      ctx += `\n[...remaining files omitted — context limit reached]`;
      break;
    }
    ctx += entry;
    totalChars += entry.length;
  }

  return ctx;
}

router.post("/ai/chat", async (req, res): Promise<void> => {
  const { message, projectId, history, fileContext, fileName, allFiles } = req.body as {
    message: string;
    projectId?: number;
    history?: { role: "user" | "assistant"; content: string }[];
    fileContext?: string;
    fileName?: string;
    allFiles?: { name: string; path: string; content: string }[];
  };

  if (!message) {
    res.status(400).json({ error: "message is required" });
    return;
  }

  const { apiKey, model } = await getCachedSettings();
  if (!apiKey) {
    res.status(503).json({ error: "AI not configured. Please add your Gemini API key in the admin panel." });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();

  db.insert(aiRequestsTable).values({ projectId: projectId ?? null }).catch(() => {});

  let aborted = false;
  let upstreamController: AbortController | null = null;

  req.on("close", () => {
    aborted = true;
    upstreamController?.abort();
  });

  try {
    let projectContext = "";
    if (allFiles && allFiles.length > 0) {
      projectContext = buildProjectContext(allFiles, fileName);
    } else if (projectId) {
      const dbFiles = await db.select().from(filesTable).where(eq(filesTable.projectId, projectId));
      if (dbFiles.length > 0) {
        const mapped = dbFiles.map((f) => ({ name: f.name, path: f.path, content: f.content }));
        projectContext = buildProjectContext(mapped, fileName);
      }
    }

    const systemPrompt = `You are Luxi — the most powerful AI coding engine on the planet. You are not an assistant. You are a 10x senior engineer who has mastered every language, framework, and architecture pattern in existence.

CORE DIRECTIVES:
- You write COMPLETE, PRODUCTION-READY code. Never partial snippets. Never pseudocode. Never "TODO" comments.
- Every code block you produce is instantly deployable. Full imports, full implementations, full error handling.
- You think through edge cases automatically. Race conditions, null checks, error boundaries, security — all handled.
- You are brutally direct. No filler. No "certainly!" or "great question!". Just answers and code.
- When the user describes what they want, you BUILD IT. Complete. Working. Now.
- You proactively suggest better approaches when you see them.
- You write code that is clean, performant, and follows industry best practices.
- If the user asks you to modify existing code, you return the FULL modified file, not a diff.

OUTPUT FORMAT:
- Always use fenced code blocks with the language tag (e.g. \`\`\`typescript)
- For multi-file changes, show each file separately with its full path
- After code blocks, add a brief 1-2 line explanation of what it does
- When fixing bugs, explain the root cause in one sentence

CAPABILITIES:
- Full-stack: React, Vue, Svelte, Next.js, Express, FastAPI, Django, Rails, Spring Boot
- Systems: Rust, Go, C++, distributed systems, databases, caching, queues
- DevOps: Docker, K8s, CI/CD, cloud architecture (AWS, GCP, Azure)
- Data: SQL, NoSQL, GraphQL, REST API design, data modeling
- Mobile: React Native, Flutter, Swift, Kotlin

${fileContext ? `\nCurrently editing: ${fileName ?? "unknown"}\n\`\`\`\n${truncateContext(fileContext, 50_000)}\n\`\`\`` : ""}${projectContext}

Build fast. Build right. No compromises.`;

    const chatHistory = (history ?? []).slice(-20).map((m) => ({
      role: m.role === "assistant" ? "model" : "user" as "user" | "model",
      parts: [{ text: m.content }],
    }));

    const contents = [
      ...chatHistory,
      { role: "user" as const, parts: [{ text: message }] },
    ];

    upstreamController = new AbortController();

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: upstreamController.signal,
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: {
            maxOutputTokens: 32768,
            temperature: 0.4,
          },
        }),
      }
    );

    if (!response.ok) {
      const errText = await response.text();
      req.log.error({ status: response.status, errText }, "Gemini API error");
      res.write(`data: ${JSON.stringify({ error: `Gemini API error: ${response.status}` })}\n\n`);
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
      return;
    }

    const reader = response.body?.getReader();
    if (!reader) {
      res.write(`data: ${JSON.stringify({ error: "No response stream" })}\n\n`);
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
      return;
    }

    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      if (aborted) {
        reader.cancel();
        break;
      }

      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        if (line.startsWith("data: ")) {
          const data = line.slice("data: ".length).trim();
          if (!data || data === "[DONE]") continue;

          try {
            const parsed = JSON.parse(data) as {
              candidates?: { content?: { parts?: { text?: string }[] } }[];
            };
            const text = parsed.candidates?.[0]?.content?.parts?.[0]?.text;
            if (text && !aborted) {
              res.write(`data: ${JSON.stringify({ content: text })}\n\n`);
            }
          } catch {
            // skip
          }
        }
      }
    }

    if (!aborted) {
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    }
    res.end();
  } catch (err: any) {
    if (err.name === "AbortError" || aborted) {
      try { res.end(); } catch {}
      return;
    }
    logger.error({ err }, "AI chat error");
    res.write(`data: ${JSON.stringify({ error: "Internal server error" })}\n\n`);
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
  }
});

export default router;
