// Every bench script launches the browser through here so they all measure the same build.
// Default: Playwright's full Chromium in headless mode (`npx playwright install chromium`). The lighter
// chrome-headless-shell that Playwright uses otherwise rejects performance.measureUserAgentSpecificMemory.
// CHROME_PATH overrides the binary.
import { chromium } from 'playwright';

export const launch = (args = []) => {
  const exe = process.env.CHROME_PATH;
  return chromium.launch({ ...(exe ? { executablePath: exe } : { channel: 'chromium' }), args: ['--no-sandbox', ...args] });
};
