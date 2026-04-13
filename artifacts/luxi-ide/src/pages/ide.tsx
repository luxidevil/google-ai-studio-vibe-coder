import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { useParams, useLocation } from "wouter";
import Editor from "@monaco-editor/react";
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";
import {
  useGetProject,
  useListFiles,
  useCreateFile,
  useUpdateFile,
  useDeleteFile,
  getListFilesQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  FilePlus,
  Trash2,
  Send,
  Loader2,
  File,
  Copy,
  Check,
  RotateCcw,
  Settings,
  Home,
  Square,
  Keyboard,
  Zap,
  FolderOpen,
} from "lucide-react";
import { Link } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";

function getLanguageFromPath(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  const map: Record<string, string> = {
    ts: "typescript", tsx: "typescript", js: "javascript", jsx: "javascript",
    py: "python", rs: "rust", go: "go", css: "css", scss: "scss",
    html: "html", json: "json", md: "markdown", sh: "shell",
    yaml: "yaml", yml: "yaml", sql: "sql", toml: "toml",
    c: "c", cpp: "cpp", h: "c", hpp: "cpp", java: "java",
    kt: "kotlin", swift: "swift", rb: "ruby", php: "php",
    vue: "html", svelte: "html", xml: "xml", dockerfile: "dockerfile",
    env: "ini", gitignore: "ini", makefile: "makefile",
  };
  return map[ext] ?? "plaintext";
}

