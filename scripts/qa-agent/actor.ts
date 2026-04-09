import { GoogleGenerativeAI } from '@google/generative-ai';
import { QA_CONFIG } from './config';
import type { BrowserCommand, PageSummary } from './types';

let genAI: GoogleGenerativeAI | null = null;

function getClient(): GoogleGenerativeAI {
  if (!genAI) {
    genAI = new GoogleGenerativeAI(QA_CONFIG.geminiApiKey);
  }
  return genAI;
}

const BROWSER_COMMANDS_REFERENCE = `Available browser commands (you MUST only use these):

  navigate <url>             Go to URL
  click <text|selector>      Click element by visible text or CSS selector
  fill <selector> <text>     Fill a SINGLE input/textarea (uses keyboard typing, works with React)
  fill-form <json>           Fill MULTIPLE fields at once: {"#id1":"value1","#id2":"value2"}
  select <selector> <value>  Select a dropdown option
  check <selector>           Check a checkbox (works with native and Radix UI checkboxes)
  uncheck <selector>         Uncheck a checkbox (works with native and Radix UI checkboxes)
  toggle <selector>          Toggle a checkbox state (works with native and Radix UI checkboxes)
  hover <text|selector>      Hover over an element
  press <key>                Press a keyboard key (Enter, Tab, Escape, etc.)
  scroll <direction> [px]    Scroll up/down (default 500px)
  wait <selector|text:TEXT|role:ROLE:NAME>  Wait for element (15s timeout). Prefix with "text:" to wait for visible text, "role:" for ARIA role.
  back                       Go back in browser history (like pressing the browser back button)
  eval <javascript>          Run JavaScript in the page
  eval-file <path>           Run JavaScript from a file (avoids quoting issues)
  screenshot [name]          Take screenshot (optional custom name)

Rules:
- "click" tries visible text first, then role-based (button, link), then CSS selector
- "fill" requires a CSS selector (#id or .class) as the first arg, then the text value as remaining args
- "fill-form" takes a single JSON string mapping CSS selectors to values — use this when filling 2+ fields
- For navigation, use full URLs (e.g., "http://localhost:<port>/dashboard"). Use whatever port appears in the instruction.
- Each command auto-captures a screenshot, but add an explicit "screenshot" command at the end
- Keep command sequences short and focused (usually 2-5 commands per instruction)
- Do NOT click a button that appears disabled/grayed out — fill all required fields first

IMPORTANT — CSS selector rules:
- NEVER use :contains() — it does not exist in CSS. Use "click" with visible text instead.
- NEVER use :has-text() — it is not standard CSS. Use "click" with visible text instead.
- For clicking by text, use the "click" command with the visible text, NOT a CSS selector.
- For fill/fill-form, use #id selectors when possible (e.g., "#offering-description").
- For dynamic IDs, use attribute-starts-with: [id^="pain-point-"], textarea[id^="solution-"]

Scrolling tips:
- To scroll the page, use "scroll down 500" or "scroll down 1000".
- If scrolling doesn't reveal new content, the page may use an overflow container. Try "eval document.querySelector('main, [class*=overflow]').scrollTop = 99999" to scroll inner containers.
- To scroll to a specific element, use "eval document.getElementById('my-id').scrollIntoView()"
- Multiple scroll commands in sequence are fine for long pages.`;

