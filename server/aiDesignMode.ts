import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { ThinkingLevel, Type, type GenerateContentResponse } from '@google/genai';
import { type AuthedRequest, recordAudit } from './auth.ts';
import { nextSessionHistoryId } from './aiSafety.ts';
import { getConfirmationQuestion, type SupportedAiLanguage } from './aiLanguage.ts';
import {
  AI_MODEL_NAME,
  AiConfigurationError,
  formatGeminiApiError,
  getServerAiClient,
  resolveServerGeminiApiKey,
} from './aiClient.ts';

const execFileAsync = promisify(execFile);

export const ALLOWED_DESIGN_FILES: ReadonlySet<string> = new Set([
  'src/index.css',
  'src/pages/HomePage.tsx',
  'src/pages/CollectionPage.tsx',
  'src/pages/ProductPage.tsx',
  'src/components/layout/StoreHeader.tsx',
  'src/components/layout/StoreFooter.tsx',
  'src/components/storefront/Overlays.tsx',
  'src/components/ui/DesignSystem.tsx',
]);

const SRC_ROOT = path.resolve(process.cwd(), 'src');

export function resolveSafeDesignFile(relativePath: string): string {
  const normalized = String(relativePath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .trim();

  if (!ALLOWED_DESIGN_FILES.has(normalized)) {
    throw new Error(
      `File "${normalized}" is not in the Design Mode allow-list. Only storefront UI files can be edited.`
    );
  }

  const resolved = path.resolve(process.cwd(), normalized);
  if (!resolved.startsWith(SRC_ROOT + path.sep) || !fs.existsSync(resolved)) {
    throw new Error(`Resolved target "${normalized}" is invalid or does not exist.`);
  }
  return resolved;
}

export function inferDesignTargetFile(userMessage: string): string {
  const lower = String(userMessage || '').toLowerCase();
  if (/header|navbar|nav\b|top\s*bar|ہیڈر/.test(lower)) return 'src/components/layout/StoreHeader.tsx';
  if (/footer|copyright|bottom\s*bar|فوٹر/.test(lower)) return 'src/components/layout/StoreFooter.tsx';
  if (/product\s*page|variant|size\s*selector|add\s*to\s*cart\s*page|پروڈکٹ\s*پیج/.test(lower)) {
    return 'src/pages/ProductPage.tsx';
  }
  if (/collection\s*page|filter|grid|کیٹیگری/.test(lower)) return 'src/pages/CollectionPage.tsx';
  if (/button|badge|card|modal|skeleton|بٹن|کارڈ/.test(lower)) return 'src/components/ui/DesignSystem.tsx';
  if (/cart\s*drawer|popup|search\s*overlay|اوورلے/.test(lower)) return 'src/components/storefront/Overlays.tsx';
  if (/font|typography|css|root\s*theme|animation|فونٹ/.test(lower)) return 'src/index.css';
  return 'src/pages/HomePage.tsx';
}

export function getPreviewRouteForFile(filePath: string): string {
  if (filePath.includes('CollectionPage')) return '/collections/all';
  if (filePath.includes('ProductPage')) return '/collections/all';
  return '/';
}

export interface DesignEditHunk {
  find: string;
  replace: string;
}

export interface PreparedDesignProposal {
  mode: 'design';
  action: 'design_minimal_diff';
  filePath: string;
  previewRoute: string;
  edits: DesignEditHunk[];
  old_value: {
    filePath: string;
    snippets: string[];
  };
  new_value: {
    filePath: string;
    snippets: string[];
  };
  target_hash: string;
  summary: string;
  previewToken: string;
  is_dangerous: false;
  action_status: 'pending' | 'confirmed' | 'cancelled' | 'applied' | 'failed';
}

function hashFileContent(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

const FORBIDDEN_CODE_PATTERNS: RegExp[] = [
  /<script\b/i,
  /\bdangerouslySetInnerHTML\b/i,
  /\beval\s*\(/i,
  /\bnew\s+Function\s*\(/i,
  /\bdocument\.write\b/i,
  /\bwindow\.open\b/i,
  /\bwindow\.alert\b/i,
  /process\.env/i,
  /localStorage\./i,
];

function assertSafeDesignPatch(
  originalContent: string,
  edits: DesignEditHunk[]
): { patchedContent: string; oldSnippets: string[]; newSnippets: string[] } {
  if (!Array.isArray(edits) || edits.length === 0 || edits.length > 4) {
    throw new Error('Minimal-diff rule requires 1 to 4 targeted edit hunks per change.');
  }

  let updated = originalContent;
  const oldSnippets: string[] = [];
  const newSnippets: string[] = [];

  for (const hunk of edits) {
    const findStr = String(hunk.find || '');
    const replaceStr = String(hunk.replace ?? '');

    if (findStr.length < 6) {
      throw new Error('Each minimal-diff hunk must match an exact snippet of at least 6 characters.');
    }
    if (findStr.length > originalContent.length * 0.65 && originalContent.length > 500) {
      throw new Error('Blocked by minimal-diff guard: replacing an entire file is forbidden.');
    }
    if (replaceStr.length > 5000) {
      throw new Error('Blocked by minimal-diff guard: replacement block is too large.');
    }
    for (const rx of FORBIDDEN_CODE_PATTERNS) {
      if (rx.test(replaceStr)) {
        throw new Error('Blocked by security guard: unsafe script or browser pattern detected in generated UI edit.');
      }
    }

    const firstIdx = updated.indexOf(findStr);
    if (firstIdx === -1) {
      throw new Error('Target code snippet was not found identically in the file; refusing partial edit.');
    }
    const secondIdx = updated.indexOf(findStr, firstIdx + findStr.length);
    if (secondIdx !== -1) {
      throw new Error('Target snippet matched multiple locations; please refine to a unique target.');
    }

    updated = updated.slice(0, firstIdx) + replaceStr + updated.slice(firstIdx + findStr.length);
    oldSnippets.push(findStr.trim());
    newSnippets.push(replaceStr.trim());
  }

  if (updated === originalContent) {
    throw new Error('Proposed Design Mode diff made no effective changes.');
  }

  return { patchedContent: updated, oldSnippets, newSnippets };
}

const DESIGN_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    reply: {
      type: Type.STRING,
      description: 'Short, friendly explanation in the exact language of the admin.',
    },
    suggestion: {
      type: Type.STRING,
      description: 'Optional short design suggestion (never auto-applied).',
    },
    summary: {
      type: Type.STRING,
      description: 'Concise 1-line summary of the UI/styling change.',
    },
    edits: {
      type: Type.ARRAY,
      description: '1 to 3 minimal-diff exact find/replace hunks inside the provided file.',
      items: {
        type: Type.OBJECT,
        properties: {
          find: {
            type: Type.STRING,
            description: 'Exact verbatim lines from the file to change (unique substring).',
          },
          replace: {
            type: Type.STRING,
            description: 'Updated Tailwind/TSX/CSS lines keeping everything else intact.',
          },
        },
        required: ['find', 'replace'],
      },
    },
  },
  required: ['reply', 'summary', 'edits'],
};

/**
 * Generates and validates a minimal-diff Design Mode proposal against a single allow-listed UI file.
 */
export async function generateValidatedDesignProposal(params: {
  userMessage: string;
  lang: SupportedAiLanguage;
  targetFileHint?: string;
}): Promise<
  | { ok: true; proposal: PreparedDesignProposal; reply: string; suggestion?: string }
  | { ok: false; reply: string }
> {
  const ai = getServerAiClient();

  const targetRelPath =
    params.targetFileHint && ALLOWED_DESIGN_FILES.has(params.targetFileHint)
      ? params.targetFileHint
      : inferDesignTargetFile(params.userMessage);

  const absPath = resolveSafeDesignFile(targetRelPath);
  const fileContent = fs.readFileSync(absPath, 'utf8');
  // Keep prompt bounded for cost control while giving the component code cleanly
  const clippedContent = fileContent.length > 26_000 ? fileContent.slice(0, 26_000) : fileContent;

  const langInstruction =
    params.lang === 'ur'
      ? 'Urdu Arabic script'
      : params.lang === 'roman_urdu'
      ? 'natural Roman Urdu'
      : 'English';

  const sys = `You are a senior UI/UX designer working on "Outfits By KD", a luxury Pakistani clothing store (React + TypeScript + Tailwind CSS).
RULES:
1. Output strictly JSON matching the schema.
2. Make the SMALLEST possible targeted change ONLY to the element the admin requested. NEVER rewrite the whole file or rename unrelated props/routes.
3. "find" MUST be an exact, verbatim, unique substring from the file content below.
4. Reply in ${langInstruction}, end with "${getConfirmationQuestion(params.lang)}".`;

  const prompt = `ADMIN DESIGN COMMAND:\n${params.userMessage}\n\nTARGET FILE: ${targetRelPath}\n\`\`\`tsx\n${clippedContent}\n\`\`\``;

  let resp: GenerateContentResponse;
  try {
    resp = await ai.models.generateContent({
      model: AI_MODEL_NAME,
      contents: prompt,
      config: {
        systemInstruction: sys,
        responseMimeType: 'application/json',
        responseSchema: DESIGN_RESPONSE_SCHEMA,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });
  } catch (err: any) {
    const formatted = formatGeminiApiError(err, resolveServerGeminiApiKey());
    throw new AiConfigurationError(formatted.message, formatted.statusCode);
  }

  const rawText = (resp.text ?? '').trim();
  if (!rawText) {
    return { ok: false, reply: 'AI returned an empty Design Mode response. Please try again.' };
  }

  let parsed: { reply: string; suggestion?: string; summary: string; edits: DesignEditHunk[] };
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, reply: 'Design Mode output could not be parsed cleanly. Please rephrase.' };
  }

  try {
    const { oldSnippets, newSnippets } = assertSafeDesignPatch(fileContent, parsed.edits || []);
    const token = crypto.randomBytes(8).toString('hex');

    return {
      ok: true,
      reply: String(parsed.reply || '').trim() || `Preview ready for ${targetRelPath}. ${getConfirmationQuestion(params.lang)}`,
      suggestion: parsed.suggestion ? String(parsed.suggestion).trim() : undefined,
      proposal: {
        mode: 'design',
        action: 'design_minimal_diff',
        filePath: targetRelPath,
        previewRoute: getPreviewRouteForFile(targetRelPath),
        edits: parsed.edits,
        old_value: { filePath: targetRelPath, snippets: oldSnippets },
        new_value: { filePath: targetRelPath, snippets: newSnippets },
        target_hash: hashFileContent(fileContent),
        summary: String(parsed.summary || 'Targeted UI update').slice(0, 300),
        previewToken: token,
        is_dangerous: false,
        action_status: 'pending',
      },
    };
  } catch (err: any) {
    return {
      ok: false,
      reply:
        err?.message ||
        'Could not isolate a minimal single-element diff safely. Please describe the exact UI element you want to adjust.',
    };
  }
}

async function runTypeScriptVerification(): Promise<void> {
  const tscEntry = path.resolve(process.cwd(), 'node_modules', 'typescript', 'bin', 'tsc');
  if (!fs.existsSync(tscEntry)) return;
  try {
    await execFileAsync(process.execPath, [tscEntry, '--noEmit'], {
      cwd: process.cwd(),
      timeout: 30_000,
    });
  } catch (err: any) {
    const stderr = String(err?.stdout || err?.stderr || err?.message || 'TypeScript check failed').slice(0, 400);
    throw new Error(`TypeScript verification failed: ${stderr}`);
  }
}

export interface SessionDesignRollbackPayload {
  historyId: number;
  mode: 'design';
  filePath: string;
  contentBeforeGzip: string;
  summary: string;
}

/**
 * Applies a validated Design Mode minimal-diff edit with live `tsc --noEmit` verification,
 * automatic rollback on error, and session-only rollback snapshot data (never written to DB).
 */
export async function executeDesignProposal(params: {
  proposal: PreparedDesignProposal;
  commandText: string;
  staff: NonNullable<AuthedRequest['staff']>;
}): Promise<{
  ok: true;
  historyId: number;
  oldRecord: { filePath: string; snippets: string[] };
  newRecord: { filePath: string; snippets: string[] };
  contentBeforeGzip: string;
}> {
  const { proposal, staff } = params;
  const absPath = resolveSafeDesignFile(proposal.filePath);
  const currentContent = fs.readFileSync(absPath, 'utf8');
  const currentHash = hashFileContent(currentContent);

  if (proposal.target_hash && currentHash !== proposal.target_hash) {
    throw new Error(
      'Target UI file changed after preview was generated. Nothing was modified — please generate a fresh preview.'
    );
  }

  const { patchedContent, oldSnippets, newSnippets } = assertSafeDesignPatch(currentContent, proposal.edits);
  const contentBeforeGzip = zlib.gzipSync(Buffer.from(currentContent, 'utf8')).toString('base64');

  try {
    fs.writeFileSync(absPath, patchedContent, 'utf8');
    await runTypeScriptVerification();

    const historyId = nextSessionHistoryId();
    recordAudit(staff, 'AI_DESIGN_APPLY', 'design_file', proposal.filePath, proposal.summary);
    return {
      ok: true,
      historyId,
      oldRecord: { filePath: proposal.filePath, snippets: oldSnippets },
      newRecord: { filePath: proposal.filePath, snippets: newSnippets },
      contentBeforeGzip,
    };
  } catch (err: any) {
    fs.writeFileSync(absPath, currentContent, 'utf8');
    const errMsg = err?.message || 'Verification failed.';
    throw new Error(`Design edit failed verification and was automatically rolled back: ${errMsg}`);
  }
}

/**
 * Restores the exact pre-edit file snapshot for a single session Design Mode history entry.
 */
export async function rollbackSessionDesignEntry(
  entry: SessionDesignRollbackPayload,
  staff: NonNullable<AuthedRequest['staff']>
): Promise<{ ok: true; historyId: number; summary: string }> {
  if (entry.mode !== 'design') throw new Error('Not a Design Mode history entry.');
  if (!entry.filePath || !entry.contentBeforeGzip) {
    throw new Error('Design Mode snapshot data missing.');
  }

  const absTarget = resolveSafeDesignFile(entry.filePath);
  const contentBefore = zlib.gunzipSync(Buffer.from(entry.contentBeforeGzip, 'base64')).toString('utf8');

  fs.writeFileSync(absTarget, contentBefore, 'utf8');
  await runTypeScriptVerification();

  recordAudit(staff, 'AI_DESIGN_ROLLBACK', 'design_file', entry.filePath, entry.summary);
  return { ok: true, historyId: entry.historyId, summary: entry.summary };
}
