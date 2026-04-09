#!/usr/bin/env node
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

// Script lives in scripts/, but ephemeral data goes to .context/ (per-workspace)
const PROJECT_ROOT = path.resolve(__dirname, '..');
const CONTEXT_DIR = path.join(PROJECT_ROOT, '.context');
const SCREENSHOTS_DIR = path.join(CONTEXT_DIR, 'screenshots');
const USER_DATA_DIR = path.join(CONTEXT_DIR, 'browser-data');
const LAST_URL_FILE = path.join(CONTEXT_DIR, 'browser-last-url.txt');

fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });

function saveLastUrl(url) {
  if (url && url !== 'about:blank') {
    fs.writeFileSync(LAST_URL_FILE, url);
  }
}

function loadLastUrl() {
  try {
    return fs.readFileSync(LAST_URL_FILE, 'utf-8').trim();
  } catch {
    return null;
  }
}

function printHelp() {
  console.log(`Browser automation tool for Claude agents.

Usage: node scripts/browser.js <command> [args...]

Commands:
  navigate <url>             Go to URL
  click <text|selector>      Click element by visible text or CSS selector
  fill <selector> <text>     Fill an input field
  select <selector> <value>  Select a dropdown option
  check <selector>           Check a checkbox
  hover <text|selector>      Hover over an element
  press <key>                Press a keyboard key (Enter, Tab, Escape, etc.)
  scroll <direction> [px]    Scroll up/down (default 500px)
  wait <selector>            Wait for element to appear (15s timeout)
  eval <javascript>          Run JavaScript in the page
  eval --file <path>         Run JavaScript from a file (avoids shell quoting)
  title                      Print page title
  url                        Print current URL
  tabs                       List all open tabs
  tab <index>                Switch to tab by index
  newtab <url>               Open URL in new tab
  closetab                   Close current tab
  back                       Go back in history
  screenshot [name]          Take screenshot (optional custom name)
  clear                      Wipe all browser data (logs out everywhere)

Every command automatically saves a screenshot and prints the file path.
Screenshots are analyzed by the QA agent — do not read PNG files directly.`);
}

