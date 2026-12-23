import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Sparkles } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Button, Modal, NoticeBanner } from '../ui/Primitives';

export async function downloadExcelTemplate(
  url: string,
  fallbackFilename: string,
): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to download template (${res.status})`);
  }

  const disposition = res.headers.get('content-disposition') || '';
  const quotedMatch = disposition.match(/filename="([^"]+)"/i);
  const plainMatch = disposition.match(/filename=([^;\s]+)/i);
  const filename = (quotedMatch?.[1] || plainMatch?.[1] || fallbackFilename).trim();

  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);

  return filename;
}

export function buildAiFillPrompt(teamName?: string): string {
  const target = teamName?.trim() || '[YOUR TEAM NAME]';
  return `I have uploaded an Excel workbook containing a predefined template for **${target}**. The workbook is properly structured, but the sheets are currently empty.

Your task is to conduct comprehensive research and fill the entire Excel workbook with accurate, verified, and up-to-date information about **${target}**.

### 1. First, Analyze the Excel Structure
- Carefully inspect every sheet in the workbook.
- Understand the existing column headers, data types, formatting, formulas, and structure.
- Identify what information each column requires.
- Preserve the original sheet names, column order, formatting, formulas, and workbook structure.
- Do not unnecessarily modify the template.

### 2. Conduct Deep Research
Research the team thoroughly using reliable and authoritative sources, including:
- Official team website and announcements.
- Official league websites.
- Verified player profiles and statistics.
- ESPNcricinfo, Cricbuzz, and other reputable sports databases.
- Recent match records and tournament statistics.
- Verified news and transfer announcements.

Prioritize the latest available information as of the current date.

### 3. Populate Every Sheet
- Fill every applicable sheet and column.
- Include complete and accurate player information, statistics, team details, historical records, and other requested information.
- Ensure player names, roles, teams, records, and statistics are correct.
- Use consistent units, formats, naming conventions, and date formats.
- Ensure statistical values correspond to the correct season and competition.

### 4. Strict Data Accuracy Rules
**ZERO DUMMY DATA. ZERO FABRICATED INFORMATION.**

- Never invent player statistics, records, prices, dates, or other details.
- Never use random or estimated numbers to fill missing fields.
- If information cannot be verified, mark it as \`N/A\` or \`Not Available\`.
- Clearly distinguish between confirmed information and unavailable information.
- Cross-check important statistics using multiple reliable sources whenever possible.
- Do not confuse historical statistics with current-season statistics.

### 5. Data Validation and Quality Checks
Before completing the workbook:
- Verify every populated record.
- Check for duplicate players and inconsistent names.
- Check numerical values and statistical calculations.
- Ensure no required columns are accidentally left blank.
- Validate that all statistics belong to the correct player and season.
- Ensure the workbook remains compatible with Excel and data-analysis applications.

### 6. Final Deliverable
Return the completed Excel workbook in \`.xlsx\` format.

Also provide a brief research and validation report containing:
1. Number of sheets completed.
2. Number of records added.
3. Sources used for research.
4. Any unavailable or unverified information.
5. Any limitations encountered during research.
6. Confirmation that no dummy or fabricated data was inserted.

**IMPORTANT:** Accuracy is more important than filling every cell. Take sufficient time to research, cross-check, and validate the information. I need a professional, research-backed dataset suitable for advanced sports analytics, statistical comparisons, and predictive modelling.

Do not redesign the workbook. Fill the existing template while preserving its original structure.`;
}

interface TemplateAiPromptModalProps {
  open: boolean;
  onClose: () => void;
  filename?: string;
  defaultTeamName?: string;
}

export const TemplateAiPromptModal: React.FC<TemplateAiPromptModalProps> = ({
  open,
  onClose,
  filename,
  defaultTeamName = '',
}) => {
  const { pushToast } = useApp();
  const [teamName, setTeamName] = useState(defaultTeamName);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setTeamName(defaultTeamName);
      setCopied(false);
    }
  }, [open, defaultTeamName]);

  const promptText = useMemo(() => buildAiFillPrompt(teamName), [teamName]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(promptText);
      setCopied(true);
      pushToast({
        tone: 'success',
        title: 'AI prompt copied',
        description: 'Paste it with the downloaded Excel file in your AI assistant.',
      });
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      pushToast({
        tone: 'warning',
        title: 'Copy failed',
        description: 'Select the prompt text manually and copy it.',
      });
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Template Downloaded — Fill It With Your AI"
      subtitle="Copy this research prompt into ChatGPT, Gemini, or Claude with the downloaded workbook, then upload the filled .xlsx back into KINGSIQ"
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-4">
        <NoticeBanner
          tone="success"
          title={filename ? `${filename} downloaded successfully` : 'Template downloaded successfully'}
        >
          <ol className="mt-1 list-decimal space-y-1 pl-4 text-xs">
            <li>
              Upload the downloaded <span className="font-mono">.xlsx</span> template to your preferred AI assistant (ChatGPT, Gemini, Claude, etc.).
            </li>
            <li>
              Copy &amp; paste the prompt below so the AI fills every sheet with verified, zero-dummy-data records.
            </li>
            <li>
              Upload the completed <span className="font-mono">.xlsx</span> file back into KINGSIQ for deep statistical &amp; AI match analysis.
            </li>
          </ol>
        </NoticeBanner>

        <label className="block text-xs">
          <span className="mb-1 block font-semibold text-ink">
            Team Name Replacement <span className="font-normal text-ink-muted">(optional)</span>
          </span>
          <input
            type="text"
            value={teamName}
            onChange={(e) => setTeamName(e.target.value)}
            placeholder="Leave blank for [YOUR TEAM NAME], or enter e.g. Mumbai Indians"
            className="h-9 w-full rounded-[7px] border border-border-strong bg-elevated px-3 text-xs text-ink placeholder:text-ink-muted focus:border-brand-crimson focus:outline-none"
          />
        </label>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
              <Sparkles className="h-3.5 w-3.5 text-brand-crimson" />
              Ready-to-Paste AI Research Prompt
            </span>
            <Button variant="primary" size="sm" onClick={() => void handleCopy()}>
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied!' : 'Copy Prompt for AI'}
            </Button>
          </div>
          <pre className="max-h-[340px] overflow-y-auto whitespace-pre-wrap rounded-[8px] border border-border-subtle bg-elevated p-4 font-mono text-[11.5px] leading-relaxed text-ink-secondary">
            {promptText}
          </pre>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border-subtle pt-4">
          <Button variant="secondary" onClick={onClose}>
            Done
          </Button>
          <Button variant="primary" onClick={() => void handleCopy()}>
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied!' : 'Copy Prompt'}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
