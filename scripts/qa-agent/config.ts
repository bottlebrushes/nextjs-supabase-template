import path from 'path';
import { config } from 'dotenv';

// Load env from workspace root (.env.local is two levels up from scripts/qa-agent/)
config({ path: path.resolve(__dirname, '../../../.env.local') });

export const QA_CONFIG = {
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.QA_GEMINI_MODEL || 'gemini-3-flash-preview',
  stepTimeout: parseInt(process.env.QA_STEP_TIMEOUT || '30000', 10),
  projectRoot: path.resolve(__dirname, '../..'),
  browserScript: path.resolve(__dirname, '../browser.js'),
  screenshotsDir: path.resolve(__dirname, '../../.context/screenshots'),
};

export function validateConfig(): void {
  if (!QA_CONFIG.geminiApiKey) {
    throw new Error(
      'GEMINI_API_KEY is not set. Add it to .env.local at the workspace root.'
    );
  }
}