const TRANSLATE_SYSTEM_PROMPT = `You are a browser automation actor. Given a natural language instruction (and optionally a screenshot of the current page), translate it into a sequence of browser commands.

${BROWSER_COMMANDS_REFERENCE}

Respond with ONLY a JSON array of command objects. No markdown, no explanation.
Each object has: { "action": string, "args": string[] }

IMPORTANT: Always use the exact URL from the instruction. The port may vary (3000, 3001, etc.).
IMPORTANT: If a screenshot is provided, use it to understand the current page state (what fields are visible, which buttons exist, their labels, etc.) and generate commands accordingly. Do NOT invent commands for elements not visible on the page.

--- EXAMPLES ---

Example 1 — Simple navigation + click:
Input: "Navigate to http://localhost:3000/campaigns and click Create Campaign"
Output:
[
  {"action": "navigate", "args": ["http://localhost:3000/campaigns"]},
  {"action": "click", "args": ["Create Campaign"]},
  {"action": "screenshot", "args": []}
]

Example 2 — Fill multiple form fields and click Next:
Input: "Fill the offering description with 'AI platform' and the pain point with 'Manual outreach', then click Next"
Output:
[
  {"action": "fill-form", "args": ["{\\"#offering-description\\":\\"AI platform\\",\\"textarea[id^=\\\\\\\"pain-point-\\\\\\\"]\\":\\"Manual outreach\\"}"]},
  {"action": "click", "args": ["Next"]},
  {"action": "screenshot", "args": []}
]

Example 3 — Fill a single field:
Input: "Fill the field with id offering-description with 'Test value'"
Output:
[
  {"action": "fill", "args": ["#offering-description", "Test value"]},
  {"action": "screenshot", "args": []}
]

Example 4 — Scroll and take screenshot:
Input: "Scroll down to see the bottom of the page and take a screenshot"
Output:
[
  {"action": "scroll", "args": ["down", "1000"]},
  {"action": "screenshot", "args": []}
]

Example 5 — Click a dialog button:
Input: "Click the Google button in the provider selection dialog"
Output:
[
  {"action": "click", "args": ["Google"]},
  {"action": "screenshot", "args": []}
]

Example 6 — Toggle checkboxes (works with Radix UI):
Input: "Uncheck the 'Same leads found in other campaigns' checkbox and verify it's unchecked"
Output:
[
  {"action": "uncheck", "args": ["#preventOtherCampaigns"]},
  {"action": "screenshot", "args": []}
]


Example 7 — Wait for text to appear on the page:
Input: "Navigate to http://localhost:3005/campaigns and wait for 'G3 Persist Test' to appear"
Output:
[
  {"action": "navigate", "args": ["http://localhost:3005/campaigns"]},
  {"action": "wait", "args": ["text:G3 Persist Test"]},
  {"action": "screenshot", "args": []}
]

Example 8 — Go back in browser history:
Input: "Press the browser back button to go to the previous page"
Output:
[
  {"action": "back", "args": []},
  {"action": "screenshot", "args": []}
]

--- END EXAMPLES ---`;

const SUMMARIZE_SYSTEM_PROMPT = `You are a visual QA analyst. Given a screenshot of a web page and an expected outcome, produce a structured JSON summary of what you see.

Respond with ONLY a JSON object (no markdown, no explanation) with these fields:
{
  "url": "the page URL if visible in the address bar or inferable",
  "title": "the page title or main heading",
  "visible_elements": ["list of key UI elements you can see"],
  "error_states": ["any error messages, broken layouts, or missing elements"],
  "layout_notes": "brief description of overall page layout and state"
}

Be specific and factual. Mention button labels, form field states, data displayed, loading indicators, empty states, and any visual issues.`;

export async function translateInstruction(
  instruction: string,
  screenshotBase64?: string
): Promise<BrowserCommand[]> {
  const client = getClient();
  const model = client.getGenerativeModel({
    model: QA_CONFIG.geminiModel,
    generationConfig: { responseMimeType: 'application/json' },
  });

  const parts: Array<
    { text: string } | { inlineData: { mimeType: string; data: string } }
  > = [{ text: `Instruction: ${instruction}` }];

  if (screenshotBase64) {
    parts.unshift({
      inlineData: { mimeType: 'image/png', data: screenshotBase64 },
    });
    parts.unshift({
      text: 'Here is the current page screenshot for context:',
    });
  }

  const result = await model.generateContent({
    contents: [{ role: 'user', parts }],
    systemInstruction: TRANSLATE_SYSTEM_PROMPT,
  });

  const text = result.response.text();
  const commands: BrowserCommand[] = JSON.parse(text);

  // Validate commands have the right shape
  for (const cmd of commands) {
    if (typeof cmd.action !== 'string' || !Array.isArray(cmd.args)) {
      throw new Error(`Invalid command from Gemini: ${JSON.stringify(cmd)}`);
    }
  }

  return commands;
}

export async function summarizePage(
  screenshotBase64: string,
  expectedOutcome: string
): Promise<PageSummary> {
  const client = getClient();
  const model = client.getGenerativeModel({
    model: QA_CONFIG.geminiModel,
    generationConfig: { responseMimeType: 'application/json' },
  });

  const result = await model.generateContent({
    contents: [
      {
        role: 'user',
        parts: [
          {
            inlineData: { mimeType: 'image/png', data: screenshotBase64 },
          },
          {
            text: `Expected outcome: ${expectedOutcome}\n\nDescribe what you see on this page.`,
          },
        ],
      },
    ],
    systemInstruction: SUMMARIZE_SYSTEM_PROMPT,
  });

  const text = result.response.text();
  const summary: PageSummary = JSON.parse(text);

  // Ensure all required fields exist with defaults
  return {
    url: summary.url || 'unknown',
    title: summary.title || 'unknown',
    visible_elements: summary.visible_elements || [],
    error_states: summary.error_states || [],
    layout_notes: summary.layout_notes || '',
  };
}
