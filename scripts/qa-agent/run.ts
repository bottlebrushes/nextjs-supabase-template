#!/usr/bin/env npx tsx

import { validateConfig } from './config';
import { translateInstruction, summarizePage } from './actor';
import { executeCommands, captureCurrentPage } from './browser-driver';
import type { TestStep, StepResult, PageSummary } from './types';

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf-8').trim();
}

async function runStep(step: TestStep): Promise<StepResult> {
  let actionTaken = '';
  let pageSummary: PageSummary = {
    url: 'unknown',
    title: 'unknown',
    visible_elements: [],
    error_states: [],
    layout_notes: '',
  };
  let screenshotPath = '';
  let deviation = 'none';

  try {
    // 0. Capture current page state so Gemini can see what's on screen
    let currentPageScreenshot: string | undefined;
    try {
      currentPageScreenshot = await captureCurrentPage();
    } catch {
      // Non-fatal — Gemini can still work without visual context
    }

    // 1. Ask Gemini to translate the instruction into browser commands
    const commands = await translateInstruction(
      step.instruction,
      currentPageScreenshot
    );
    actionTaken = commands
      .map((c) => `${c.action} ${c.args.join(' ')}`)
      .join(' → ');

    // 2. Execute the browser commands
    const browserResult = await executeCommands(commands);
    screenshotPath = browserResult.screenshotPath;

    // 3. Ask Gemini to summarize what it sees in the screenshot
    if (browserResult.screenshotBase64) {
      pageSummary = await summarizePage(
        browserResult.screenshotBase64,
        step.expected_outcome
      );
    } else {
      pageSummary.layout_notes = 'No screenshot captured';
      deviation = 'No screenshot available to analyze';
    }

    // 4. Check for obvious deviations
    if (pageSummary.error_states.length > 0) {
      deviation = `Errors found: ${pageSummary.error_states.join('; ')}`;
    }

    return {
      step_id: step.step_id,
      status: pageSummary.error_states.length > 0 ? 'failed' : 'completed',
      action_taken: actionTaken,
      page_summary: pageSummary,
      deviation,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      step_id: step.step_id,
      status: 'error',
      action_taken: actionTaken || 'Failed before executing commands',
      page_summary: pageSummary,
      deviation: message,
    };
  }
}

async function main(): Promise<void> {
  validateConfig();

  // Accept input from CLI arg or stdin
  let input = process.argv[2];
  if (!input) {
    if (process.stdin.isTTY) {
      console.error(
        "Usage: npx tsx scripts/qa-agent/run.ts '<step-json>'\n" +
          "  OR:  echo '<step-json>' | npx tsx scripts/qa-agent/run.ts"
      );
      process.exit(1);
    }
    input = await readStdin();
  }

  let step: TestStep;
  try {
    step = JSON.parse(input);
  } catch {
    console.error('Invalid JSON input:', input);
    process.exit(1);
  }

  // Validate required fields
  if (!step.step_id || !step.instruction || !step.expected_outcome) {
    console.error(
      'TestStep must have step_id, instruction, and expected_outcome'
    );
    process.exit(1);
  }
  step.criticality = step.criticality || 'major';

  const result = await runStep(step);

  // Output the result as JSON to stdout
  console.log(JSON.stringify(result, null, 2));
}

main().catch((err) => {
  console.error('QA agent error:', err.message);
  process.exit(1);
});
