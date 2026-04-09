import { chromium, type BrowserContext, type Page } from 'playwright';
import fs from 'fs';
import path from 'path';
import { QA_CONFIG } from './config';
import type { BrowserCommand } from './types';

const CONTEXT_DIR = path.join(QA_CONFIG.projectRoot, '.context');
const SCREENSHOTS_DIR = path.join(CONTEXT_DIR, 'screenshots');
const USER_DATA_DIR = path.join(CONTEXT_DIR, 'browser-data');
const LAST_URL_FILE = path.join(CONTEXT_DIR, 'browser-last-url.txt');

fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });

export interface BrowserResult {
  screenshotPath: string;
  screenshotBase64: string;
  stdout: string;
}

function saveLastUrl(url: string): void {
  if (url && url !== 'about:blank') {
    fs.writeFileSync(LAST_URL_FILE, url);
  }
}

function loadLastUrl(): string | null {
  try {
    return fs.readFileSync(LAST_URL_FILE, 'utf-8').trim();
  } catch {
    return null;
  }
}

async function resolveTarget(
  page: Page,
  target: string
): Promise<ReturnType<Page['locator']>> {
  // Try exact role-based first — prevents "100 leads" matching "Claim 100 Leads"
  // Uses short timeouts (1.5s) so transient UI elements like dropdowns don't close
  const byRoleExact = page
    .getByRole('button', { name: target, exact: true })
    .or(page.getByRole('link', { name: target, exact: true }))
    .or(page.getByRole('tab', { name: target, exact: true }))
    .or(page.getByRole('checkbox', { name: target, exact: true }))
    .or(page.getByRole('menuitem', { name: target, exact: true }))
    .or(page.getByRole('option', { name: target, exact: true }))
    .first();
  if (await byRoleExact.isVisible({ timeout: 1500 }).catch(() => false)) {
    return byRoleExact;
  }
  // Try partial role-based match as fallback
  const byRole = page
    .getByRole('button', { name: target })
    .or(page.getByRole('link', { name: target }))
    .or(page.getByRole('tab', { name: target }))
    .or(page.getByRole('checkbox', { name: target }))
    .or(page.getByRole('menuitem', { name: target }))
    .or(page.getByRole('option', { name: target }))
    .first();
  if (await byRole.isVisible({ timeout: 1500 }).catch(() => false)) {
    return byRole;
  }
  // Try visible text
  const byText = page.getByText(target, { exact: false }).first();
  if (await byText.isVisible({ timeout: 1500 }).catch(() => false)) {
    return byText;
  }
  // Fall back to CSS selector — but only if it looks like one
  // (starts with #, ., [, or a known tag name followed by selector chars)
  const looksLikeCSS =
    /^[#.\[]/.test(target) || /^[a-z][\w-]*[\s.[#:\[>+~]|$/i.test(target);
  if (looksLikeCSS) {
    try {
      return page.locator(target).first();
    } catch {
      // CSS parse error — fall through to text-based fallback below
    }
  }
  // Last resort: try getByText with exact match (slower, but won't crash on non-CSS text)
  return page.getByText(target, { exact: true }).first();
}

async function executeCommand(
  page: Page,
  context: BrowserContext,
  cmd: BrowserCommand
): Promise<string> {
  let output = '';

  switch (cmd.action) {
    case 'navigate':
    case 'goto': {
      const url = cmd.args[0];
      if (!url) throw new Error('navigate requires a URL');
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      // Wait for React hydration — domcontentloaded fires before React renders
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.waitForTimeout(3000);
      break;
    }

    case 'click': {
      const target = cmd.args[0];
      if (!target) throw new Error('click requires a target');
      const el = await resolveTarget(page, target);

      // Check if element is disabled before clicking — fail fast with a clear message
      const isDisabled = await el
        .evaluate((node) => {
          if (
            node instanceof HTMLButtonElement ||
            node instanceof HTMLInputElement
          ) {
            return node.disabled;
          }
          return (
            node.getAttribute('aria-disabled') === 'true' ||
            node.classList.contains('disabled') ||
            node.hasAttribute('disabled')
          );
        })
        .catch(() => false);

      if (isDisabled) {
        throw new Error(
          `Element "${target}" is disabled. ` +
            `This usually means a required form field is empty or invalid. ` +
            `Fill all required fields before clicking.`
        );
      }

      await el.click({ timeout: 5000 });
      await page.waitForLoadState('domcontentloaded').catch(() => {});
      await page.waitForTimeout(500);
      break;
    }

    case 'fill': {
      const selector = cmd.args[0];
      const text = cmd.args.slice(1).join(' ');
      if (!selector) throw new Error('fill requires a selector and text');
      const fillEl = page.locator(selector).first();
      // Use React-compatible value setting:
      // 1. Set value via native setter (bypasses React's controlled input)
      // 2. Reset React's _valueTracker so it detects the change
      // 3. Dispatch 'input' event which React listens for on controlled inputs
      await fillEl.evaluate(
        (el: HTMLInputElement | HTMLTextAreaElement, val: string) => {
          // Pick the correct prototype setter based on element type
          const proto =
            el instanceof HTMLTextAreaElement
              ? window.HTMLTextAreaElement.prototype
              : window.HTMLInputElement.prototype;
          const nativeSetter = Object.getOwnPropertyDescriptor(
            proto,
            'value'
          )?.set;
          if (nativeSetter) {
            nativeSetter.call(el, val);
            // Reset React's value tracker so it detects the change
            const tracker = (el as any)._valueTracker;
            if (tracker) tracker.setValue('');
            el.dispatchEvent(new Event('input', { bubbles: true }));
          }
        },
        text
      );
      break;
    }

    case 'fill-form': {
      // Fill multiple form fields at once.
      // args[0] is a JSON string: {"#selector1": "value1", "#selector2": "value2"}
      const jsonStr = cmd.args.join(' ');
      if (!jsonStr)
        throw new Error(
          'fill-form requires a JSON object of {selector: value} pairs'
        );
      let fields: Record<string, string>;
      try {
        fields = JSON.parse(jsonStr);
      } catch {
        throw new Error(`fill-form: invalid JSON — ${jsonStr}`);
      }
      for (const [selector, value] of Object.entries(fields)) {
        const el = page.locator(selector).first();
        await el.click({ timeout: 5000 });
        await page.keyboard.press('Meta+a');
        await page.keyboard.press('Backspace');
        if (value) {
          await page.keyboard.type(value, { delay: 5 });
        }
        // Small pause between fields to let React process state updates
        await page.waitForTimeout(100);
      }
      break;
    }

    case 'select': {
      const selector = cmd.args[0];
      const value = cmd.args[1];
      if (!selector || !value)
        throw new Error('select requires a selector and value');
      await page.selectOption(selector, value);
      break;
    }

    case 'check':
    case 'uncheck':
    case 'toggle': {
      const selector = cmd.args[0];
      if (!selector) throw new Error(`${cmd.action} requires a selector`);
      const checkEl = page.locator(selector).first();

      // Detect if this is a Radix UI checkbox (button[role="checkbox"] with data-state)
      const isRadix = await checkEl
        .evaluate(
          (node) =>
            node.getAttribute('role') === 'checkbox' &&
            node.hasAttribute('data-state')
        )
        .catch(() => false);

      if (isRadix) {
        const currentState = await checkEl.getAttribute('data-state');
        const isChecked = currentState === 'checked';
        const shouldClick =
          cmd.action === 'toggle' ||
          (cmd.action === 'check' && !isChecked) ||
          (cmd.action === 'uncheck' && isChecked);
        if (shouldClick) {
          await checkEl.click({ timeout: 5000 });
        }
      } else {
        // Native checkbox
        if (cmd.action === 'check') {
          await page.check(selector);
        } else if (cmd.action === 'uncheck') {
          await page.uncheck(selector);
        } else {
          // toggle
          const isChecked = await checkEl.isChecked().catch(() => false);
          if (isChecked) {
            await page.uncheck(selector);
          } else {
            await page.check(selector);
          }
        }
      }
      await page.waitForTimeout(300);
      break;
    }

    case 'hover': {
      const target = cmd.args[0];
      if (!target) throw new Error('hover requires a target');
      const el = await resolveTarget(page, target);
      await el.hover({ timeout: 5000 });
      await page.waitForTimeout(300);
      break;
    }

    case 'press': {
      const key = cmd.args[0];
      if (!key) throw new Error('press requires a key name');
      await page.keyboard.press(key);
      await page.waitForTimeout(500);
      break;
    }

    case 'scroll': {
      const direction = cmd.args[0] || 'down';
      const px = parseInt(cmd.args[1]) || 500;
      const delta = direction === 'up' ? -px : px;
      await page.mouse.wheel(0, delta);
      await page.waitForTimeout(300);
      break;
    }

    case 'wait': {
      const selector = cmd.args[0];
      if (!selector)
        throw new Error('wait requires a selector or text: prefix');
      if (selector.startsWith('text:')) {
        const text = selector.slice(5);
        await page
          .getByText(text, { exact: false })
          .first()
          .waitFor({ timeout: 15000 });
      } else if (selector.startsWith('role:')) {
        const roleParts = selector.slice(5);
        const colonIdx = roleParts.indexOf(':');
        if (colonIdx >= 0) {
          const role = roleParts.slice(0, colonIdx);
          const name = roleParts.slice(colonIdx + 1);
          await page
            .getByRole(role as Parameters<typeof page.getByRole>[0], { name })
            .first()
            .waitFor({ timeout: 15000 });
        } else {
          await page
            .getByRole(roleParts as Parameters<typeof page.getByRole>[0])
            .first()
            .waitFor({ timeout: 15000 });
        }
      } else {
        await page.waitForSelector(selector, { timeout: 15000 });
      }
      break;
    }

    case 'eval': {
      const js = cmd.args.join(' ');
      if (!js) throw new Error('eval requires JavaScript code');
      const result = await page.evaluate(js);
      if (result !== undefined) {
        output = JSON.stringify(result, null, 2);
      }
      break;
    }

    case 'eval-file': {
      const filePath = cmd.args[0];
      if (!filePath) throw new Error('eval-file requires a file path');
      const absPath = path.isAbsolute(filePath)
        ? filePath
        : path.join(QA_CONFIG.projectRoot, filePath);
      const jsCode = fs.readFileSync(absPath, 'utf-8');
      const result = await page.evaluate(jsCode);
      if (result !== undefined) {
        output = JSON.stringify(result, null, 2);
      }
      break;
    }

    case 'back': {
      await page.goBack({ waitUntil: 'domcontentloaded', timeout: 15000 });
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.waitForTimeout(2000);
      break;
    }

    case 'screenshot': {
      // No-op; screenshot is taken after every command below
      break;
    }

    default:
      throw new Error(`Unknown browser command: ${cmd.action}`);
  }

  return output;
}

const BROWSER_LAUNCH_OPTIONS = {
  headless: true,
  viewport: { width: 1280, height: 900 },
  deviceScaleFactor: 2,
  locale: 'en-US',
  timezoneId: 'America/Los_Angeles',
  userAgent:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
};

/**
 * Capture a screenshot of the current page state.
 * Opens a persistent context, restores the last URL if needed, and returns the screenshot.
 * Used to give Gemini visual context BEFORE translating instructions into commands.
 */
export async function captureCurrentPage(): Promise<string> {
  let context: BrowserContext | null = null;
  try {
    context = await chromium.launchPersistentContext(
      USER_DATA_DIR,
      BROWSER_LAUNCH_OPTIONS
    );
    const pages = context.pages();
    const page = pages.length > 0 ? pages[0] : await context.newPage();

    // Restore last URL if page is blank
    const currentUrl = page.url();
    if (!currentUrl || currentUrl === 'about:blank') {
      const lastUrl = loadLastUrl();
      if (lastUrl) {
        await page.goto(lastUrl, {
          waitUntil: 'domcontentloaded',
          timeout: 30000,
        });
        await page.waitForTimeout(2000);
      }
    }

    const screenshotBuffer = await page.screenshot({ fullPage: false });
    return screenshotBuffer.toString('base64');
  } finally {
    if (context) await context.close();
  }
}

/**
 * Execute a sequence of browser commands in a SINGLE browser session.
 * All commands share the same page instance, so React state, dialogs,
 * and form values persist between commands.
 */
export async function executeCommands(
  commands: BrowserCommand[]
): Promise<BrowserResult> {
  let context: BrowserContext | null = null;
  let lastScreenshotPath = '';
  let lastStdout = '';

  try {
    context = await chromium.launchPersistentContext(
      USER_DATA_DIR,
      BROWSER_LAUNCH_OPTIONS
    );

    const pages = context.pages();
    const page = pages.length > 0 ? pages[0] : await context.newPage();

    // Restore last URL if page is blank and first command isn't a navigate
    const firstAction = commands[0]?.action;
    if (firstAction !== 'navigate' && firstAction !== 'goto') {
      const currentUrl = page.url();
      if (!currentUrl || currentUrl === 'about:blank') {
        const lastUrl = loadLastUrl();
        if (lastUrl) {
          await page.goto(lastUrl, {
            waitUntil: 'domcontentloaded',
            timeout: 30000,
          });
          await page.waitForLoadState('networkidle').catch(() => {});
          await page.waitForTimeout(2000);
        }
      }
    }

    // Execute all commands against the SAME page instance
    for (const cmd of commands) {
      try {
        const output = await executeCommand(page, context, cmd);
        if (output) lastStdout = output;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        throw new Error(
          `Browser command "${cmd.action} ${cmd.args.join(' ')}" failed: ${message}`
        );
      }

      // Take screenshot after each command (overwrite — we keep the last one)
      const screenshotName = `${Date.now()}`;
      const screenshotPath = path.join(
        SCREENSHOTS_DIR,
        `${screenshotName}.png`
      );
      await page.screenshot({ path: screenshotPath, fullPage: false });
      lastScreenshotPath = screenshotPath;
    }

    // Save current URL for future sessions
    saveLastUrl(page.url());

    // Brief pause before closing context to allow in-flight requests
    // (e.g., auto-save fetch with keepalive, sendBeacon) to complete.
    // This is especially important when the last command triggered a navigation
    // that unmounts React components with flush-on-unmount logic.
    const page0 = context.pages()[0];
    if (page0) {
      await page0.waitForTimeout(1500);
    }
  } finally {
    if (context) {
      await context.close();
    }
  }

  // Read the final screenshot as base64
  let screenshotBase64 = '';
  if (lastScreenshotPath && fs.existsSync(lastScreenshotPath)) {
    screenshotBase64 = fs.readFileSync(lastScreenshotPath, 'base64');
  }

  return {
    screenshotPath: lastScreenshotPath,
    screenshotBase64,
    stdout: lastStdout,
  };
}