async function resolveTarget(page, target) {
  // Try role-based first (button, link, tab) — more specific than text matching
  const byRole = page
    .getByRole('button', { name: target })
    .or(page.getByRole('link', { name: target }))
    .or(page.getByRole('tab', { name: target }))
    .first();
  if (await byRole.isVisible({ timeout: 2000 }).catch(() => false)) {
    return byRole;
  }
  // Try visible text
  const byText = page.getByText(target, { exact: false }).first();
  if (await byText.isVisible({ timeout: 2000 }).catch(() => false)) {
    return byText;
  }
  // Fall back to CSS selector
  return page.locator(target).first();
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];

  if (!command || command === 'help' || command === '--help') {
    printHelp();
    return;
  }

  if (command === 'clear') {
    fs.rmSync(USER_DATA_DIR, { recursive: true, force: true });
    fs.rmSync(LAST_URL_FILE, { force: true });
    console.log('Browser data cleared. All sessions logged out.');
    return;
  }

  // Clean stale lock files left by killed browser processes (prevents launch hangs)
  const lockFile = path.join(USER_DATA_DIR, 'SingletonLock');
  if (fs.existsSync(lockFile)) {
    try {
      fs.unlinkSync(lockFile);
    } catch {}
  }

  const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
    headless: true,
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 2,
    locale: 'en-US',
    timezoneId: 'America/Los_Angeles',
    timeout: 15000, // Fail fast instead of hanging 180s
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  });

  const pages = context.pages();
  let page = pages.length > 0 ? pages[0] : await context.newPage();

  // Restore last URL if page is blank (session persists via cookies)
  if (command !== 'navigate' && command !== 'goto' && command !== 'newtab') {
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
  }

  const screenshotName =
    command === 'screenshot' && args[1] ? args[1] : `${Date.now()}`;
  const screenshotPath = path.join(SCREENSHOTS_DIR, `${screenshotName}.png`);

  try {
    switch (command) {
      case 'navigate':
      case 'goto': {
        const url = args[1];
        if (!url) throw new Error('Usage: navigate <url>');
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForTimeout(2000);
        break;
      }

      case 'click': {
        const target = args[1];
        if (!target) throw new Error('Usage: click <text|selector>');
        const el = await resolveTarget(page, target);
        await el.click({ timeout: 5000 });
        await page.waitForLoadState('networkidle').catch(() => {});
        await page.waitForTimeout(500);
        break;
      }

      case 'fill': {
        const selector = args[1];
        const text = args.slice(2).join(' ');
        if (!selector) throw new Error('Usage: fill <selector> <text>');
        // Use click + keyboard.type to trigger React's synthetic events
        // (page.fill doesn't reliably update React controlled components)
        const fillEl = page.locator(selector).first();
        await fillEl.click({ timeout: 5000 });
        await page.keyboard.press('Meta+a');
        await page.keyboard.press('Backspace');
        await page.keyboard.type(text, { delay: 5 });
        break;
      }

      case 'fill-form': {
        // Fill multiple form fields at once: fill-form '{"#id1":"val1","#id2":"val2"}'
        const jsonStr = args.slice(1).join(' ');
        if (!jsonStr)
          throw new Error('Usage: fill-form \'{"#selector": "value", ...}\'');
        const fields = JSON.parse(jsonStr);
        for (const [sel, val] of Object.entries(fields)) {
          const el = page.locator(sel).first();
          await el.click({ timeout: 5000 });
          await page.keyboard.press('Meta+a');
          await page.keyboard.press('Backspace');
          if (val) {
            await page.keyboard.type(String(val), { delay: 5 });
          }
          await page.waitForTimeout(100);
        }
        break;
      }

      case 'select': {
        const selector = args[1];
        const value = args[2];
        if (!selector || !value)
          throw new Error('Usage: select <selector> <value>');
        await page.selectOption(selector, value);
        break;
      }

      case 'check': {
        const selector = args[1];
        if (!selector) throw new Error('Usage: check <selector>');
        await page.check(selector);
        break;
      }

      case 'hover': {
        const target = args[1];
        if (!target) throw new Error('Usage: hover <text|selector>');
        const el = await resolveTarget(page, target);
        await el.hover({ timeout: 5000 });
        await page.waitForTimeout(300);
        break;
      }

      case 'press': {
        const key = args[1];
        if (!key)
          throw new Error('Usage: press <key> (Enter, Tab, Escape, etc.)');
        await page.keyboard.press(key);
        await page.waitForTimeout(500);
        break;
      }

      case 'scroll': {
        const direction = args[1] || 'down';
        const px = parseInt(args[2]) || 500;
        const delta = direction === 'up' ? -px : px;
        await page.mouse.wheel(0, delta);
        await page.waitForTimeout(300);
        break;
      }

      case 'wait': {
        const selector = args[1];
        if (!selector)
          throw new Error('Usage: wait <selector|text:TEXT|role:ROLE:NAME>');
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
            await page
              .getByRole(roleParts.slice(0, colonIdx), {
                name: roleParts.slice(colonIdx + 1),
              })
              .first()
              .waitFor({ timeout: 15000 });
          } else {
            await page.getByRole(roleParts).first().waitFor({ timeout: 15000 });
          }
        } else {
          await page.waitForSelector(selector, { timeout: 15000 });
        }
        break;
      }

      case 'eval': {
        let js;
        if (args[1] === '--file') {
          const filePath = args[2];
          if (!filePath) throw new Error('Usage: eval --file <path>');
          js = fs.readFileSync(filePath, 'utf-8');
        } else {
          js = args.slice(1).join(' ');
        }
        if (!js)
          throw new Error('Usage: eval <javascript> OR eval --file <path>');
        const result = await page.evaluate(js);
        if (result !== undefined) {
          console.log(JSON.stringify(result, null, 2));
        }
        break;
      }

      case 'upload': {
        const selector = args[1];
        const filePath = args[2];
        if (!selector || !filePath)
          throw new Error('Usage: upload <selector> <file-path>');
        const absPath = path.resolve(filePath);
        await page.setInputFiles(selector, absPath);
        await page.waitForTimeout(1000);
        break;
      }

      case 'title': {
        console.log(await page.title());
        break;
      }

      case 'url': {
        console.log(page.url());
        break;
      }

      case 'tabs': {
        const allPages = context.pages();
        allPages.forEach((p, i) => {
          const marker = p === page ? ' *' : '';
          console.log(`[${i}] ${p.url()}${marker}`);
        });
        break;
      }

      case 'tab': {
        const idx = parseInt(args[1]);
        const allPages = context.pages();
        if (isNaN(idx) || idx < 0 || idx >= allPages.length) {
          throw new Error(
            `Tab index ${args[1]} out of range (0-${allPages.length - 1})`
          );
        }
        page = allPages[idx];
        await page.bringToFront();
        break;
      }

      case 'newtab': {
        const url = args[1];
        if (!url) throw new Error('Usage: newtab <url>');
        page = await context.newPage();
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForTimeout(2000);
        break;
      }

      case 'closetab': {
        await page.close();
        const remaining = context.pages();
        page = remaining.length > 0 ? remaining[0] : await context.newPage();
        break;
      }

      case 'back': {
        await page.goBack({ waitUntil: 'networkidle', timeout: 15000 });
        break;
      }

      case 'screenshot': {
        // No action, just screenshot below
        break;
      }

      default:
        throw new Error(
          `Unknown command: ${command}. Run 'node browser.js help' for usage.`
        );
    }

    await page.screenshot({ path: screenshotPath, fullPage: false });
    console.log(screenshotPath);

    // Save current URL for next invocation
    saveLastUrl(page.url());
  } finally {
    await context.close();
  }
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