function getLanguageBadgeColor(lang: string) {
  const colors: Record<string, string> = {
    typescript: "text-blue-400 bg-blue-400/10",
    javascript: "text-yellow-400 bg-yellow-400/10",
    python: "text-green-400 bg-green-400/10",
    rust: "text-orange-400 bg-orange-400/10",
    go: "text-cyan-400 bg-cyan-400/10",
    css: "text-pink-400 bg-pink-400/10",
    html: "text-red-400 bg-red-400/10",
    json: "text-gray-400 bg-gray-400/10",
    markdown: "text-purple-400 bg-purple-400/10",
    java: "text-amber-400 bg-amber-400/10",
    kotlin: "text-violet-400 bg-violet-400/10",
    swift: "text-orange-300 bg-orange-300/10",
    ruby: "text-red-300 bg-red-300/10",
    php: "text-indigo-300 bg-indigo-300/10",
  };
  return colors[lang] ?? "text-gray-400 bg-gray-400/10";
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

function extractCodeBlock(content: string): string | null {
  const match = content.match(/```[\w]*\n([\s\S]*?)```/);
  return match ? match[1].trim() : null;
}

function ChatMessageBubble({
  msg,
  onApply,
}: {
  msg: ChatMessage;
  onApply?: (code: string) => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const renderContent = (content: string) => {
    const parts = content.split(/(```[\w]*\n[\s\S]*?```)/g);
    return parts.map((part, i) => {
      const codeMatch = part.match(/```([\w]*)\n([\s\S]*?)```/);
      if (codeMatch) {
        const lang = codeMatch[1];
        const code = codeMatch[2].trim();
        return (
          <div key={i} className="my-2 rounded-md overflow-hidden border border-border/60">
            <div className="flex items-center justify-between px-3 py-1.5 bg-muted/60 border-b border-border/40 text-xs text-muted-foreground font-mono">
              <span>{lang || "code"}</span>
              <div className="flex gap-1">
                {onApply && (
                  <button
                    onClick={() => onApply(code)}
                    className="px-2 py-0.5 rounded text-primary hover:bg-primary/10 transition-colors text-xs font-medium"
                    data-testid="button-apply-code"
                  >
                    Apply to file
                  </button>
                )}
                <button
                  onClick={() => handleCopy(code)}
                  className="p-0.5 rounded hover:bg-muted transition-colors"
                >
                  {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                </button>
              </div>
            </div>
            <pre className="p-3 overflow-x-auto bg-[#0d1117] text-[13px] font-mono leading-relaxed">
              <code>{code}</code>
            </pre>
          </div>
        );
      }
      return (
        <span key={i} className="whitespace-pre-wrap text-[13.5px] leading-relaxed">
          {part}
        </span>
      );
    });
  };

  return (
    <div className={cn("flex flex-col gap-1", msg.role === "user" ? "items-end" : "items-start")}>
      <div
        className={cn(
          "max-w-[92%] rounded-lg px-3 py-2",
          msg.role === "user"
            ? "bg-primary/20 text-foreground border border-primary/30"
            : "bg-muted/50 text-foreground border border-border/50"
        )}
      >
        {renderContent(msg.content)}
      </div>
    </div>
  );
}

export default function IDE() {
  const params = useParams<{ id: string }>();
  const projectId = Number(params.id);
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();

  const { data: project } = useGetProject(projectId, {
    query: { enabled: !!projectId },
  });
  const { data: files, isLoading: filesLoading } = useListFiles(projectId, {
    query: { enabled: !!projectId },
  });

  const createFile = useCreateFile();
  const updateFile = useUpdateFile();
  const deleteFile = useDeleteFile();

  const [selectedFileId, setSelectedFileId] = useState<number | null>(null);
  const [editorContent, setEditorContent] = useState<string>("");
  const [isSaving, setIsSaving] = useState(false);
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedRef = useRef<string>("");

  const [newFileName, setNewFileName] = useState("");
  const [showNewFileDialog, setShowNewFileDialog] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const chatInputRef = useRef<HTMLTextAreaElement>(null);
  const editorRef = useRef<any>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);

  const selectedFile = files?.find((f) => f.id === selectedFileId);

  useEffect(() => {
    if (files && files.length > 0 && !selectedFileId) {
      setSelectedFileId(files[0].id);
    }
  }, [files]);

  useEffect(() => {
    if (selectedFile) {
      setEditorContent(selectedFile.content);
      lastSavedRef.current = selectedFile.content;
    }
  }, [selectedFile?.id]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "n") {
        e.preventDefault();
        setShowNewFileDialog(true);
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "j") {
        e.preventDefault();
        chatInputRef.current?.focus();
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        if (selectedFileId && editorContent !== lastSavedRef.current) {
          flushSave(editorContent);
        }
      }
      if (e.key === "Escape" && isStreaming) {
        abortRef.current?.abort();
        setIsStreaming(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedFileId, editorContent, isStreaming]);

  const flushSave = useCallback(
    (content: string) => {
      if (!selectedFileId) return;
      setIsSaving(true);
      updateFile.mutate(
        { projectId, fileId: selectedFileId, data: { content } },
        {
          onSuccess: () => {
            setIsSaving(false);
            lastSavedRef.current = content;
            queryClient.invalidateQueries({ queryKey: getListFilesQueryKey(projectId) });
          },
          onError: () => setIsSaving(false),
        }
      );
    },
    [selectedFileId, projectId]
  );

  const handleEditorChange = useCallback(
    (value: string | undefined) => {
      const newContent = value ?? "";
      setEditorContent(newContent);

      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      if (!selectedFileId) return;

      setIsSaving(true);
      saveTimeoutRef.current = setTimeout(() => {
        flushSave(newContent);
      }, 800);
    },
    [selectedFileId, flushSave]
  );

  const handleCreateFile = () => {
    if (!newFileName.trim()) return;
    const lang = getLanguageFromPath(newFileName);
    createFile.mutate(
      {
        projectId,
        data: { name: newFileName.trim(), path: newFileName.trim(), content: "", language: lang },
      },
      {
        onSuccess: (file) => {
          queryClient.invalidateQueries({ queryKey: getListFilesQueryKey(projectId) });
          setSelectedFileId(file.id);
          setEditorContent("");
          setNewFileName("");
          setShowNewFileDialog(false);
        },
      }
    );
  };

  const handleDeleteFile = (fileId: number) => {
    deleteFile.mutate(
      { projectId, fileId },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListFilesQueryKey(projectId) });
          if (selectedFileId === fileId) {
            const remaining = files?.filter((f) => f.id !== fileId) ?? [];
            setSelectedFileId(remaining[0]?.id ?? null);
          }
          setDeleteConfirmId(null);
        },
      }
    );
  };

  const handleApplyCode = (code: string) => {
    setEditorContent(code);
    if (selectedFileId) {
      flushSave(code);
    }
  };

  const handleSendChat = async () => {
    if (!chatInput.trim() || isStreaming) return;

    const userMessage = chatInput.trim();
    setChatInput("");
    const updatedHistory: ChatMessage[] = [...chatMessages, { role: "user", content: userMessage }];
    setChatMessages(updatedHistory);
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    let assistantContent = "";
    setChatMessages([...updatedHistory, { role: "assistant", content: "" }]);

    const allFiles = files?.map((f) => ({
      name: f.name,
      path: f.path,
      content: f.id === selectedFileId ? editorContent : f.content,
    })) ?? [];

    try {
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: userMessage,
          projectId,
          history: chatMessages.slice(-20),
          fileContext: selectedFile ? editorContent : undefined,
          fileName: selectedFile?.name,
          allFiles: allFiles.length > 0 ? allFiles : undefined,
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const errData = await response.json().catch(() => ({ error: "AI not available" }));
        setChatMessages([
          ...updatedHistory,
          { role: "assistant", content: `Error: ${errData.error ?? "Something went wrong"}` },
        ]);
        setIsStreaming(false);
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";

        for (const line of lines) {
          if (line.startsWith("data: ")) {
            const data = line.slice(6).trim();
            if (!data) continue;
            try {
              const parsed = JSON.parse(data) as { content?: string; done?: boolean; error?: string };
              if (parsed.error) {
                assistantContent += `\nError: ${parsed.error}`;
              } else if (parsed.content) {
                assistantContent += parsed.content;
              }
              setChatMessages([
                ...updatedHistory,
                { role: "assistant", content: assistantContent },
              ]);
              if (parsed.done) break;
            } catch {
              // skip
            }
          }
        }
      }
    } catch (err: any) {
      if (err.name !== "AbortError") {
        setChatMessages([
          ...updatedHistory,
          { role: "assistant", content: "Connection error. Please try again." },
        ]);
      }
    }

    setIsStreaming(false);
    abortRef.current = null;
  };

  const handleStopGeneration = () => {
    abortRef.current?.abort();
    setIsStreaming(false);
  };

  const editorLanguage = selectedFile ? getLanguageFromPath(selectedFile.path) : "plaintext";

  const fileCount = files?.length ?? 0;
  const tokenEstimate = useMemo(() => {
    if (!files) return 0;
    const totalChars = files.reduce((sum, f) => sum + (f.content?.length ?? 0), 0);
    return Math.round(totalChars / 4);
  }, [files]);

  return (
    <div className="h-screen flex flex-col bg-background overflow-hidden" data-testid="ide-container">
      <header className="h-10 flex items-center px-3 border-b border-border bg-card flex-shrink-0 gap-2">
        <Link href="/">
          <button className="p-1.5 rounded hover:bg-muted transition-colors text-muted-foreground hover:text-foreground" data-testid="button-back-home">
            <Home className="w-4 h-4" />
          </button>
        </Link>
        <div className="w-px h-4 bg-border" />
        <Zap className="w-3.5 h-3.5 text-primary" />
        <span className="text-sm font-medium text-foreground truncate max-w-xs">
          {project?.name ?? "Loading..."}
        </span>
        {project?.language && (
          <span className={cn("text-[10px] font-mono px-1.5 py-0.5 rounded", getLanguageBadgeColor(project.language))}>
            {project.language}
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          {isSaving && (
            <span className="text-xs text-muted-foreground flex items-center gap-1">
              <Loader2 className="w-3 h-3 animate-spin" /> Saving...
            </span>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                onClick={() => setShowShortcuts(!showShortcuts)}
                className="p-1.5 rounded hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
              >
                <Keyboard className="w-4 h-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent>Keyboard shortcuts</TooltipContent>
          </Tooltip>
          <Link href="/admin">
            <button className="p-1.5 rounded hover:bg-muted transition-colors text-muted-foreground hover:text-foreground" data-testid="link-admin">
              <Settings className="w-4 h-4" />
            </button>
          </Link>
        </div>
      </header>

      {showShortcuts && (
        <div className="px-4 py-2 bg-primary/5 border-b border-border flex flex-wrap gap-4 text-[11px] text-muted-foreground font-mono">
          <span><kbd className="px-1.5 py-0.5 rounded bg-muted text-foreground">Ctrl+N</kbd> New file</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-muted text-foreground">Ctrl+S</kbd> Force save</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-muted text-foreground">Ctrl+J</kbd> Focus chat</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-muted text-foreground">Esc</kbd> Stop AI</span>
        </div>
      )}

      <PanelGroup direction="horizontal" className="flex-1 overflow-hidden">
        <Panel defaultSize={18} minSize={12} maxSize={35} className="border-r border-border bg-card overflow-hidden flex flex-col">
          <div className="flex items-center justify-between px-3 py-2 border-b border-border">
            <div className="flex items-center gap-1.5">
              <FolderOpen className="w-3.5 h-3.5 text-primary/70" />
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Files</span>
              {fileCount > 0 && (
                <span className="text-[10px] font-mono text-muted-foreground/60">{fileCount}</span>
              )}
            </div>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={() => setShowNewFileDialog(true)}
                  className="p-1 rounded hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                  data-testid="button-new-file"
                >
                  <FilePlus className="w-4 h-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent>New file (Ctrl+N)</TooltipContent>
            </Tooltip>
          </div>

          <ScrollArea className="flex-1">
            {filesLoading ? (
              <div className="p-3 space-y-1">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-7 bg-muted/40 rounded animate-pulse" />
                ))}
              </div>
            ) : files && files.length > 0 ? (
              <div className="py-1">
                {files.map((file) => (
                  <div
                    key={file.id}
                    className={cn(
                      "flex items-center justify-between px-3 py-1.5 group cursor-pointer hover:bg-muted/50 transition-colors",
                      selectedFileId === file.id && "bg-primary/10 border-r-2 border-primary"
                    )}
                    onClick={() => setSelectedFileId(file.id)}
                    data-testid={`file-item-${file.id}`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <File className={cn("w-3.5 h-3.5 flex-shrink-0", selectedFileId === file.id ? "text-primary" : "text-muted-foreground")} />
                      <span className={cn("text-xs truncate font-mono", selectedFileId === file.id ? "text-foreground" : "text-muted-foreground")}>
                        {file.name}
                      </span>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteConfirmId(file.id);
                      }}
                      className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-destructive/20 hover:text-destructive transition-all text-muted-foreground"
                      data-testid={`button-delete-file-${file.id}`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-4 text-center">
                <p className="text-xs text-muted-foreground mb-3">No files yet</p>
                <Button size="sm" variant="outline" onClick={() => setShowNewFileDialog(true)} className="text-xs">
                  <FilePlus className="w-3 h-3 mr-1" />
                  New file
                </Button>
              </div>
            )}
          </ScrollArea>
        </Panel>

        <PanelResizeHandle className="w-px bg-border hover:bg-primary/50 transition-colors cursor-col-resize" />

        <Panel defaultSize={52} minSize={30} className="flex flex-col overflow-hidden">
          {selectedFile ? (
            <>
              <div className="flex items-center h-9 px-3 border-b border-border bg-card gap-2 flex-shrink-0">
                <span className={cn("text-[10px] font-mono px-1.5 py-0.5 rounded", getLanguageBadgeColor(editorLanguage))}>
                  {editorLanguage}
                </span>
                <span className="text-xs text-muted-foreground font-mono">{selectedFile.path}</span>
              </div>
              <div className="flex-1 overflow-hidden">
                <Editor
                  height="100%"
                  theme="vs-dark"
                  language={editorLanguage}
                  value={editorContent}
                  onChange={handleEditorChange}
                  onMount={(editor) => { editorRef.current = editor; }}
                  loading={
                    <div className="flex items-center justify-center h-full gap-2 text-muted-foreground">
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span className="text-sm">Loading editor...</span>
                    </div>
                  }
                  options={{
                    fontSize: 13,
                    fontFamily: "'Geist Mono', 'Fira Code', 'JetBrains Mono', monospace",
                    fontLigatures: true,
                    minimap: { enabled: false },
                    scrollBeyondLastLine: false,
                    wordWrap: "on",
                    lineNumbers: "on",
                    renderLineHighlight: "line",
                    padding: { top: 12 },
                    smoothScrolling: true,
                    cursorBlinking: "smooth",
                    cursorSmoothCaretAnimation: "on",
                    tabSize: 2,
                    bracketPairColorization: { enabled: true },
                    autoClosingBrackets: "always",
                    autoClosingQuotes: "always",
                    formatOnPaste: true,
                    suggest: { preview: true, showMethods: true, showFunctions: true },
                    quickSuggestions: { other: true, comments: false, strings: true },
                    parameterHints: { enabled: true },
                  }}
                />
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-center p-8">
              <div>
                <div className="w-16 h-16 bg-muted rounded-full flex items-center justify-center mx-auto mb-4">
                  <File className="w-8 h-8 text-muted-foreground" />
                </div>
                <h3 className="text-sm font-medium text-muted-foreground mb-2">No file selected</h3>
                <p className="text-xs text-muted-foreground/60 mb-4">Select a file from the sidebar or create a new one.</p>
                <Button size="sm" variant="outline" onClick={() => setShowNewFileDialog(true)} className="text-xs">
                  <FilePlus className="w-3 h-3 mr-1" />
                  New file
                </Button>
              </div>
            </div>
          )}
        </Panel>

        <PanelResizeHandle className="w-px bg-border hover:bg-primary/50 transition-colors cursor-col-resize" />

        <Panel defaultSize={30} minSize={22} maxSize={50} className="flex flex-col overflow-hidden border-l border-border bg-card">
          <div className="flex items-center justify-between px-3 py-2 border-b border-border flex-shrink-0">
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-primary animate-pulse" />
              <span className="text-xs font-semibold text-foreground">Luxi AI</span>
              <span className="text-[10px] text-primary/60 font-mono">turbo</span>
            </div>
            <div className="flex items-center gap-1">
              {isStreaming && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={handleStopGeneration}
                      className="p-1 rounded hover:bg-destructive/20 transition-colors text-destructive"
                      data-testid="button-stop-chat"
                    >
                      <Square className="w-3.5 h-3.5" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>Stop generation (Esc)</TooltipContent>
                </Tooltip>
              )}
              {chatMessages.length > 0 && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => setChatMessages([])}
                      className="p-1 rounded hover:bg-muted transition-colors text-muted-foreground"
                      data-testid="button-clear-chat"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>Clear chat</TooltipContent>
                </Tooltip>
              )}
            </div>
          </div>

          <ScrollArea className="flex-1 px-3 py-3">
            {chatMessages.length === 0 ? (
              <div className="text-center py-8">
                <div className="w-12 h-12 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center mx-auto mb-3">
                  <Zap className="text-primary w-5 h-5" />
                </div>
                <p className="text-xs font-medium text-foreground mb-1">Luxi Turbo is ready</p>
                <p className="text-xs text-muted-foreground">Full project context. Lightning fast. Ask anything.</p>
                <div className="mt-4 space-y-1.5">
                  {[
                    "Build me a complete REST API",
                    "Refactor this for performance",
                    "Add full TypeScript types",
                    "Write tests for this code",
                    "Explain the architecture",
                    "Find and fix all bugs",
                  ].map((suggestion) => (
                    <button
                      key={suggestion}
                      onClick={() => { setChatInput(suggestion); chatInputRef.current?.focus(); }}
                      className="block w-full text-left text-xs px-3 py-1.5 rounded border border-border/60 hover:border-primary/40 hover:bg-primary/5 transition-colors text-muted-foreground hover:text-foreground"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <AnimatePresence>
                  {chatMessages.map((msg, i) => (
                    <motion.div
                      key={i}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.1 }}
                    >
                      <ChatMessageBubble
                        msg={msg}
                        onApply={msg.role === "assistant" ? handleApplyCode : undefined}
                      />
                    </motion.div>
                  ))}
                </AnimatePresence>
                {isStreaming && chatMessages[chatMessages.length - 1]?.content === "" && (
                  <div className="flex gap-1 px-2 py-2">
                    {[0, 1, 2].map((i) => (
                      <div
                        key={i}
                        className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce"
                        style={{ animationDelay: `${i * 0.15}s` }}
                      />
                    ))}
                  </div>
                )}
                <div ref={chatBottomRef} />
              </div>
            )}
          </ScrollArea>

          <div className="p-3 border-t border-border flex-shrink-0">
            <div className="flex gap-2">
              <textarea
                ref={chatInputRef}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSendChat();
                  }
                }}
                placeholder="Ask Luxi anything... (Shift+Enter for newline)"
                className="flex-1 resize-none text-xs bg-background border border-border rounded-md px-3 py-2 font-mono focus:outline-none focus:ring-1 focus:ring-primary min-h-[34px] max-h-[120px] text-foreground placeholder:text-muted-foreground"
                disabled={isStreaming}
                rows={1}
                data-testid="input-chat"
                style={{ height: "auto" }}
                onInput={(e) => {
                  const el = e.target as HTMLTextAreaElement;
                  el.style.height = "auto";
                  el.style.height = Math.min(el.scrollHeight, 120) + "px";
                }}
              />
              <Button
                size="sm"
                onClick={isStreaming ? handleStopGeneration : handleSendChat}
                disabled={!isStreaming && !chatInput.trim()}
                className={cn("h-8 w-8 p-0 flex-shrink-0", isStreaming && "bg-destructive hover:bg-destructive/80")}
                data-testid="button-send-chat"
              >
                {isStreaming ? <Square className="w-4 h-4" /> : <Send className="w-4 h-4" />}
              </Button>
            </div>
            <div className="flex items-center justify-between mt-1.5">
              <p className="text-[10px] text-muted-foreground truncate">
                {selectedFile ? `Context: ${fileCount} files` : "No file context"}
              </p>
              {tokenEstimate > 0 && (
                <p className="text-[10px] text-primary/50 font-mono">~{tokenEstimate.toLocaleString()} tokens</p>
              )}
            </div>
          </div>
        </Panel>
      </PanelGroup>

      <div className="h-6 flex items-center px-3 gap-4 border-t border-border bg-primary/5 text-[10px] text-muted-foreground font-mono flex-shrink-0">
        <div className="flex items-center gap-1.5">
          <Zap className="w-3 h-3 text-primary" />
          <span className="text-primary font-semibold">Luxi IDE</span>
        </div>
        <span>{project?.name}</span>
        {selectedFile && (
          <>
            <span className="opacity-40">/</span>
            <span>{selectedFile.path}</span>
            <span className="opacity-40">|</span>
            <span className={cn("px-1.5 py-0.5 rounded", getLanguageBadgeColor(editorLanguage))}>
              {editorLanguage}
            </span>
          </>
        )}
        <div className="ml-auto flex items-center gap-3">
          <span>{fileCount} files</span>
          {isStreaming && <span className="text-primary animate-pulse">AI generating...</span>}
        </div>
      </div>

      <Dialog open={showNewFileDialog} onOpenChange={setShowNewFileDialog}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>New File</DialogTitle>
          </DialogHeader>
          <div className="py-3">
            <Input
              placeholder="e.g. index.ts, app.py, styles.css"
              value={newFileName}
              onChange={(e) => setNewFileName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleCreateFile()}
              autoFocus
              className="font-mono"
              data-testid="input-file-name"
            />
            <p className="text-xs text-muted-foreground mt-2">Language will be detected from the file extension.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowNewFileDialog(false)}>Cancel</Button>
            <Button
              onClick={handleCreateFile}
              disabled={!newFileName.trim() || createFile.isPending}
              data-testid="button-create-file"
            >
              {createFile.isPending ? "Creating..." : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteConfirmId} onOpenChange={() => setDeleteConfirmId(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete file?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground py-2">
            This will permanently delete <span className="font-mono text-foreground">{files?.find((f) => f.id === deleteConfirmId)?.name}</span>. This cannot be undone.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirmId(null)}>Cancel</Button>
            <Button
              variant="destructive"
              onClick={() => deleteConfirmId && handleDeleteFile(deleteConfirmId)}
              disabled={deleteFile.isPending}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
